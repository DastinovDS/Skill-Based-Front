"""#1215: the bookkeeping of matches gets its database connection while HTTP holds all of its own.

The HTTP side is occupied by requests that hold a session and wait for an event of the test: no
load, no timing. ``HELD`` is what the default settings let in at once (``http_db_sessions``).
"""

import asyncio
import threading
from collections.abc import AsyncGenerator, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Final

import httpx2
import pytest
import uvicorn
from fastapi import FastAPI
from sqlalchemy import text
from websockets.asyncio.client import connect
from websockets.typing import Origin

from gow_protocol.codec import decode_server, encode
from gow_protocol.commands import ForfeitCmd
from gow_protocol.messages import PROTOCOL_VERSION, HelloMsg, WelcomeMsg
from gow_server.app import create_app
from gow_server.clock import ManualClock
from gow_server.db import DbSession
from gow_server.models import Match
from gow_server.settings import Settings

ROOT: Final = Path(__file__).parents[3]
HELD: Final = 10
WAIT_S: Final = 15.0
"""How long a step may take before the test fails; nothing waits for it to pass."""


@dataclass
class Holders:
    """``GET /hold``: a request that reads the database and keeps its session until ``release``."""

    inside: int = 0
    lock: threading.Lock = field(default_factory=threading.Lock)
    release: threading.Event = field(default_factory=threading.Event)

    def install(self, app: FastAPI) -> None:
        @app.get("/hold")
        def hold(session: DbSession) -> None:  # pyright: ignore[reportUnusedFunction]
            session.execute(text("SELECT 1"))
            with self.lock:
                self.inside += 1
            self.release.wait()


@dataclass
class Live:
    app: FastAPI
    clock: ManualClock
    http: httpx2.AsyncClient
    ws_base: str
    holders: Holders

    def status(self, match_id: str) -> str:
        with self.app.state.sessions() as session:
            return session.get_one(Match, int(match_id)).status


async def until(condition: Callable[[], bool]) -> None:
    async with asyncio.timeout(WAIT_S):
        while not condition():
            await asyncio.sleep(0.01)


@asynccontextmanager
async def live_server(settings: Settings) -> AsyncGenerator[Live]:
    clock = ManualClock()
    app = create_app(settings, clock)
    holders = Holders()
    holders.install(app)
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=0, log_config=None))
    task = asyncio.create_task(server.serve())
    while not server.started:
        await asyncio.sleep(0.01)
    host = f"127.0.0.1:{server.servers[0].sockets[0].getsockname()[1]}"
    try:
        async with httpx2.AsyncClient(base_url=f"http://{host}", timeout=WAIT_S) as http:
            yield Live(app, clock, http, f"ws://{host}", holders)
    finally:
        holders.release.set()
        server.should_exit = True
        await task


@pytest.fixture
def live_settings(settings: Settings) -> Settings:
    return settings.model_copy(
        update={"ruleset_path": ROOT / "rulesets" / "test-short.toml", "http_db_wait_s": 0.05}
    )


def test_a_result_is_saved_and_a_hello_answered_while_http_is_full(
    live_settings: Settings,
) -> None:
    async def scenario() -> None:
        async with live_server(live_settings) as live:
            guest = (await live.http.post("/api/guest", json={"nick": "alice"})).json()
            token: str = guest["token"]
            headers = {"Authorization": f"Bearer {token}"}
            started = await live.http.post(
                "/api/bot-matches", json={"level": "easy", "map_id": "line3"}, headers=headers
            )
            assert started.status_code == 201, started.text
            match_id: str = started.json()["match_id"]
            runner = live.app.state.matches.get(match_id)
            assert runner is not None and runner.bot is not None

            # More requests than the whole connection pool (15) has room for.
            holding = [asyncio.create_task(live.http.get("/hold")) for _ in range(20)]
            # The first HELD hold their sessions; the others wait for a place and give up.
            await until(lambda: sum(task.done() for task in holding) == len(holding) - HELD)
            refused = [task.result() for task in holding if task.done()]
            assert {(r.status_code, r.headers.get("Retry-After")) for r in refused} == {(503, "1")}
            assert live.holders.inside == HELD

            async with asyncio.timeout(WAIT_S):
                async with connect(
                    f"{live.ws_base}/ws/match/{match_id}",
                    origin=Origin(live.ws_base.replace("ws", "http", 1)),
                ) as ws:
                    await ws.send(encode(HelloMsg(protocol_version=PROTOCOL_VERSION, token=token)))
                    assert isinstance(decode_server(await ws.recv()), WelcomeMsg)

                    assert runner.submit(1 - runner.bot.slot, 1, ForfeitCmd())
                    while await asyncio.to_thread(live.status, match_id) != "saved":
                        live.clock.advance(0.1)
                        await asyncio.sleep(0.01)
            assert live.holders.inside == HELD  # nobody was let go meanwhile

            live.holders.release.set()
            async with asyncio.timeout(WAIT_S):
                done = await asyncio.gather(*holding)
            assert [r.status_code for r in done].count(200) == HELD
            # The places are free again.
            assert (await live.http.get("/api/me", headers=headers)).status_code == 200

    asyncio.run(scenario())
