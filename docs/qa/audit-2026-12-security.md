# Security audit, December 2026 (phase 1: find and report)

Run before the closed newcomer playtest. Read-only review of the sources; one local micro-measurement;
no deployed server was touched. Tracking issue: #1214.

`develop` at `798ebe3`. Scope and two named concerns:

1. **Overloading the one process.** The server runs `--workers 1` and holds every match in memory
   (AGENTS.md 5.1): resource exhaustion, unbounded growth, an `await` that blocks the shared tick
   loop, a crash not isolated to one match.
2. **Reading data that is not the caller's.** Above all out of the database or another player's
   match: injection, path traversal, guessable or cross-match opaque ids, fog leaks through
   `PlayerView` / events, auth bypass, token leakage.

Method: reading the paths end to end, with a single timing measurement (`reach` vs `project`). The
newer surface (`tutorial*.py`, `mapgen.py`, `mapworker.py`, `clientlog.py`, `invites.py`,
`leaderboard.py`, `ladder.py`, `rating.py`, `replay_retention.py`, `levelbots.py`, `abuse.py`,
`ratelimit.py`, `bodylimit.py`) was read closely; the 2026-10 core was re-checked for regressions
against the two concerns.

## Severity scale

critical / high / medium / low / info, as in the earlier audits. For a finding exploitable against a
deployed server the step-by-step reproduction is withheld from this public file and is in the
auditor's private report; only location, impact and fix direction are here.

## Summary

| ID | Severity | Finding | Issue | Evidence |
|---|---|---|---|---|
| SEC-01 | medium | No global or per-action rate limit on several DB-backed endpoints: a cheap client can transiently starve the shared DB layer (pool, threads, the single SQLite writer) and delay every match's bookkeeping | #1215, fixed (PR #1217) | code path; a deterministic test |
| SEC-02 | low | `SlidingWindowLimiter.hit()` is O(active keys) per call; a distributed flood with many distinct keys turns the limiter itself into a CPU sink | fixed with #1215 (PR #1217) | code path |
| SEC-03 | low | `GET /api/players/{id}` is unauthenticated and keyed by sequential ids, exposing every player's match history, outcomes and opponent nicks; enumerable | accepted: intended by design (LB-01, #78), owner decision 2026-12-30 | code path |

No critical or high finding. The hardening of the two earlier audits holds (classification below);
the fog projection, the opaque ids and the event whitelist are still sound.

## SEC-01: missing per-action and global rate limits on DB-backed endpoints (medium, #1215)

- **Severity**: medium. A cheap client (a guest token is one `POST /api/guest` away, 10/hour/IP; the
  public reads are anonymous but per-IP throttled) can transiently starve the database layer that
  every live match shares. Not a crash; the effect is degradation, but on one process it reaches all
  matches at once and is repeatable.
- **Location**:
  - No global request-rate limit: `deploy/Caddyfile` (the `/api/*` handler sets only a body-size
    limit, no `rate_limit`) and `apps/server/src/gow_server/app.py` (no app-level request limiter).
  - Authenticated endpoints with no per-action limit that still do DB work:
    `apps/server/src/gow_server/tutorialprogress.py` / `tutorialmatch.py` `PUT`/`GET /api/me/tutorial`
    (the `PUT` is a write + commit, no `enforce(...)`), and `GET /api/me`,
    `GET /api/me/active-match` in `identity.py`.
  - Public reads guarded only by `Limits.public_read`, a `SlidingWindowLimiter(60, 60s)` whose window
    admits a large instantaneous burst, while `get_player` issues ~8-10 queries per request:
    `apps/server/src/gow_server/leaderboard.py` `GET /api/leaderboard`, `GET /api/players/{id}`.
  - Shared backstops: SQLAlchemy default pool (5 + 10 overflow, 30 s timeout, `db.py`); AnyIO
    threadpool 40; SQLite single-writer (WAL, `busy_timeout` 5 s).
- **Impact**: sync endpoints run in the AnyIO threadpool and hold a pooled connection across their
  queries; writes serialize on the one SQLite writer. Enough concurrent cheap requests exhaust the
  connection pool and threads, so the DB work every match depends on queues behind them: result
  writes (`lifecycle._write_result` via `asyncio.to_thread`), guest inserts, and WebSocket `hello`
  token lookups (`ws.account_of`). This is the DB-pool-starvation class the 2026-10 audit raised for
  logins (SRV-03), now reachable through newer, cheaper surface (tutorial progress #1049, the public
  leaderboard/profile #924) that has no per-action throttle.
- **Evidence**: code path. The pool / threadpool / SQLite-writer sizes are the `db.py` defaults and
  the pragmas; the gap is the absence of `enforce(...)` on the endpoints above and of any `rate_limit`
  in the Caddyfile. The exact magnitude under real concurrency is a hypothesis: it was not load-tested
  here (would need `stack:agent`). Reproduction withheld from this public file; it is in the auditor's
  private report.
- **Fix**: add per-action limits to the write/"me" endpoints (reuse `abuse.Limits`); make
  `public_read` a token bucket rather than a wide sliding window; bound DB concurrency (a semaphore) or
  reserve a small connection budget for match bookkeeping; optionally a modest `/api/*` request limit
  at Caddy as defense in depth.
- **Effort**: S to M. Protocol: no. SIM_VERSION: no. DB schema: no.
- **Status**: fixed (#1215, PR #1217).
  - Confirmed by a deterministic test (`apps/server/tests/test_http_db_slots.py`): with the whole pool
    held by HTTP requests a `hello` got no answer. HTTP requests now hold at most 10 of the 15
    connections (`GOW_HTTP_DB_SESSIONS`, `db.http_slot`); past a wait of 3 s they get 503 with
    `Retry-After`, and results, rows of new matches and `hello` keep the rest. A request gives its session back
    before the response is sent, so a slow download holds none.
  - The two writes without a limit, `PUT /api/me/tutorial` and `PUT /api/me/colour` (missed above),
    share one limit per player, 120 per minute (`GOW_ACCOUNT_WRITE_RATE_LIMIT`). The client sends a
    change that was put off again.
  - The authenticated reads got no limit of their own: a limit per player needs the token lookup,
    which is the whole database cost of those reads. The bound above covers them.
  - Not followed: a tighter `public_read` and a limit at Caddy. Both count per address, and behind a
    proxy or a tunnel all players may share one.

## SEC-02: the sliding-window limiter is O(active keys) per hit (low)

- **Severity**: low. Real, but the absolute cost is small until the number of distinct live keys is
  very large, which needs a distributed source (many IPv6 /64s or a botnet).
- **Location**: `apps/server/src/gow_server/ratelimit.py:45-62` (`SlidingWindowLimiter.hit` calls
  `_forget_before`, which does `for key in list(self._hits)` on every single hit).
- **Impact**: every rate-limit check rebuilds the full key list and walks all keys, so the cost of one
  check grows with the number of keys seen within the window. The limiters that are meant to absorb a
  flood (`public_read`, guest creation, logins) run in the AnyIO threadpool; under a flood with many
  distinct keys the limiter itself becomes super-linear CPU, amplifying rather than damping the flood.
  Single-attacker impact is bounded because IP keys collapse to a /64 (`ip_key`), so this needs a wide
  address range.
- **Evidence**: code path.
- **Fix**: forget lazily per accessed key (trim only that key's deque on its own hit) and sweep empty
  keys on a periodic timer or an occasional amortized pass, instead of scanning every key on every hit.
- **Effort**: S. Protocol: no. DB schema: no.
- **Status**: fixed (#1215, PR #1217): a hit trims only its own key, all keys are swept once per
  window.

## SEC-03: full match history of every player is public and enumerable (low)

- **Severity**: low, and possibly intended (the public leaderboard and profile feature, #924). Flagged
  because the closed playtest introduces real newcomers.
- **Location**: `apps/server/src/gow_server/leaderboard.py` `GET /api/players/{player_id}` (unauthenticated,
  `player_id` is the sequential DB row id) and its `_history` / `_opponents` helpers.
- **Impact**: anyone who can reach the server can walk player ids 1, 2, 3, ... and read each player's
  (guests included) nick, record, and last 20 matches with outcomes and opponent nicks, i.e. the whole
  roster and the who-played-whom graph, including private invite matches. No token is needed; only the
  per-IP `public_read` budget applies (see SEC-01 and SEC-02 for that budget).
- **Evidence**: code path; `get_player` takes `player_id: int` from the path and returns the profile and
  history unconditionally for any existing, non-blocked id.
- **Fix**: confirm the intent for the playtest. If roster-wide exposure is not wanted, require a token
  for profiles, or key them by a non-sequential opaque id, or restrict the visible history to rated
  matches / the caller's own.
- **Effort**: S. Protocol: no (profiles are HTTP). DB schema: no.
- **Status**: accepted: intended by design (LB-01, #78), owner decision 2026-12-30. No change.

## Status of the earlier audits

`docs/qa/security-audit.md` (QA-04, 2026-10-07) and `docs/qa/audit-2026-10.md`, "Server and security"
(SRV). Re-checked by reading the current sources.

| Item | Status now | How checked |
|---|---|---|
| SRV-01 body size limit | fixed (#411), holds | `bodylimit.BodySizeLimitMiddleware` (413 by `Content-Length` and by streamed-byte count) registered in `app.py`; `max_request_body_bytes` 32 KiB |
| SRV-02 global match cap; bot matches without a connection | fixed (#412), holds | `MatchManager.check_capacity` (`max_matches` 30, `max_bot_matches` 10), `lifecycle.start` claims and checks capacity on every path (verified the pool-map branch of `botmatch.create` does not bypass it), `bot_connect_timeout_s` never-started drop |
| SRV-03 unbounded concurrent scrypt | fixed (#413), holds | `settings.scrypt_concurrency` (3) semaphore in `passwords`; `login`/`set_password` hash outside the DB transaction (`session.rollback()` before `verify`) |
| SRV-04 rated ladder boosting | fixed/moot (#414) | rating is off (`rating_enabled` default false, #924): no rating plan, no queue ban, leaderboard empty; revisit if rating is turned on |
| SRV-05 per-IP key is the exact address | #415 still open | the IPv6 /64 part is now mitigated: `ratelimit.ip_key` collapses IPv6 to its /64 and is used by `identity.client_ip`; the remaining open part is the Docker userland-proxy hypothesis (needs the VPS) |
| SRV-06 nick-login lockout for everyone | addressed | `Limits.login_nick` keyed by `nick\nclient` plus a high-ceiling `login_nick_total` alert, not a single per-nick cap |
| F5 replay status side channel | accepted, still present | `replays.get_replay` returns 404/401/403/202/410 by state |
| Fog projection, opaque ids, event whitelist | sound | below |

## Checked and found sound

- **Opaque ids / `match_key`**: `match_key = secrets.token_bytes(32)` per match, never leaves the
  process (`matches.py`); ids are keyed blake2b of `(player, internal)` with a per-match
  personalization (`view.opaque_id`), 63 bits, so they are not guessable and not stable across
  matches. `resolve` maps only own groups; an unknown id becomes a negative id rejected as
  `NOT_FOUND_OR_HIDDEN`.
- **Event fog**: `gow_protocol.convert.event_for_player` routes `PRIVATE_KINDS` only to the owner (by
  `player`, or `owner` for `warehouse_lost`), `PUBLIC_KINDS` and `FIGHT_KINDS` to both; `_wire_data`
  drops every field not in `EVENT_FIELDS` and translates only `EVENT_ID_FIELDS` to the receiver's
  opaque ids. Spot-checked the newer kinds: fight events carry no group id of either side (only the
  translated `fight`), `toll_taken` carries no payer id (only `toll_paid` does, to the payer),
  `fight_group` is owner-only. Matches the documented DEC-24/29/32/33/43 rules and the
  `test_event_fields.py` contract.
- **`reach` on the event loop**: `ws._read` computes `reach`/`resync`/`snapshot` inline, not in a
  thread, but measured `reach` is 0.12 ms (cheaper than `project` at 0.44 ms) on `crossroads` (49
  nodes); bounded by the per-connection token bucket (20/s, burst 60) and the match caps. This is the
  already-documented minor resync amplifier, not a new finding.
- **Injection / path traversal**: no raw SQL anywhere in `gow_server` (ORM `select()`); `backup.py`
  uses parameterized `VACUUM INTO ?` and constant pragmas. Map ids are `fullmatch`-checked
  (`live-[0-9a-f]{12}`) before any store path is built; `replays.frames_file` resolves inside
  `replays_dir` (`is_relative_to`); `mapworker` writes to a staging dir and `os.replace`s in.
- **Tokens**: `secrets.token_urlsafe(32)`, only SHA-256 stored; never in URLs or logs; `clientlog`
  scrubs 32+ char runs and caps lengths.
- **Tutorial (newest surface)**: client commands pass `TutorialDirector.admit` against the chapter's
  allow-list; `facts_of` guards the edge index; `tutorialprogress.write_flags` keeps the
  server-owned `done` list and validates flags; a bad stored document falls back to empty progress.
  No crash or unbounded growth found.
- **Crash isolation**: each match is its own task; an exception ends only that task
  (`MatchManager._done` logs and alerts), it does not take down the loop or other matches.

## What was not checked / is a hypothesis

- The magnitude of SEC-01 under real concurrency (pool/thread/SQLite-writer saturation) was not
  load-tested. The starvation of the pool itself was confirmed later by a deterministic test (#1215).
- The Docker userland-proxy half of SRV-05 (#415) needs the VPS; not reproducible on this machine.
- No expanded Hypothesis fuzz of all `mvp-7` commands was run for a sim crash; the existing
  `test_command_fuzz.py` was read, not extended.
- Client-side (CSP, XSS, `localStorage` token) is out of this server-scoped pass and was covered by
  the 2026-10 client audit.
