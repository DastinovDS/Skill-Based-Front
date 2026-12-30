"""SQLite engine, sessions and migrations (AGENTS.md, section 9).

The SQLAlchemy API here is synchronous. Use it only in ``def`` endpoints (FastAPI runs them in
its threadpool) or through ``asyncio.to_thread``; never inside ``async def`` or a match tick:
a blocking call there stalls the event loop of every match.

The engine has one connection pool: SQLAlchemy's default, 15 connections (5 and 10 of overflow).
HTTP requests may hold only ``http_db_sessions`` of them at once (``http_slot``, #1215), so the rest
stays for the bookkeeping of matches, which uses ``app.state.sessions`` directly: results, starts,
replays, the token lookup of ``hello``.
"""

import asyncio
from collections.abc import AsyncGenerator, Iterator
from pathlib import Path
from typing import Annotated, Final

from alembic import command
from alembic.config import Config
from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import Engine, create_engine, event
from sqlalchemy.engine import make_url
from sqlalchemy.engine.interfaces import DBAPIConnection
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import ConnectionPoolEntry

MIGRATIONS_DIR: Final = Path(__file__).parent / "migrations"

# busy_timeout first, so that switching to WAL waits for a lock instead of failing.
SQLITE_PRAGMAS: Final = (
    "PRAGMA busy_timeout=5000",
    "PRAGMA journal_mode=WAL",
    "PRAGMA synchronous=NORMAL",
    "PRAGMA foreign_keys=ON",
)


def create_db_engine(url: str) -> Engine:
    """An engine for a SQLite URL; every new connection gets ``SQLITE_PRAGMAS``."""
    sa_url = make_url(url)
    if sa_url.get_backend_name() != "sqlite":
        raise ValueError(f"only SQLite is supported, got {sa_url.get_backend_name()!r}")
    if sa_url.database and sa_url.database != ":memory:":
        Path(sa_url.database).parent.mkdir(parents=True, exist_ok=True)
    engine = create_engine(sa_url)
    event.listen(engine, "connect", _set_sqlite_pragmas)
    return engine


def _set_sqlite_pragmas(dbapi_connection: DBAPIConnection, _record: ConnectionPoolEntry) -> None:
    cursor = dbapi_connection.cursor()
    try:
        for pragma in SQLITE_PRAGMAS:
            cursor.execute(pragma)
    finally:
        cursor.close()


def upgrade_to_head(engine: Engine) -> None:
    """Apply all migrations (``alembic upgrade head``) on ``engine``. Blocking."""
    config = Config()
    config.set_main_option("script_location", str(MIGRATIONS_DIR))
    with engine.connect() as connection:
        config.attributes["connection"] = connection
        command.upgrade(config, "head")


async def http_slot(request: Request) -> AsyncGenerator[None]:
    """One of the ``http_db_sessions`` places of HTTP requests in the connection pool (#1215).

    The wait is on the event loop and takes no thread: a thread blocked on the pool would be
    missing for the requests that hold a connection and need a thread to finish. 503 with
    ``Retry-After`` after ``http_db_wait_s``.
    """
    slots: asyncio.Semaphore = request.app.state.http_db_slots
    try:
        async with asyncio.timeout(request.app.state.settings.http_db_wait_s):
            await slots.acquire()
    except TimeoutError:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="server is busy, try again in a moment",
            headers={"Retry-After": "1"},
        ) from None
    try:
        yield
    finally:
        slots.release()


def get_session(
    request: Request, _slot: Annotated[None, Depends(http_slot, scope="function")]
) -> Iterator[Session]:
    """FastAPI dependency: a session per request. Only for ``def`` endpoints."""
    sessions: sessionmaker[Session] = request.app.state.sessions
    with sessions() as session:
        yield session


# scope="function": closed before the response is sent, so a slow download (a replay) holds none.
DbSession = Annotated[Session, Depends(get_session, scope="function")]
