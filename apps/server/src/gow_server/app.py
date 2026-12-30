"""FastAPI application factory."""

import asyncio
import logging
import re
import time
import uuid
from collections.abc import AsyncGenerator, Awaitable, Callable
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.orm import sessionmaker

from gow_server import (
    alerts,
    botmatch,
    clientlog,
    identity,
    internal,
    invites,
    leaderboard,
    mapgen,
    maps,
    matchqueue,
    replays,
    tutorialmatch,
    ws,
)
from gow_server.abuse import Limits
from gow_server.bodylimit import BodySizeLimitMiddleware
from gow_server.clock import Clock, MonotonicClock
from gow_server.db import create_db_engine, upgrade_to_head
from gow_server.ladder import LadderRules
from gow_server.levelbots import level_bots
from gow_server.lifecycle import MatchLifecycle, abort_orphans, archive_rulesets
from gow_server.logs import request_id_var
from gow_server.matches import MatchManager
from gow_server.nicks import NickPolicy, load_blocklist
from gow_server.passwords import PasswordHasher
from gow_server.ratelimit import ConnectionGate, SlidingWindowLimiter
from gow_server.replay_retention import RetentionPolicy, run_cleanup
from gow_server.settings import Settings
from gow_server.tutorial import ChapterBook
from gow_sim.ruleset import load_ruleset

log = logging.getLogger("gow_server")
access_log = logging.getLogger("gow_server.access")

REQUEST_ID_HEADER = "X-Request-ID"
# An incoming request id (from Caddy) is reused only if it looks like one: it goes into logs.
_REQUEST_ID_RE = re.compile(r"[A-Za-z0-9._-]{1,64}")


def create_app(settings: Settings | None = None, clock: Clock | None = None) -> FastAPI:
    """The app; ``clock`` drives the match loops (tests pass a ``ManualClock``)."""
    settings = settings or Settings()
    match_clock = clock or MonotonicClock()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncGenerator[None]:
        app.state.maps = maps.MapCatalog.load(settings.maps_dir)
        app.state.level_bots = level_bots(settings.level_bots)
        if settings.level_bots:
            log.warning("bot levels overridden (GOW_LEVEL_BOTS): %s", app.state.level_bots)
        client_file = clientlog.open_file_log(settings)
        engine = create_db_engine(settings.database_url)
        await asyncio.to_thread(upgrade_to_head, engine)
        app.state.sessions = sessionmaker(engine, expire_on_commit=False)
        app.state.replays = replays.ReplayService(
            settings.replays_dir,
            settings.rulesets_dir,
            settings.maps_dir,
            app.state.sessions,
            retention=RetentionPolicy(
                unrated_days=settings.replay_retention_days,
                rated_days=settings.replay_rated_retention_days,
                keep_per_player=settings.replay_keep_per_player,
            ),
            stats_archive_dir=settings.replay_stats_archive_dir,
        )
        app.state.matches = MatchManager(
            match_clock,
            replays=app.state.replays,
            reconnect_window_s=settings.reconnect_window_s,
            pause_max_s=settings.pause_max_s,
            bot_budget_s=settings.bot_budget_s,
            bot_share=settings.bot_share,
            validate_snapshots=settings.env != "prod",
            max_matches=settings.max_matches,
            max_bot_matches=settings.max_bot_matches,
            bot_connect_timeout_s=settings.bot_connect_timeout_s,
        )
        app.state.lifecycle = MatchLifecycle(
            app.state.matches,
            app.state.sessions,
            match_clock,
            ready_timeout_s=settings.ready_timeout_s,
            ladder=LadderRules(
                calibration_matches=settings.calibration_matches,
                early_resign_s=settings.early_resign_s,
                resign_window_s=settings.resign_window_s,
                resign_ban_second_s=settings.resign_ban_second_s,
                resign_ban_third_s=settings.resign_ban_third_s,
                resign_ban_later_s=settings.resign_ban_later_s,
                opponent_limit=settings.opponent_limit,
                opponent_limit_window_s=settings.opponent_limit_window_s,
            ),
            rating_enabled=settings.rating_enabled,
        )
        app.state.ruleset = load_ruleset(settings.ruleset_path)
        app.state.tutorial = ChapterBook.load(
            settings.tutorial_dir, app.state.maps, app.state.ruleset
        )
        await asyncio.to_thread(
            archive_rulesets,
            settings.ruleset_path,
            settings.rulesets_dir,
            settings.rulesets_bundled_dir,
        )
        orphans = await asyncio.to_thread(abort_orphans, app.state.sessions)
        if orphans:
            log.warning("matches of the previous run aborted", extra={"count": orphans})
        app.state.mapmaker = mapgen.MapMaker(
            mapgen.store_dir(settings.replays_dir),
            app.state.maps,
            app.state.ruleset,
            enabled=settings.mapgen_enabled,
            workers=settings.mapgen_workers,
            max_pending=settings.mapgen_max_pending,
            wait_s=settings.mapgen_wait_s,
            metrics=app.state.matches.metrics,
        )
        app.state.invites = invites.InviteBook(
            match_clock,
            settings.invite_ttl_s,
            app.state.lifecycle,
            settings.lobby_stale_s,
            maker=app.state.mapmaker,
        )
        app.state.queue = matchqueue.MatchQueue(
            match_clock,
            app.state.lifecycle,
            window_base=settings.queue_window_base,
            window_per_s=settings.queue_window_per_s,
            window_max=settings.queue_window_max,
            pass_s=settings.queue_pass_s,
            confirm_s=settings.queue_confirm_s,
            bot_offer_s=settings.queue_bot_offer_s,
            stale_s=settings.queue_stale_s,
            maker=app.state.mapmaker,
            generated_maps=settings.queue_maps == "generated",
        )
        monitor = asyncio.create_task(
            alerts.monitor(app.state.matches, settings.monitor_interval_s), name="monitor"
        )
        cleanup = asyncio.create_task(
            run_cleanup(app.state.replays, match_clock, settings.replay_cleanup_interval_s),
            name="replay-cleanup",
        )
        log.info(
            "server started",
            extra={"env": settings.env, "maps": [entry.id for entry in app.state.maps.pool()]},
        )
        try:
            yield
        finally:
            monitor.cancel()
            cleanup.cancel()
            await app.state.matches.shutdown()
            await app.state.lifecycle.aclose()
            await app.state.mapmaker.aclose()
            await app.state.replays.aclose()
            engine.dispose()
            log.info("server stopped")
            clientlog.close_file_log(client_file)

    app = FastAPI(title="Fines Imperii", lifespan=lifespan)
    app.state.settings = settings
    app.state.guest_limiter = SlidingWindowLimiter(
        settings.guest_rate_limit, settings.guest_rate_window_s, MonotonicClock()
    )
    app.state.limits = Limits(settings, MonotonicClock())
    app.state.http_db_slots = asyncio.Semaphore(settings.http_db_sessions)
    app.state.ws_gate = ConnectionGate(settings.ws_unauth_per_ip, settings.ws_unauth_total)
    app.state.nick_policy = NickPolicy(
        load_blocklist(settings.nick_blocklist_file) if settings.nick_blocklist_file else ()
    )
    app.state.passwords = PasswordHasher(settings)

    app.state.invite_limiter = SlidingWindowLimiter(
        settings.invite_rate_limit, settings.invite_rate_window_s, match_clock
    )

    # Added before request_context, so it sits inside it: the access log sees the 413.
    app.add_middleware(BodySizeLimitMiddleware, max_bytes=settings.max_request_body_bytes)

    @app.middleware("http")
    async def request_context(  # pyright: ignore[reportUnusedFunction]
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        incoming = request.headers.get(REQUEST_ID_HEADER, "")
        request_id = incoming if _REQUEST_ID_RE.fullmatch(incoming) else uuid.uuid4().hex
        token = request_id_var.set(request_id)
        started = time.perf_counter()
        try:
            response = await call_next(request)
            response.headers[REQUEST_ID_HEADER] = request_id
            # Path only: the query string is never logged (AGENTS.md, section 5.3). A matched
            # route is logged by its template (/api/matches/{code}/join): the code is a secret.
            route = request.scope.get("route")
            path = getattr(route, "path", None) or request.url.path
            access_log.info(
                "request",
                extra={
                    "method": request.method,
                    "path": path,
                    "status": response.status_code,
                    "duration_ms": round((time.perf_counter() - started) * 1000, 1),
                },
            )
            return response
        finally:
            request_id_var.reset(token)

    @app.exception_handler(RequestValidationError)
    async def validation_error(  # pyright: ignore[reportUnusedFunction]
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        # FastAPI's default 422 echoes every rejected value ("input"): a password, a token. The
        # client gets where and why, never what it sent (#374, AGENTS.md, section 5.5).
        detail = [
            {"type": error["type"], "loc": error["loc"], "msg": error["msg"]}
            for error in exc.errors()
        ]
        return JSONResponse(status_code=422, content={"detail": detail})

    @app.get("/api/health")
    async def health() -> dict[str, str]:  # pyright: ignore[reportUnusedFunction]
        return {"status": "ok"}

    app.include_router(maps.router)
    app.include_router(identity.router)
    app.include_router(replays.router)
    app.include_router(leaderboard.router)
    app.include_router(internal.router)
    app.include_router(invites.router)
    app.include_router(invites.lobby_router)
    app.include_router(botmatch.router)
    app.include_router(tutorialmatch.router)
    app.include_router(tutorialmatch.ruleset_router)
    app.include_router(tutorialmatch.progress_router)
    app.include_router(matchqueue.router)
    app.include_router(clientlog.router)
    app.include_router(ws.router)
    return app
