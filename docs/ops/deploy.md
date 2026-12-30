# VPS deployment, deploys, backups (OPS-03, #82)

Placeholders: `<VPS_HOST>` (the server IP or name), `<DOMAIN>` (the game domain), `<REPO_URL>` (the repository URL
for `git clone`). The project domain is `finesimperii.com` (owner decision of 2026-11-07, DNS on Cloudflare); the
examples below keep the `<DOMAIN>` placeholder where the text is generic. There are no server addresses or other personal
data in the repository.

What was checked locally (`HTTP_PORT=8080 HTTPS_PORT=8443 deploy/deploy-test.sh`, also in the CI job `docker`):
a deploy, a rollback of a broken release with the data kept, a backup of a running server and a restore into a clean volume.
What needs a real server is marked **[manual]**.

## 1. Preparing the VPS [manual]

Hetzner Cloud, Debian 13 or Ubuntu 24.04, from 2 GB RAM (building the client image). Right at creation
add an SSH key and a Hetzner Cloud Firewall: incoming only 22/tcp, 80/tcp, 443/tcp, 443/udp.

```sh
ssh root@<VPS_HOST>
apt-get update && apt-get -y upgrade
apt-get -y install ca-certificates curl git ufw unattended-upgrades rsync
# Docker Engine and Compose v2 from the official repository: https://docs.docker.com/engine/install/debian/
# (for Ubuntu: .../install/ubuntu/), packages docker-ce docker-compose-plugin docker-buildx-plugin.

# A non-root user. The docker group is equal to root in rights: on a server with a single service this is a
# deliberate compromise; the alternative: rootless Docker.
adduser --disabled-password --gecos "" gow
usermod -aG docker gow
install -d -m 700 -o gow -g gow /home/gow/.ssh
install -m 600 -o gow -g gow /root/.ssh/authorized_keys /home/gow/.ssh/authorized_keys
install -d -m 700 -o gow -g gow /var/backups/skill-based-front

# Container log rotation, otherwise they fill the disk.
printf '{ "log-driver": "json-file", "log-opts": { "max-size": "10m", "max-file": "3" } }\n' \
  > /etc/docker/daemon.json && systemctl restart docker

# Firewall. Docker publishes ports bypassing ufw, but only Caddy's 80/443 are published outward.
ufw default deny incoming && ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp \
  && ufw allow 443/udp && ufw --force enable

# SSH: keys only, no root. First check the login `ssh gow@<VPS_HOST>` from a second terminal.
printf 'PermitRootLogin no\nPasswordAuthentication no\nKbdInteractiveAuthentication no\n' \
  > /etc/ssh/sshd_config.d/10-hardening.conf && sshd -t && systemctl reload ssh

dpkg-reconfigure -f noninteractive unattended-upgrades
```

Hardening checklist: [ ] SSH login only by key and not as root; [ ] ufw and the Cloud Firewall let through only
22, 80, 443; [ ] `docker compose ps`: only `caddy` publishes a port outward; [ ] automatic security updates
are enabled; [ ] `.env` has mode 600 and is not in git; [ ] backups are copied off the server (section 4).

## 2. The first deploy [manual]

DNS: the A record `<DOMAIN>` (`finesimperii.com`) points to `<VPS_HOST>`, before Caddy starts (otherwise ACME will not issue a certificate).
The record in Cloudflare is in "DNS only" mode (grey cloud, owner decision of 2026-11-07): the A record points straight to the VPS and
Caddy gets the Let's Encrypt certificate itself. If the Cloudflare proxy (orange cloud) is turned on later: SSL mode Full (strict),
WebSockets enabled, and `trusted_proxies` in Caddy with the Cloudflare ranges, so the per-IP limits see the player's address
(see "The per-IP limit works only with the real client address" in section 8).
No AAAA record (owner's decision of 2026-10-28): the production domain stays IPv4 only until the check in section 8, "IPv6 and the per-IP limits", is done on the VPS. The server keys IPv6 clients by their /64 since #415, but whether it sees the real client address behind Docker is still unverified.

```sh
ssh gow@<VPS_HOST>
git clone <REPO_URL> ~/skill-based-front && cd ~/skill-based-front   # private repository: a read-only deploy key
cp .env.example .env && chmod 600 .env
# In .env: SITE_ADDRESS=finesimperii.com, DEPLOY_BASE_URL=https://finesimperii.com, BACKUP_DIR=/var/backups/skill-based-front
deploy/deploy.sh origin/main
BASE_URL=https://finesimperii.com deploy/check-caddy.sh   # needs Node to compare the CSP; can be run from a laptop
sudo cp deploy/systemd/gow-backup.* /etc/systemd/system/ && sudo systemctl enable --now gow-backup.timer
```

Secrets and settings live only in `~/skill-based-front/.env` on the server (`.gitignore` excludes `.env*`,
`.dockerignore` keeps them out of the image). There are no secrets now: guest tokens are created by the server, certificates by Caddy.

Every `GOW_*` setting of the README table reaches the server through `compose.yaml` (`${GOW_X:-default}`), so it is set
in `.env` or in the environment of `docker compose` (locally: `GOW_RATING_ENABLED=true mise run stack`). Two start flags
of the out-of-game rework (#919, #924):

- `GOW_RATING_ENABLED` (`false`): no rating at MVP, every match is unrated, the queue included; no rating, calibration or
  queue ban is written, the leaderboard is empty. `true` rates the queue as before (DEC-34). Pauses do not change: the
  queue has none, bot and invite matches one per player.
- `GOW_QUEUE_MAPS` (`pool`): where a queue match takes its map. `generated`: a map made for each found pair (the
  per-match maps of section 4, `GOW_MAPGEN_*`), a pool map when it cannot be made in time; such a match is never rated.
  For test sessions on generated maps only.

## 3. A regular deploy and rollback

```sh
ssh gow@<VPS_HOST> 'cd ~/skill-based-front && deploy/deploy.sh origin/main'   # or a release tag
```

`deploy/deploy.sh [ref]`: a clean working copy → `git checkout --detach ref` → the current images are tagged
`:previous` → build → draining matches → the `predeploy` backup → `docker compose up --wait` (container healthchecks) and
`GET $DEPLOY_BASE_URL/api/health`. If the new version did not come up: a return to the previous commit and images,
a restore of the `predeploy` backup (the new version could have applied a migration), a start, exit with code 1.
Data changes made during the failed start are lost.

Draining matches (SRV-02, #47): after the build and before the backup `deploy.sh` asks the running server not to start
new matches (`POST /internal/drain` from inside the `app` container, the endpoint answers only on loopback and without proxy headers (#194),
Caddy does not proxy it) and waits until the number of active matches becomes 0, for no longer than
`DEPLOY_DRAIN_TIMEOUT` seconds (1200 by default: a 15-minute match, DEC-22, plus a reserve). On timeout the deploy
goes on, and the remaining matches are cut off by the switch. If the deploy stopped before the switch
(for example, the backup failed), draining is cancelled (`DELETE /internal/drain`). A server older than #47 has no
such endpoint: then a warning, and the deploy goes on without draining. The state by hand:
`docker compose exec app python -c "import urllib.request as u; print(u.urlopen('http://127.0.0.1:8000/internal/drain').read())"`.

A manual rollback to a specific version: `deploy/deploy.sh <previous-tag>`; if the DB schema is newer than the code,
then `deploy/restore.sh <the predeploy backup of this deploy>`.

## 4. Backups

- `deploy/backup.sh [label]` makes two things (SRV-08, #515):
  - `$BACKUP_DIR/gow-<UTC time>-<label>.tar.gz` with `gow.db` only (a `VACUUM INTO` snapshot, safe with a running
    server and WAL; `PRAGMA integrity_check` before packing). The last `BACKUP_KEEP` (14 by default) archives of each
    label are kept; they are small, because the replays are not in them any more.
  - the mirror `$BACKUP_DIR/replays/`: the replay files never change once written, so each run copies only the files
    modified since the previous run (`replays/.last-sync` holds the stamp, set back two minutes) and removes from the
    mirror what the server's retention removed. The first run copies everything. The database is snapshotted first
    and the replays copied after it, so the mirror holds every file the archive refers to.
  - The script fails (and the deploy stops at the `predeploy` backup) if the replays directory in the container is
    missing: an empty file list must not wipe the mirror.
  - A one-off full archive with the replays inside (the old format):
    `docker compose exec -T app python -m gow_server.backup create --with-replays > full.tar.gz`.
- **Replay retention** (#525, SRV-08 #515): the server keeps at most `GOW_REPLAY_KEEP_PER_PLAYER` (5 by default) replays
  per account. The command log and the frames file of a finished match are kept while the match is among the N most
  recent finished matches of at least one of its human players; a bot opponent does not count, a guest is an account,
  rated and unrated matches follow the same cap (`0` switches the cap off). Optional extra limits, off by default:
  `GOW_REPLAY_RETENTION_DAYS` (unrated matches) and `GOW_REPLAY_RATED_RETENTION_DAYS` (rated), in days from the end of
  the match; a replay goes when it is outside the cap or past a limit. A task in the server runs at start-up and then
  every `GOW_REPLAY_CLEANUP_INTERVAL_S` (3600 s), in a thread; it also removes files of no match (a reset database, a
  leftover `.tmp`) once they are older than the unrated limit (7 days when there is none). A match that is running or
  whose frames are being built is skipped. The `matches` row stays with `replay_path = NULL` and `replay_expired_at`
  set: result and rating are kept, and `GET /api/replays/{id}` answers `410` with `"reason": "expired"` (the viewer says
  "no longer available"). Each pass logs `replay cleanup` with the counts of files, bytes, matches and archived logs.
  Disk use of the volume: `docker compose exec app du -sh /data/replays`.
- **Per-match maps** (#884). A private invite or a bot match without a map choice, and a queue match with
  `GOW_QUEUE_MAPS=generated` (#924), plays a map the server makes for it
  (`docs/design/map-format.md`, "A new map for every match"). The maps live in `/data/replays/maps/` (on the data
  volume, next to the replays; `<id>.json`, the background, thumbnail, preview, `src/` and `geo/`, about 0.5 MB a map)
  and go with the replays: the same cleanup pass removes a map once its match is over and has no replay file left, a
  map no match row names (an invite that never started) after a day, and a `.tmp-<id>/` folder of a worker that died
  after a day; the `replay cleanup` log line counts them (`maps_removed`). The incremental replay backup mirrors only
  the command logs and frames files: the frames file embeds its map, so a restored replay plays without the map folder,
  and the statistics archive below copies the map of a log next to it. Settings: `GOW_MAPGEN_ENABLED` (`false`: pool
  maps only, as before #884), `GOW_MAPGEN_WORKERS` (1), `GOW_MAPGEN_MAX_PENDING` (4: past it a match plays a pool map at
  once), `GOW_MAPGEN_WAIT_S` (60: the longest a match waits for its map). Each map is made in a fresh worker process
  (`nice` 10, the out-of-memory killer's first choice): about 5 s (2.5 to 20 s), and up to about 0.65 GB of memory while
  it bakes a 55-node map. Under the 1 GB of `APP_MEM_LIMIT` a map made while the replay worker and many matches are busy
  can run out of memory: the kernel then kills the map worker, not the server, and the match plays a pool map (checked
  with a 450 MB limit). If `gow_maps_fallback_total` grows, raise `APP_MEM_LIMIT` (the VPS has 2 GB) or set
  `GOW_MAPGEN_ENABLED=false`.
- **Another bot at a difficulty level, for a playtest** (#1037). `GOW_LEVEL_BOTS` is a comma-separated list of `level=bot`
  pairs that replace the bot of those levels in bot matches (levels `easy`, `normal`, `hard`, `expert`; the bot names of
  `gow_bots.bots.BOTS`, a smart bot with `@easy`, `@normal` or `@hard`). Play the `owner_style` benchmark as the Expert
  level: `GOW_LEVEL_BOTS='expert=owner_style' mise run stack`; back to the default bots: `mise run stack` without the
  variable (it recreates the `app` container, the volume stays). The client and the protocol are unchanged: the bot
  screen still says what the level normally is, and a replay of such a match shows a plain `Bot`. An unknown level or bot
  stops the start with a message naming the pair; the override is logged at start (`bot levels overridden`). It is
  allowed in `GOW_ENV=prod`: it only chooses which bot answers, and every bot plays from the same fair `PlayerView`.
- **Statistics archive for development and playtests** (#525). To collect the matches of a playtest for analysis, switch
  the archive on: before a replay expires, its command log (`*.jsonl.gz`, a few KB; not the frames file) is copied into
  `GOW_REPLAY_STATS_ARCHIVE_DIR` as `<dir>/<YYYY-MM-DD>/<match id>-<creation time>.jsonl.gz` (the date and time are those
  of the creation of the match, UTC). The copy is written whole (a `.tmp` and a rename) and an existing file is left
  alone, so a repeated pass changes nothing; if a copy fails the replay is kept and tried again at the next pass. The
  server never deletes or serves the archive. A log enters it when the match leaves the last-N window of its players, so
  the newest matches of each account appear later (and `GOW_REPLAY_KEEP_PER_PLAYER=0` archives nothing: nothing expires).
  The log of a match on a per-match map (#884) takes the map along: `<dir>/<YYYY-MM-DD>/maps/<id>.json`.
  The logs contain no nick (the match sides are in the database), see `docs/ops/legal.md`.
  - Enable (the compose stack has a volume `gow-replay-stats` mounted at `/replay-stats` for this): add
    `GOW_REPLAY_STATS_ARCHIVE_DIR=/replay-stats` to `~/skill-based-front/.env` (or the environment of `docker compose`)
    and recreate the app: `docker compose up -d app`. The volume is separate from `gow-data`, so `stack:reset` (which
    removes `gow-data` only) does not wipe it. Without compose, set the variable to any writable directory (not
    `GOW_REPLAYS_DIR` itself).
  - Backups: the archive is **not** in `deploy/backup.sh` (the database archive and the `replays/` mirror do not carry it):
    it is analysis data and can be rebuilt only from matches that no longer exist, so for a playtest copy it out yourself
    (below) before removing the volume (`docker compose down -v` or `docker volume rm <project>_gow-replay-stats` delete it).
  - Analyse with the existing `mise run stats` (`gow-bots stats`, `docs/balance/README.md`), which reads these logs like
    any replay (the ruleset is found by the hash in the header, so the archive of played rulesets must have it):
    ```sh
    mkdir -p stats-copy && docker compose cp app:/replay-stats/. stats-copy/
    docker compose cp app:/data/rulesets/. stats-rulesets/      # only if the played ruleset is not in rulesets/archive
    mise run stats stats-copy/*/*.jsonl.gz --rulesets stats-rulesets --maps maps
    ```
    `mise run stats` prints one table per match; `uv run gow-bots analyze <files>` prints the same as JSONL for a script.
    Switch the archive off again (remove the variable, `docker compose up -d app`) when the playtest is over; the files
    stay until you delete them.
- **[manual] Disk usage alert.** There is no disk metric in the server yet; watch the free space of the VPS and of
  `BACKUP_DIR` from outside (`df -h`, the provider's monitoring). Check once after the first deploy of this change that
  the cleanup removed what you expect (`docker compose logs app | grep "replay cleanup"`).
- The nightly backup: `deploy/systemd/gow-backup.timer` (03:30 UTC, label `nightly`). Check:
  `systemctl list-timers gow-backup.timer`, `journalctl -u gow-backup`.
- **[manual] A copy off the server.** A backup on the same disk does not protect against losing the VPS. For example, a Hetzner
  Storage Box (`<STORAGE_BOX_USER>@<STORAGE_BOX_HOST>`, the SSH key of the user `gow`): add to
  `gow-backup.service` the line
  `ExecStartPost=/usr/bin/rsync -a /var/backups/skill-based-front/ <STORAGE_BOX_USER>@<STORAGE_BOX_HOST>:skill-based-front/`
  and watch the space on the storage side.

## 5. Restore

```sh
deploy/restore.sh /var/backups/skill-based-front/gow-<...>.tar.gz
```

The script stops `app`, checks the archive (`integrity_check`, applied migrations), replaces the database
(together with `-wal`/`-shm`), starts the stack. The replays come from the archive if it has a `replays/` (archives made
before SRV-08), otherwise from the mirror `replays/` in the directory of the archive (mounted read-only into the
one-off container); the mirror is as new as the latest backup, so after restoring an older archive some replays of
matches the database knows may be missing (the viewer then says "unavailable"). On a clean machine: sections 1 and 2 without `deploy.sh`,
copy the archive (`scp`), `docker compose build`, then `deploy/restore.sh <archive>`.

**[manual] A check on a clean machine** (once before a release and once a quarter): a new VPS or a local
machine, restore the latest `nightly`, open the game, make sure a known guest is there
(`GET /api/me` with their token). Locally the same is done by step 3 of `deploy/deploy-test.sh` (the compose project
`gow-restore-test` with a new volume).

## 6. What remains to be done by hand

- [ ] The VPS, the DNS for `<DOMAIN>`, the Cloud Firewall, the steps of section 1.
- [ ] The first deploy, the Let's Encrypt certificate (Caddy gets it itself), `check-caddy.sh` against `https://<DOMAIN>`.
- [ ] The nightly backup timer and the copy off the server.
- [ ] A restore on a clean machine from a real nightly backup.
- [ ] An external availability check of `https://<DOMAIN>/api/health` (section 7).
- [ ] A webhook for alerts, `ALERT_WEBHOOK_URL` in `.env`, the service `gow-alerts` (section 7).
- [ ] The owner's decision: collecting errors with an external service (Sentry and the like), section 7.

## 7. Observability (OPS-04, #83)

### Logs

The server writes JSON lines to the stderr of the `app` container (the fields `ts`, `level`, `logger`, `msg`, `request_id`, the event fields).
The request log has no query string, tokens and invite codes do not get into the logs (tests in `apps/server/tests`).
To view: `docker compose logs -f app`; a whole match: `docker compose logs app | grep '"match_id": "<id>"'`.
Docker log rotation is enabled by section 1. An exception in a match is written with a traceback and `match_id`
(`"msg": "match crashed"`), the other matches go on; exceptions of HTTP handlers are written by uvicorn (`uvicorn.error`) in the same JSON.

Client diagnostics (#810): the page sends its console errors and warnings, stalls (frames later than 200 ms), snapshot gaps over 1 s
and abnormal WebSocket closes to `POST /api/client-log` (at most one batch every 10 s), and a dump of the last 60 s when the
player presses the "mark a problem" key (`F8` by default, rebindable in Settings). The server writes each report as one line of the
logger `gow_server.client` (`"msg": "client report"` or `"client mark"`, with `player_id`, `match_id`, `tick`) to stderr and to
`/client-logs/client.jsonl` on the volume `gow-client-logs`, which `stack:reset` keeps (rotated by `GOW_CLIENT_LOG_MAX_BYTES` and
`GOW_CLIENT_LOG_FILES`). One match: `mise run logs <match>` (`--project sbf-agent` for the agents' stack), or on the server
`docker compose exec -T app python -m gow_server.clientlog <match>`. Reports are limited per player
(`GOW_CLIENT_LOG_RATE_LIMIT` per `GOW_CLIENT_LOG_RATE_WINDOW_S`, 429 past it); tokens are cut out on the client and again on the server.

### Metrics

`GET /internal/metrics` (the Prometheus format). The endpoint answers only on loopback, like `/internal/drain`; Caddy proxies
only `/api/*` and `/ws/*`, and `deploy/check-caddy.sh` checks that the metrics are unreachable from outside. There are no new dependencies
(`apps/server/src/gow_server/metrics.py`). To take them by hand:

```sh
docker compose exec app python -c "import urllib.request as u; print(u.urlopen('http://127.0.0.1:8000/internal/metrics').read().decode())"
```

| Metric | What it is |
|---|---|
| `gow_matches_active` | matches running now |
| `gow_matches_bot_active` | of them, matches against a bot |
| `gow_matches_started_total`, `_finished_total`, `_crashed_total` | match counters |
| `gow_matches_refused_full_total`, `gow_matches_refused_bot_full_total` | matches refused with 503 because `GOW_MAX_MATCHES` or `GOW_MAX_BOT_MATCHES` was reached (#412) |
| `gow_matches_never_started_total` | bot matches dropped because nobody connected within `GOW_BOT_CONNECT_TIMEOUT_S` (#412) |
| `gow_tick_lag_seconds` (histogram) | how much later than scheduled a tick started; the alert threshold is 10% of the tick period = 10 ms at 10 Hz |
| `gow_step_seconds` (histogram) | the duration of one tick; p99: `histogram_quantile(0.99, rate(gow_step_seconds_bucket[5m]))` |
| `gow_bot_overruns_total`, `gow_bot_skipped_total` | bot decisions longer than the 1 ms budget (counted only: a cold core makes most of them longer, #1033) and the calls skipped because a bot spent more than `GOW_BOT_SHARE` of the time (per match the same is written to the `match finished` log) |
| `gow_ws_connections` | open match WebSocket connections |
| `gow_ws_refused_unauth_total` | match WebSockets closed with 1013 because of the cap on connections before `hello` (#199) |
| `gow_outbox_backlog_max` | the longest unsent queue of a connection (the client is not reading) |
| `gow_queue_size` | players in the matchmaking queue: looking for an opponent or confirming a found pair (MM-01) |
| `gow_maps_pending` | per-match maps being made or waiting for a worker (#884) |
| `gow_maps_made_total`, `gow_maps_fallback_total` | per-match maps made; matches that asked for one and played a pool map (the cap, no seed passed, the worker died, `GOW_MAPGEN_WAIT_S`) (#884) |

The load harness (`python -m gow_server.loadtest`, `docs/qa/load.md`) reads the same endpoint before and after a run of N matches.

Prometheus cannot reach inside the container (the endpoint is loopback). To collect, a small collector inside the container is needed next to the application, or
a one-off poll by `cron`; for now manual collection and the logs are enough. [owner's decision]

### Alerts

The server writes an alert as an ERROR line of the logger `gow_server.alerts` with the field `alert`:

- `match_crashed`: a match crashed with an exception (next to it a `match crashed` record with a traceback and the same `match_id`);
- `matches_full`, `bot_matches_full`: a match was refused because the cap on all running matches or on bot matches was reached (#412; at most once per 5 minutes per kind; a `match refused: server full` WARNING record with `cap`, `active`, `bot_active` goes with every refusal). A few now and then is a busy evening; a steady stream of `bot_matches_full` is someone farming bot matches;
- `login_nick_flood`: password logins to one nick from many addresses reached `GOW_LOGIN_NICK_TOTAL_RATE_LIMIT` within the window (#492; at most once per 5 minutes per nick): someone is guessing that account's password from a botnet, or locking it on purpose; the owner can still log in from an address that has not tried;
- `tick_lag`: the average tick lag of a match over the window `GOW_MONITOR_INTERVAL_S` is more than 10% of the tick period or the loop reset the schedule.

The same alert for one match no more often than once in 5 minutes. The `app` container has no way out (the `internal` network),
so the alerts are delivered by the host-side `deploy/alert-forward.sh`: it reads the container log and sends every alert line by POST
(`application/json`, body: the log record) to `ALERT_WEBHOOK_URL`. The webhook address is secret (in `.env`, passed to curl through stdin).

```sh
echo 'ALERT_WEBHOOK_URL=https://<WEBHOOK_HOST>/<TOKEN>' >> .env
sudo cp deploy/systemd/gow-alerts.service /etc/systemd/system/ && sudo systemctl enable --now gow-alerts
```

A check without a server: `echo '{"alert": "test", "msg": "probe"}' | deploy/alert-forward.sh -`.
The body format: for Slack/Telegram and the like a small adapter on the receiver side is needed (ntfy, n8n, Pipedream).

### Errors and external services [owner's decision]

Error collection is done from the logs (above). An external SaaS (Sentry, GlitchTip, Bugsnag) is not connected without the owner's decision:
it would receive player data and requires a dependency in the server and the client (`@sentry/browser` also weakens the CSP: `connect-src`).
Self-hosted GlitchTip is compatible with the Sentry SDK. Client errors are visible only in the browser console for now.

### External availability check [manual]

It is needed from outside the VPS (otherwise the failure of the VPS itself goes unnoticed): UptimeRobot, Better Stack or Healthchecks.io against
`https://<DOMAIN>/api/health` (expect 200 and `{"status":"ok"}`), an interval of 1 minute, a notification to the owner.

## 8. Abuse protection and moderation (MOD-01, #79)

### Limits

All limits live in the memory of one process (a server restart zeroes the counters) and are configured through `GOW_*`
(`.env`, `compose.yaml`, the table in the README). Exceeding: HTTP 429 with the `Retry-After` header.

| What | Key | Default | Where |
|---|---|---|---|
| Creating guests | client IP | 10 per hour | `POST /api/guest` (ID-01) |
| Creating matches (invites and bot matches together) | player | 10 per 10 minutes | `POST /api/matches`, `POST /api/bot-matches` |
| Creating invites (private and public) | player | 10 per minute (`GOW_INVITE_RATE_LIMIT`, `GOW_INVITE_RATE_WINDOW_S`) | `POST /api/matches` |
| Public reads without a token | client IP | 60 per minute (`GOW_PUBLIC_READ_RATE_LIMIT`) | `GET /api/leaderboard`, `GET /api/players/{id}` (LB-01, #78) |
| Changing the nick | player | 3 per day | `PUT /api/me/nick` |
| Small writes to the own account: the colour and the tutorial flags together | player | 120 per minute (`GOW_ACCOUNT_WRITE_RATE_LIMIT`, `GOW_ACCOUNT_WRITE_RATE_WINDOW_S`) | `PUT /api/me/colour`, `PUT /api/me/tutorial` (#1215) |
| Login by nick and password | client IP | 20 per 10 minutes | `POST /api/login` (#374) |
| Login by nick and password | `nick_key` and client IP | 10 per 10 minutes | `POST /api/login`: guessing the password of one account from one address (the key includes the address, #492, so nobody else uses up the owner's budget) |
| Login by nick and password | `nick_key`, all addresses | 200 per 10 minutes (`GOW_LOGIN_NICK_TOTAL_RATE_LIMIT`) | `POST /api/login`: guessing from many addresses; reaching it raises the alert `login_nick_flood` |
| Setting and changing the password | player | 5 per hour | `POST /api/account/password` |
| Joining the matchmaking queue | player | 20 per minute | `POST /api/queue` (MM-01) |
| Commands in a match | connection | 20/s, burst 60 | WebSocket, flooding leads to a disconnect (SRV-03) |
| WebSockets that have not sent `hello` | client IP (IPv6: /64) | 10 (`GOW_WS_UNAUTH_PER_IP`) | the socket is closed at once with 1013 (#199, below) |
| WebSockets that have not sent `hello` | server | 200 (`GOW_WS_UNAUTH_TOTAL`) | the same: a backstop against a flood from many addresses |
| HTTP requests that use the database at once | server | 10 (`GOW_HTTP_DB_SESSIONS`), each waits up to 3 s for a place (`GOW_HTTP_DB_WAIT_S`) | every endpoint with a database session: 503 with `Retry-After` past the wait (#1215); the rest of the connection pool stays for the bookkeeping of matches (results, starts, `hello`) |
| Active match | player | 1 | `409` (SRV-09) |
| Running matches | server | 30 (`GOW_MAX_MATCHES`: the budget of AGENTS.md section 12 for one core), of them against a bot 10 (`GOW_MAX_BOT_MATCHES`, 0 turns bot matches off) | `503` with `Retry-After` on `POST /api/bot-matches`, the second `ready` of an invite and the second `confirm` of the queue; the player stays free (#412) |
| Per-match maps being made | server | 4 (`GOW_MAPGEN_MAX_PENDING`), one worker (`GOW_MAPGEN_WORKERS`) | past it a private invite or a bot match plays a random pool map at once; the creation of a match is limited as above (#884) |
| Bot match without a WebSocket | match | 15 s (`GOW_BOT_CONNECT_TIMEOUT_S`) | the match is dropped as never started: no replay, saved `aborted` / `never_started`, the player is free again (#412) |
| Repeated resigns in rated matches (only with `GOW_RATING_ENABLED=true`) | player | 2nd in 24 hours: 5 minutes out of the queue; 3rd: 30 minutes; 4th and later: 2 hours (the 1st: none) | `POST /api/queue`: `429` with `Retry-After` and a `QueueBan` body (DEC-34, #414; `GOW_RESIGN_*`) |
| Rated matches between the same two accounts (only with `GOW_RATING_ENABLED=true`) | pair of accounts | 3 per 24 hours, then unrated | the matchmaking queue still pairs them, the match is unrated (DEC-34; `GOW_OPPONENT_LIMIT*`) |
| HTTP request body | request | 32 KiB (`GOW_MAX_REQUEST_BODY_BYTES`) | `413` before any parsing, in the server (by `Content-Length` and by counting a streamed body) and, at 64 KB, in Caddy on `/api/*` (SRV-01, #411) |

**The per-IP limit works only with the real client address.** The server takes the address from `request.client`, and uvicorn
puts `X-Forwarded-For` there only from trusted proxies (`GOW_FORWARDED_ALLOW_IPS`). In `compose.yaml`
it is set to `*`: the `app` container is reachable only from the internal network, that is only by Caddy, and Caddy replaces the
`X-Forwarded-For` sent by the client with the real address. If you run the server without Caddy on a public port, keep the
default `127.0.0.1`: otherwise a client will forge the address and bypass the limit. If there is one more proxy behind Caddy
(Cloudflare and the like), `trusted_proxies` must be configured in Caddy, otherwise the limit will see the address of that
proxy and count all players as one client.

**IPv4 and IPv6 keys (#415).** Every per-IP limit (guests, logins) uses one helper, `gow_server.ratelimit.ip_key`: an IPv4 client is
keyed by the address, an IPv6 client by its /64 prefix (a client usually controls a whole /64, so each of its addresses would be a
fresh budget), an IPv4-mapped IPv6 address by the IPv4 address.

#### Connections before `hello` (QA-04, #199)

A match WebSocket is accepted before anything is known about the client and waits for `hello` for up to `GOW_WS_HELLO_TIMEOUT_S`
(5 s); the message bucket starts only after it. `gow_server.ws` therefore counts the sockets that have not sent `hello` yet
(`ConnectionGate` in `gow_server.ratelimit`): per client address (`ip_key`, so an IPv6 client is its /64) and in total. A socket over either
cap is accepted and closed at once with code **1013** (RFC 6455 "Try Again Later"; the protocol does not define it, and the client reconnects
with backoff on any code it does not know), before any database work. The count ends when `hello` was read or the socket is gone, so
connected players are not counted and the caps do not limit parallel matches (the count of a normal client is zero for all but the
milliseconds between the upgrade and `hello`). A refusal is counted in `gow_ws_refused_unauth_total` and logged without the address.
Defaults: 10 per address (a shared NAT of an office or a school is fine: each socket is counted for milliseconds), 200 in total (well below
the file descriptor limit; check it with `docker compose exec app sh -c 'ulimit -n'`). The per-address cap holds only with the
real client address, see above.

**uvicorn `limit_concurrency` is deliberately not set.** Reading the uvicorn source (httptools implementation): the limit is checked for plain HTTP
requests only, an upgrade to WebSocket is handed on before the check, so it would not stop a WebSocket flood. It also compares
the number of *all* open connections, live match sockets included (60 for 30 matches), so a flood of idle sockets would turn every
HTTP request into `503`, which is worse than the flood. Behind Caddy all connections come from Caddy's address anyway, so uvicorn
cannot tell clients apart. A global ceiling on HTTP therefore belongs in Caddy or a firewall rule on the VPS (`ufw limit`/`nftables`
`ct count over N` on 80/443) `[manual]`, if the owner wants one: the application layer above covers what it can know.

Not covered: slow requests before the HTTP upgrade (slowloris) are Caddy's job (its server `timeouts`; not tuned here), and many addresses
each opening a few sockets still fill the total of 200 for 5 seconds at a time: a legitimate player then sees 1013 and retries
within the backoff.

#### IPv6 and the per-IP limits `[manual]`

The code cannot tell what address Docker hands to Caddy. Hypothesis: if the `edge` network has no IPv6, Docker's userland proxy accepts
IPv6 connections on `[::]:443` and opens a new IPv4 connection to the container, so Caddy (and the server behind it) sees the bridge
gateway address for **every** IPv6 client. Then all IPv6 players share one key and one of them can exhaust guest creation and
logins for the others. Owner's decision (2026-10-28): **no AAAA record until this check passes on the VPS.** Docker Desktop on macOS
is not representative, so it cannot be checked locally.

Check, on the VPS (a few minutes, the stack keeps running):

1. Find the IPv6 address of the VPS (`ip -6 addr show scope global`; a Hetzner VPS has a /64). `[::]:443` is published without any DNS record.
2. Temporarily log requests in Caddy: add `log` to the site block of `deploy/Caddyfile` (its JSON line has `request.remote_ip`),
   `docker compose up -d --build caddy`. Do not commit this change.
3. From a machine with IPv6 (not the VPS itself, which would use the loopback path; a phone on mobile data is fine) call
   `curl -6 -sk --resolve <DOMAIN>:443:[<VPS_IPV6>] https://<DOMAIN>/api/maps -o /dev/null`, and the same with `curl -4`.
4. `docker compose logs caddy | grep remote_ip`: the IPv6 request must show the client's own IPv6 address.
   - It does: the server sees real addresses, and `ip_key` does the rest. Remove the `log` directive, rebuild Caddy, and the AAAA record
     may be added.
   - It shows the bridge gateway (`172.x.0.1`, `fd..`) or any address that is the same for every client: fix it before any AAAA record,
     either with `enable_ipv6: true` on the `edge` network in `compose.yaml` (the Docker daemon needs `ip6tables` enabled in
     `/etc/docker/daemon.json`) or with `"userland-proxy": false` in `daemon.json`. Repeat steps 3 and 4. Keep the
     result and the fix in this section.
5. Remove the temporary `log`, rebuild Caddy (`docker compose up -d --build caddy`) and make sure `git status` on the VPS is clean.

Until it is done: IPv4 clients are keyed by their real address, so the limits hold for them. Note that the ports are published on `[::]` too,
so a client that knows the VPS IPv6 address can connect without any AAAA record; the missing record only keeps ordinary players off IPv6.

### Nicks

The rules (`gow_server/nicks.py`, the rationale is in the module docstring):

- format: 3 to 16 characters, letters of one script (a mix of Latin and Cyrillic in one nick is forbidden), digits, `_`, `-`;
- uniqueness by "skeleton": case, diacritics, `_`/`-` and look-alike letters do not make a nick new
  (`Cap` and the Cyrillic `Сар`, `Ilya` and `llya`, `Pro100` and `Pr0lOO` are counted as one nick). The look-alike table is
  manual and covers Cyrillic and Greek against Latin, it is not the full Unicode TR39 `confusables.txt`;
- reserved nicks (`admin`, `moderator`, `support`, `админ`, ... with digits at the end) and forbidden words
  (a short built-in list, compared by skeleton, so `sh1t` and `f_u_c_k` are cut off too). The list
  looks for substrings, so a harmless nick sometimes falls under the ban: then rename the player with `gow-admin rename`.
  Your own words: the file `GOW_NICK_BLOCKLIST_FILE` (one word per line, for example `/data/nick-blocklist.txt` on the volume).

Migration `0004` recomputes the `nick_key` of existing players by the new rule; if two nicks now coincide,
the key of the later one gets the suffix `#<id>`, and it is worth renaming.

### The admin script `gow-admin`

```sh
docker compose exec app gow-admin show <player>            # id or nick
docker compose exec app gow-admin rename <player> <nick>
docker compose exec app gow-admin block <player>
docker compose exec app gow-admin unblock <player>
docker compose exec app gow-admin reset-password <player>   # the new password is entered twice, no echo
```

A blocked account gets 403 on every HTTP request and a refusal at the next connection to a match WebSocket;
a match already in progress goes on to the end or to a technical defeat by the reconnect timer. `rename` checks the format
and uniqueness, but not the lists of forbidden words (the operator decides). Without Docker: `uv run gow-admin ...` with the same
`GOW_DATABASE_URL`. The script works with the database while the server is running (SQLite WAL).

`reset-password` (#374): players have no password recovery, the reset is done by the operator. The password is not passed as an argument
and is not printed: the script asks for it twice on the terminal (`docker compose exec` gives a terminal). The old token
stops working on all devices; the player logs in with the nick and the new password that the operator passed to them
(by agreement, as with deletion on request, `docs/ops/legal.md`). The password: 10..128 characters after NFKC.
The scrypt parameters of new hashes: `GOW_SCRYPT_N` (2^15), `GOW_SCRYPT_R` (8), `GOW_SCRYPT_P` (1), `GOW_SCRYPT_MAXMEM`
(64 MB); a hash stores its own parameters, so they can be raised without resetting passwords. `[manual]` Measure the hash time
on the VPS (a target of 50..100 ms) and change `GOW_SCRYPT_N` if needed. The login limits: the table above.
At most `GOW_SCRYPT_CONCURRENCY` (3) scrypt runs go at once (each about 32 MiB, so about 100 MiB at most): a login or a password
change over that gets `503` with `Retry-After: 1` at once instead of queueing. The hash runs without a database connection
(read, release, hash, write), so a login burst does not starve match inserts and WebSocket token lookups (#413).

### What is not done

Player reports about nicks and logging of blocks are not part of the issue: blocks are visible in the container log only as
403 in requests. `[manual]` The first list of forbidden words was compiled by the author of the code: the owner should review it
and extend it for their audience.

## 9. Sharing the local stack (`mise run share`, #711)

To open the game from a phone or let friends play without a deploy, run the stack as usual and put it online through a
Cloudflare **quick tunnel** (`cloudflared`, no Cloudflare account, pinned in `mise.toml`):

```
mise run stack        # the owner's stack on http://localhost:8080 (once, as always)
mise run share        # prints https://<random-words>.trycloudflare.com and keeps the tunnel up
```

`mise run share 18080` shares the agents' stack (`stack:agent`) instead. The task does not start, restart or change any stack:
if nothing answers on the port it says which command to run. The link is copied to the clipboard (macOS), it appears only after
the first connection to the Cloudflare edge is registered, and the task checks the link from this machine (the page loads, and
the match WebSocket is accepted) before printing the result. **Ctrl+C closes the tunnel.**

**Security.** Anyone who has the link reaches your local stack: the game, its API and its database, with the same rules as a real
server and nobody in front of it. The address is random and changes on every run, nothing stays online after Ctrl+C, but
send the link only to people you trust and stop the tunnel when you are done. Quick tunnels have no uptime guarantee and are
subject to Cloudflare's terms.

**Why the stack needs no change.** The Cloudflare edge terminates HTTPS and forwards plain HTTP to Caddy (`SITE_ADDRESS=:80`
accepts any host) with the public `Host`, and the browser sends the matching `Origin`, so the rule "Origin equals the page's own
Host" of the match WebSocket (AGENTS.md 5.3, `gow_server.ws.origin_allowed`) holds and `GOW_WS_ALLOWED_ORIGINS` stays empty.
The client uses relative `/api` and `/ws` URLs and builds invite links from `location.origin`, so invites carry the tunnel
address; the CSP is `'self'`-only and covers `wss:` of the same host; the server sets no cookies (the guest token is kept by
the client). If the task prints "WARNING: the match WebSocket was refused by the Origin check", something in front of Caddy
rewrote `Host`: do not switch the check off, fix the proxy.

**Limits.** Per-IP limits (section 8) see the address of `cloudflared`, not of each friend, as with any proxy behind Caddy: all
visitors count as one client, so 10 new guests per hour in total and 10 sockets waiting for `hello`. For a bigger group raise the
limits for the run: `GOW_GUEST_RATE_LIMIT=100 mise run stack`. The tunnel needs outbound TCP/UDP to port 7844 on
`*.argotunnel.com`; a VPN, a firewall or a guest Wi-Fi may block it (the task then stops after 60 s and says so).
