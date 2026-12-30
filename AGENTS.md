# AGENTS.md: instructions for agents and developers

AI agents (Claude Code, Codex and others) and people read this file before any work in the repository.
For Claude Code, the repository root has a `CLAUDE.md` with a single line: `@AGENTS.md`.

**The rules here are mandatory.** If a task requires breaking one of them, stop and describe the conflict
in an issue or a PR instead of working around the rule silently.

---

## 0. Before you start

1. Read the whole issue: tasks, **acceptance criteria**, "out of scope", dependencies. One issue, one PR.
2. Read the relevant section of `docs/design/mechanics.md`. It is the only source of truth about the game rules; DEC-issue decisions are recorded there with the status [accepted].
3. **Do not invent rules.** If a rule is not described or is ambiguous:
   - use the default from the matching DEC-issue;
   - if there is no such DEC, do not guess: open an issue with the question, leave `# TODO(#<number>)`, and list the question in the PR description.
4. **Expected values in tests come from `mechanics.md` and the DEC tables, not from the output of your code.** A test rewritten to match the code's result checks nothing.
5. A new dependency (Python or npm) only with a justification in the PR description.
6. Code, identifiers, comments, commits, documentation, issues and PRs: English.
7. The Pygame prototype lives in the tag `v0-pygame-prototype` (and in the repository `DastinovDS/Game-of-War`); it is not in the working tree.
8. Orchestrator sessions (they plan the work and launch executor agents) also read `docs/process/orchestration.md`.

---

## 1. The project in brief

A competitive 1v1 strategy game in the browser, a match takes 10 to 15 minutes. The map is a graph of cities and roads.
A unit is a "battery": charged or discharged. Each charge is one "shot": it cancels an enemy charge
or kills one enemy unit. The capital produces charges, roads carry them, a unit without a charge is defenseless.

Architecture:

- **The server is authoritative.** All logic runs on the server; the client only draws and sends intents.
- **Fog of war on the server.** Each player receives only what they can see.
- **The simulation is a pure deterministic library** in Python, used by the server, bots, replays and tests.

---

## 2. Repository structure and boundaries

```
packages/sim/        gow_sim       game rules: pure deterministic simulation
packages/protocol/   gow_protocol  Pydantic models of client <-> server messages, fixtures, test vectors
apps/server/         gow_server    FastAPI: HTTP (lobby, rating) + WebSocket (matches)
apps/bots/           gow_bots      bots (gow_bots.bots) and the tournament harness
apps/client/                       TypeScript + Vite + Svelte 5 + PixiJS 8
e2e/                               Playwright E2E against the real stack (its own package, compose.e2e.yaml)
tools/maps/          gow_maps      validator, mirroring script, generator, previews and backgrounds of maps (offline)
maps/                              map pool of the server (JSON, previews, backgrounds); `maps/fixtures/`: MVP maps, test fixtures outside the pool; `maps/menu/`: the maps behind the screens before a match (`marches`, the entry `valley`), outside the pool; `maps/gen/`: generated maps, outside the pool, played only by an explicit choice (section 5.4); `maps/tutorial/`: the maps of the tutorial chapters, outside the pool, played only by their chapter
tutorial/chapters/                 the tutorial chapter files (`gow_protocol.tutorial`, `docs/design/tutorial.md`, #806): the server plays them, the client bundles them
rulesets/                          rulesets: mvp-7 (main), mvp-5, mvp-6, test-short (E2E); archive/: every played one by hash
docs/design/                       mechanics.md, map format, ui-style.md, motion.md (motion rules), archive
docs/adr/  docs/balance/  docs/qa/ decisions, balance reports, checklists
deploy/                            Dockerfiles, Caddyfile, deployment scripts (compose.yaml is in the root)
scripts/                           helpers of the mise tasks and CI (shards, golden freeze, schema and API export, shots, tournaments)
tests/                             pytest of `scripts/` and of the tooling
```

**Boundaries** (checked by `lint-imports` and the ruff rule TID251):

| Package | May import from the project | Third-party dependencies | Must not |
|---|---|---|---|
| `gow_sim` | none | standard library only | `time`, `random`, `secrets`, `uuid`, `asyncio`, `socket`, `threading`, `subprocess`, `multiprocessing`, `concurrent`, `os.environ`, `os.urandom`, `datetime.now`; file I/O outside `maps.py`, `ruleset.py`, `replay.py`; any project package |
| `gow_protocol` | `gow_sim` | `pydantic` | `gow_server`, `gow_bots`, `gow_maps` |
| `gow_bots.bots` | `gow_sim.view`, `gow_sim.commands`, `gow_sim.maps`, `gow_sim.ruleset` | none | import `gow_sim.state`, `gow_sim.systems`, `gow_sim.match` directly (otherwise a bot sees hidden information) |
| `gow_bots` (harness) | all of `gow_sim` | `matplotlib` (reports only) | `gow_server`, `gow_protocol`, `gow_maps` |
| `gow_server` | everything above; `gow_maps.matchmap` only inside `gow_server.mapworker.build`, which runs in a worker process (#884) | `fastapi`, `uvicorn`, `sqlalchemy`, `alembic`, `pydantic-settings` | `gow_maps`, `numpy`, `Pillow`, `networkx`, `matplotlib` in the server process |
| `gow_maps` | `gow_sim.maps`, `gow_sim.ruleset` (the `warehouse` check, DEC-26) | `networkx`, `matplotlib`, `numpy`, `Pillow` (not `gow_maps.generate` and `gow_maps.fairness`: standard library only, #771) | `gow_server`, `gow_protocol`, `gow_bots`, other `gow_sim` modules |
| client | `src/protocol.gen.ts`, `src/api.gen.ts` | `pixi.js` (only under `src/render/` and in `src/main.ts`), `svelte` | its own copies of the game rules |

Where each boundary is checked (`mise run check`):

- Imports between project packages, and the third-party packages of every Python package: `[tool.importlinter]` in `pyproject.toml`. The import-linter contracts can only forbid an external package, so each Python package has a list of the installed packages it must not import; a new workspace dependency goes into the lists of the packages that may not use it (the same PR). The bot rule is an allow-list: `gow_bots.bots` may import only `gow_sim.view`, `gow_sim.commands`, `gow_sim.maps`, `gow_sim.ruleset`; `gow_maps` only `gow_sim.maps` and `gow_sim.ruleset`. `gow_server` reaches the map tools through one ignored edge, `gow_server.mapworker -> gow_maps.matchmap` (an import inside the function a `ProcessPoolExecutor` runs).
- Determinism and I/O in `gow_sim` (section 4.1): ruff in `packages/sim/ruff.toml` (TID251: clock, randomness, process, environment, concurrency, network; TID253: modules of file I/O at module level, allowed only in `maps.py`, `ruleset.py`, `replay.py` and `canonical.py` for `json`). Not lintable, left to the runtime nets (golden replays, `test_determinism.py`): `hash()`, iteration over a `set`, a function-local import of an I/O module; the builtin `open()` is caught by PTH123 (its message suggests `Path.open()`, which is banned too).
- Bots and `GameState`: `apps/bots/src/gow_bots/bots/ruff.toml` bans `gow_sim.view.GameState`.
- PixiJS only in `src/render/` and `src/main.ts`: `no-restricted-imports` in `apps/client/eslint.config.js`.

---

## 3. Commands

**The single source of commands and tool versions is `mise.toml` in the root** ([mise](https://mise.jdx.dev)).
`[tools]` sets the versions of node, pnpm and uv; `mise run <task>` installs what is missing and puts the right versions on `PATH`.
Do not run `uv`, `pnpm`, `ruff` and the rest "bare" from the system when a task exists for it: the versions may differ.
List the tasks with `mise tasks`; a task's arguments with `mise run <task> --help`; extra tool arguments go after `--`
(`mise run test:py -- -k combat -vv`). Output is quiet by default (only what the tools print, errors are not hidden);
`mise run -o prefix <task>` brings back the task labels.

A new or changed project command is edited in `mise.toml` and in this table in the same PR. If a task from the table
does not work, that is a bug: fix it. CI installs the tools with `jdx/mise-action` and calls the same tasks (`check:py`, `check:shards`, `test:py`
(in shards by path), `test:perf`, `test:slow`, `golden:check HEAD^1`, `check:client`, `test:client`, `build`, `regen:protocol`, `regen:api`, `test:visual` (in shards), `test:webkit`, `check:e2e`, `e2e:up`),
so a task that passes locally is what CI runs; the tasks `check`, `test`, `test:perf`, `golden:check` repeat what the
Python jobs (the required check `py`) and the job `web` run. A tool version is edited only in `mise.toml`, never in `.github/workflows/ci.yml`; the one exception is the tag of the Playwright image the jobs `visual` and `webkit` run in (`mcr.microsoft.com/playwright:v<version>-noble`, so no `apt` on the runner, #962): it must equal the Playwright version of the lockfiles, and `check:client` fails when it does not.

### For agents

- **Run only `mise run ...`** (or `mise exec -- <command>` for a one-off command with the project's versions).
  Activating mise in the shell profile is not needed: `mise run` and `mise exec` work in a non-interactive shell
  (verified: `env -i HOME=$HOME PATH=/usr/bin:/bin:/opt/homebrew/bin sh -c 'mise run check:e2e'`). If `mise` is not on
  `PATH`, call it by its full path (Homebrew on Apple Silicon: `/opt/homebrew/bin/mise`).
- **A new worktree requires trusting `mise.toml`**, otherwise every command fails with "Config files ... are not trusted".
  Once per worktree: `mise trust` (in the worktree directory). Or an environment variable that trusts all configs
  under a directory: `MISE_TRUSTED_CONFIG_PATHS=/path/to/Pet_Game-wt` (covers all worktrees at once). Read `mise.toml`
  before trusting it if it was changed by someone other than you.
- **Docker stacks.** The owner's stack (`stack`, `stack:reset`, project `skill-based-front`, ports 8080/8443) is
  **forbidden to agents: do not run `stack` and `stack:reset`**, they recreate the stack and wipe the owner's database.
  For manual checks and smoke tests there are separate stacks: `stack:agent` (project `sbf-agent`,
  `http://localhost:18080`, stopped with `stack:agent:down`), `smoke` (the same project) and `e2e` (project `sbf-e2e`,
  port 18082, removes the stack itself). They do not overlap with the owner's stack by project name, ports or volumes.
  Parallel agents on one machine: set different `SBF_AGENT_PROJECT`, `SBF_AGENT_HTTP_PORT`, `SBF_AGENT_HTTPS_PORT`
  (and `SBF_E2E_*` for `e2e`). Direct `docker compose ...` without `-p` lands in the owner's stack: do not use it
  (`docker compose down` there too). Agents also must not run `deploy/deploy-test.sh`, `deploy/deploy.sh`,
  `deploy/backup.sh`, `deploy/restore.sh` (they work with the project `skill-based-front`).
- **No mention of AI tools or their makers** in commits, PRs, issues or branch names: no co-author or "generated with" lines.
- **Wait without loops:** start a long command once in the background; for CI one `gh pr checks <PR> --watch`. Never a loop over `pgrep -f` (it matches itself).
- **Stop only your own programs, by PID or task id:** no `pkill` or `killall` by a name pattern.
- **A shared scratchpad:** keep your temporary files in a folder of your own, and touch no other file there.
- **A large document** (`docs/design/`): find the section with `grep`, read one section per command; a cut-off output means you saw only the beginning.
- **Before pushing: check only what you touched** (#798); GitHub runs everything else in parallel jobs.
  One command does it: `mise run check:changed` (the diff against `origin/develop`; `--dry-run` prints the plan). By hand
  it is: `mise run check`, plus the tests of the touched packages (`mise run test:py -- packages/sim`, `-- apps/bots`
  and so on, `mise run test:client` for the client), plus `golden:check` when the simulation or a ruleset changed,
  `regen` when the protocol, the server API or the simulation changed (commit what it regenerates), `build` when the
  client changed, and `shots` when the look changed (section 7.5). **Locally do not run** `test:perf`, `test:slow` or
  the full `ci`: timing on a machine shared by agents is noise, and CI runs them on its own runners (`test:bench`
  only when a task is about performance). When a CI job fails, fix it from its log (`gh run view --log-failed`) and
  rerun the touched part locally; `mise run ci` stays for a person who wants the whole set.

### Tasks

| Task | What it does | Since |
|---|---|---|
| `setup` | dependencies: `setup:py` (`uv sync --locked`), `setup:client`, `setup:e2e` (`pnpm install --frozen-lockfile`) | INF-01 |
| `hooks` | once per clone: `pre-commit install` (ruff before every commit) | INF-02 |
| `check` | all static checks: `check:py`, `check:client`, `check:e2e` | INF-02 |
| `check:py` | ruff (check and format), pyright (strict), lint-imports (package boundaries), `gow-maps validate` of the maps (including the starting warehouse against `rulesets/mvp-7.toml`, DEC-26, item 5; DEC-43, item C) | INF-02 |
| `check:client` | eslint and prettier, svelte-check and tsc of the client; the Playwright image tag of `ci.yml` against the lockfiles (`scripts/check_playwright_version.py`) | INF-03 |
| `check:e2e` | prettier and tsc of the `e2e/` package | QA-02 |
| `check:i18n` | UI strings only in dictionaries, the same keys in every locale dictionary (part of `test:client`) | CLI-11 |
| `test` | quick run: `test:py` and `test:client` | INF-02 |
| `test:py` | `pytest -n auto -m "not perf and not slow"` (pytest-xdist; in CI `HYPOTHESIS_PROFILE=ci`, one job per shard of `scripts/pytest_shards.py`, `mise run test:py -- <paths>`); test paths after `--` run one package | INF-02 |
| `check:shards` | the CI shards of `test:py` (`scripts/pytest_shards.py`) together collect exactly the tests of one `test:py` run, each in one shard, and their names match the matrix of the job `py-test` (job `py-check`) | #798 |
| `check:changed` | **for agents, before a push:** `check`, then by the diff against a base (argument, `origin/develop` by default; `--dry-run` prints the plan) the tests of the touched packages, `golden:check`, `regen`, `test:client`, `build` (`scripts/check_changed.py`); no `test:perf`, `test:slow` | #798 |
| `test:client` | Vitest of the client | INF-03 |
| `test:webkit` | the tests that need Safari's engine (`apps/client/visual/*.webkit.spec.ts`: keys taken after a click, which Chromium cannot see because it focuses the clicked button) on the dev scenes in Playwright's WebKit, dev server on port 5198; the CI job `webkit` runs it (in the Playwright image, not a required check). The browser once: `mise exec -- pnpm -C apps/client exec playwright install webkit` | #1194 |
| `test:visual` | snapshots of the dev scenes against the references, like the job `visual` (not required; Playwright Chromium installs itself, the dev server starts on port 5199). References are updated per `apps/client/visual/README.md` | CLI-04 |
| `shots` | **for agents:** a PNG of every dev scene and of the replay viewer in `.shots/<label>/` (label as an argument, `current` by default; the directory is outside git), without comparing to a reference; look at them yourself with Read. Playwright arguments go after `--`, like for `test:py`: `mise run shots before -- --grep fight` takes only the matching scenes (`scripts/client_shots.sh`). The dev server runs on a free port, Playwright stops it itself. Needs a POSIX shell | #332, #977 |
| `shots:publish` | **for agents:** PNGs from `.shots/` to the branch `shots/<PR>` in origin (it holds only images, is not merged, and stays until the first release: the pictures of the PR are read from it) and prints markdown links for the PR description (argument: the number of the PR, run from a checkout of its branch; an issue number or another PR's is refused). Needs bash and an authenticated `gh` | #332 |
| `perf` | what a match screen costs under software WebGL (SwiftShader, as on the CI runners) on a few dev scenes: the main thread blocked while it comes up (long tasks) and the frame time; and what the menu picture costs the main thread while it runs (task and script ms a second, #866) (label as an argument, `current` by default, Playwright arguments after `--` as for `shots`; the numbers are printed and written to `.shots/<label>/perf.json` and `perf-menu.json`). A measurement to compare two commits on one machine, never a check: run both a few times and compare | #854, #866 |
| `test:all` | the whole pytest in one go, without `-n` (slow) | INF-02 |
| `test:slow` | long tests of full bot matches (mark `slow`, not required job `py-slow`) | BOT-04 |
| `test:perf` | benchmarks and tick lag (mark `perf`), strictly sequential: xdist disables the measurements; the job `py-perf`, alone on its runner | SIM-15 |
| `test:bench` | simulation benchmarks and the budgets of section 12 on synthetic grids and on the pool maps under `mvp-7` (`docs/perf.md`) | SIM-15, #482 |
| `golden:check` | golden replays are re-simulated (`python -m gow_sim.replay check`) and unchanged relative to the base (`scripts/check_golden_frozen.py`; argument: a git ref, `origin/develop` by default; CI: `HEAD^1`) | SIM-16 |
| `golden:generate` | create the golden replays `v{SIM_VERSION}` (after raising `SIM_VERSION`; does not overwrite an existing directory) | SIM-16 |
| `bench:record` | record the smart-bot command logs the pool benchmarks replay (`apps/bots/tests/bench_pool/<map>.jsonl.gz`, `scripts/bench_pool_record.py`): after a rule, `mvp-7` or pool map change, when `test_bench_pool_logs.py` fails; then measure the `CEILING_MS` of `test_benchmarks_pool.py` again (`docs/perf.md`); a bot change needs neither | #1029 |
| `ci` | for a person who wants the whole set (agents use `check:changed`): what the Python jobs and `web` run, locally: `check`, `test`, `golden:check`, `build` in parallel, then `test:perf` last and alone (timing benchmarks do not compete with the other load) | #301, #653 |
| `dev` | dev servers together: the game server (`dev:server`, port 8000) and the client (`dev:client`, `http://localhost:5173`, Vite proxies `/api` and `/ws`) | SRV-01 |
| `build` | production build of the client | INF-03 |
| `preview` | `build` and a local preview of the production build under the target CSP (`apps/client/csp.ts`) | INF-03 |
| `regen`, `regen:protocol`, `regen:api` | regenerate the protocol schema and TS types (`protocol.gen.ts`) and the server OpenAPI with `api.gen.ts` | PRO-02, CLI-09 |
| `db:migrate` | apply Alembic migrations (the server also does this on start) | DB-01 |
| `db:revision` | a new migration from the `gow_server.models` models (argument: message) | DB-01 |
| `maps`, `maps:validate` | `gow-maps validate --ruleset rulesets/mvp-7.toml maps/*.json maps/fixtures/*.json maps/menu/*.json maps/gen/*.json`: the map validator (the pool, the fixtures, the menu map and the generated maps), and the starting warehouse is not above the fixed warehouse of the ruleset (DEC-26, item 5; DEC-43, item C); the check `geography` for a map with `src/<name>.geo.json` (DEC-36), the check `fairness` for a map with `meta.symmetry = "none"` (#771); then the tutorial maps `maps/tutorial/*.json` with the structural checks only (`--checks tutorial`, #806) | MAP-02, #379, #474, #537, #771, #806 |
| `maps:generate` | the map of a seed in `maps/gen/` (argument: seed): `gow-maps generate --bake` writes the map, its geography, the background and the preview, prints the fairness scores and validates; outside the pool (`docs/design/map-format.md`, "Format changes under #771"). `gow-maps score <files>` prints the scores of any map | #771 |
| `maps:mirror` | build `maps/<name>.json` from the half `maps/src/<name>.half.json` (argument: name) | MAP-03 |
| `maps:preview` | draw the preview `maps/<name>.preview.png` over the map's baked background, so after `maps:bake` (the pool, the menu map `maps/menu/`, the generated maps `maps/gen/` and the tutorial maps `maps/tutorial/`) | MAP-04, #474, #771, #839, #806 |
| `maps:bake` | bake the background `maps/<name>.bg.webp` and its thumbnail `<name>.thumb.webp` for the map cards (#839) (the pool, the fixtures `maps/fixtures/`, the menu map `maps/menu/`, the generated maps `maps/gen/` and the tutorial maps `maps/tutorial/`): numpy and Pillow, the Intaglio look (#842), WebP up to 0.5 MB; a map with an authored geography `maps/src/<name>.geo.json` also gets water and `maps/geo/<name>.json` (DEC-36) (after any map edit) | MAP-05, #344, #474, #537, #842, #806 |
| `tournament` | bot tournament (by default the pool maps `maps/*.json` and all bots, 100 seeds, 8 processes, `mvp-7`; anything else after `--`, for example `-- --seeds 20`) | BOT-04 |
| `tournament:gh` | **for agents:** the tournament on GitHub runners (`.github/workflows/tournament.yml`, manual dispatch): the (map, seed) cells are sharded over parallel jobs, balanced by map size (`scripts/tournament_shards.py plan`, #786: up to `--shards` and at most maps x seeds jobs; bot pairs are not split), the shards are merged (`scripts/tournament_shards.py merge`) into a file byte-identical to a local run, `gow-bots report` runs on it; the task dispatches, waits with one `gh run watch`, downloads `tournament.jsonl` and `report.md` into `--dir` (`.tournament/`). Options `--ref --ruleset --bots --maps --seeds --shards --label --dir --replays` (`mise run tournament:gh --help`; `--replays true` also downloads the replay of every match, #965). **Agents run tournaments only through it**; a local `tournament` of at most 3 seeds only when GitHub is unavailable (section 8, `docs/balance/README.md`). Needs bash and an authenticated `gh` | #582, #786, #965 |
| `search` | parameter search of one bot by tournament (`gow-bots search`, a hill climb over its `PARAMS` ranges, standard library): the pool maps, 8 processes, `mvp-7`; `--bot`, `--against`, `--keys` and the rest after `--` (`docs/balance/README.md`). Few seeds: confirm the result with `tournament` | #166 |
| `report` | balance report (argument: file, `docs/balance/latest.jsonl` by default) | BOT-05 |
| `stats` | player statistics from replays as a table (`gow-bots stats`): stance (with `[stances]` also the share of time, switches, CP and charges by stance), charges of the capital against built factories, APM, supply actions, share of scheduled orders, CP spending; arguments after the task name: replay files and options (`docs/balance/README.md`) | #375 |
| `stack` | **owner only.** The production stack on `http://localhost:8080` (HTTPS 8443, `SITE_ADDRESS=:80`; ports 80/443 are taken by another project), argument: ruleset (`mvp-7` by default). Needs a POSIX shell | OPS-01 |
| `stack:reset` | **owner only.** `docker compose down`, removal of the volume `gow-data` (database and replays), `up` again; the owner wipes the volume after every update on purpose | OPS-01 |
| `stack:agent`, `stack:agent:down` | **the agents' stack:** project `sbf-agent`, `http://localhost:18080`, argument: ruleset (`mvp-7` by default); `down` removes its volumes. Needs a POSIX shell | OPS-01 |
| `share` | put a running local stack online through a Cloudflare quick tunnel (`cloudflared`, no account): prints one `https://*.trycloudflare.com` link (also copied with `pbcopy` on macOS), runs until Ctrl+C. Argument: port (`8080`, the owner's `stack`, by default; `share 18080` for `stack:agent`). It never starts a stack, it only checks that `/api/health` answers on the port. Anyone with the link reaches the stack (`docs/ops/deploy.md`, section 9). Needs bash | #711 |
| `logs` | the client diagnostics of one match (`POST /api/client-log`, `gow_server.clientlog`): the JSON lines of `client.jsonl` on the volume `gow-client-logs` of a running stack, which `stack:reset` keeps, oldest first (argument: match id; `--project`: the compose project, the owner's `skill-based-front` by default, agents pass `sbf-agent`). Without a stack: `mise exec -- uv run python -m gow_server.clientlog <match> --dir <dir>` | #810 |
| `load` | the load harness `gow_server.loadtest` against a server on this machine (`dev:server`): N matches over WebSockets, tick lag, step p99, CPU, memory; options after `--` (`docs/qa/load.md`) | QA-03 |
| `load:agent` | the same inside the `app` container of the agents' stack (`stack:agent`, lift `GOW_GUEST_RATE_LIMIT` to at least 2N when starting it); needs a POSIX shell | QA-03 |
| `smoke` | `deploy/smoke.sh` on the project `sbf-agent` (build, start, restart with the volume, check through Caddy, `check-caddy.sh`, `check-ws-reload.sh`; the stack is removed at the end); the CI job `docker` does the same. Needs bash | OPS-01 |
| `e2e` | E2E: its own stack (`e2e:up`, project `sbf-e2e`, `e2e/compose.e2e.yaml`, ruleset `test-short`, `http://localhost:18082`), Playwright Chromium (`e2e:browser`), two browsers play a match via an invite, the stack is removed (`e2e:down`) even if the test failed; if `e2e:up` itself failed, run `e2e:down` | QA-02 |

### Outside mise (run directly)

The deployment scripts work with the server or with the production compose project and take their own variables; agents
are forbidden those that touch the project `skill-based-front` (see above). Details: `docs/ops/deploy.md`.

| Command | What it does | Why outside mise |
|---|---|---|
| `deploy/deploy.sh [ref]` | deploy on the server: build, drain matches (`DEPLOY_DRAIN_TIMEOUT`), `predeploy` backup, start by healthcheck, rollback with backup restore on failure | runs on the VPS where there is no mise; works with the project `skill-based-front` |
| `deploy/backup.sh [label]`, `deploy/restore.sh <archive>` | online backup of the volume `gow-data` (`VACUUM INTO` + replays) and restore | same |
| `deploy/deploy-test.sh` | local check of a deploy, rollback of a broken release, backup and restore into a clean volume (`HTTP_PORT=8080 HTTPS_PORT=8443`) | hard-wired to the project `skill-based-front` (deploys on top of the owner's stack), run by the CI job `docker`; locally only the owner |
| `deploy/check-caddy.sh` | security headers (the CSP equals `apps/client/csp.ts`), cache, compression, routes of a running stack; `BASE_URL=https://...` for TLS (part of `smoke`) | suitable for production too (`BASE_URL`), on machines without mise |
| `deploy/check-ws-reload.sh` | the match WebSocket through Caddy survives `caddy reload` (part of `smoke`) | reloads Caddy through `docker compose exec` in the project from the environment |
| `deploy/alert-forward.sh` | forwards server alerts (`match_crashed`, `tick_lag`) from the container log to the webhook `ALERT_WEBHOOK_URL`; metrics: `GET /internal/metrics` inside the container (`docs/ops/deploy.md`, "Observability") | a daemon on the server |
| `docker compose exec app gow-admin show\|rename\|block\|unblock\|reset-password <player> [nick]` (locally without a stack: `uv run gow-admin ...`) | admin script: show, rename, block or unblock a player by id or nick, reset a password (entered in the terminal, #374) (`docs/ops/deploy.md`, section 8) | works in the production container; its own database and set of arguments |
| `docker compose up --build -d` | the production stack as is, on 80/443 | for the owner this is `stack`, for agents `stack:agent`: the bare command lands in the owner's project |

---

## 4. Simulation (`gow_sim`)

### 4.1 Determinism rules: the most important in the project

1. **A step is a pure function of the state.** `Match.step(commands) -> events` changes only its own state. Systems have no I/O, network, logs or `asyncio`. Reading and writing files is allowed only in `maps.py`, `ruleset.py`, `replay.py`.
2. **The tick is the only clock.** All durations are an integer number of ticks (10 ticks = 1 second).
3. **Integers only.** No `float` in state and rules. Percentages are integers (`value * pct // 100`), fractions are in hundredths (CP are stored in hundredths). `//` only for non-negative numbers; rounding down, and this is written next to the formula.
4. **No `set` and `hash()` in the logic.** The iteration order of a `set` depends on `PYTHONHASHSEED`. Storage is `dict[int, T]`, iteration is `for gid in sorted(state.groups)`.
5. **No randomness.** The `random` module is completely forbidden in `gow_sim`. If randomness is ever needed, it is a design change through an ADR.
6. **Player symmetry.** Tie-breaks between players are forbidden. Simultaneous events are resolved symmetrically: first all movements and arrivals are computed, then all fights (DEC-07, rule 8). A tie-break between nodes only through `node_key(player, node)`: for player 1 it is the id of the mirrored node, so rotating the map does not change decisions. A tie-break between groups only within one player. The mirror test catches violations.
7. **Rule numbers come only from `Ruleset`.** If you need a new number, add a field to `Ruleset` and to `rulesets/*.toml`.

### 4.2 Structure: a functional core, no ECS

```
gow_sim/
  ruleset.py      Ruleset (frozen dataclass) + TOML loading
  canonical.py    canonical JSON and blake2b: the basis of ruleset_hash() and state_hash()
  maps.py         MapDef + loader
  state.py        GameState, Group, Node, Packet, Intent, Fight; to_canonical(), state_hash()
  commands.py     command types, validate(), apply_commands()
  systems/        economy, movement, combat, capture, fortify, capacity, supply (packet and recharge helpers),
                  flow, recruit, build, orders, victory, vision
  view.py         project() -> PlayerView
  match.py        Match, order of systems, run_headless()
  replay.py       recording, verification, dump of divergences
  analysis.py     match metrics from the event log (tournaments and real matches)
```

Entities are `@dataclass(slots=True)`; commands, `Ruleset`, `MapDef`, `PlayerView` are `@dataclass(frozen=True, slots=True)`.
A group stores the counters `units` and `charged`, not a list of units.

A system is a function with a single signature: it changes the state in place and returns events.

```python
def combat(state: GameState, rules: Ruleset) -> list[Event]:
    events: list[Event] = []
    for node_id in sorted(state.contested_nodes()):   # always sorted
        ...
    return events
```

**The order of systems is fixed** and changes only together with `SIM_VERSION`:

```
apply_commands → economy → movement → combat → capacity → supply (including recharging)
→ recruit → build → orders → victory → vision (updating the "last seen" memory)
```

The order in code: `gow_sim.match.SYSTEMS`. Every ruleset plays economy v2 (DEC-41): `economy` counts the local stance progress of each player (DEC-44) for the CP and the own capital (with `stances.factories_follow`, DEC-47, for every factory) and produces the charges of the factories; the `supply` step is `systems.flow` (the automatic flow towards the front and the leaf shift, DEC-43, which `supply.leaf_shift = false` removes, DEC-50; it also settles captured factories). Economy v1, the drawn supply lines, the bunker, road and warehouse upgrades and "Defense" were removed with the rulesets `mvp-0` to `mvp-4` (#894, 2026-11-09). `Match.step()` first increments `state.tick`, so all systems of tick `t` see `state.tick == t` (the first tick is 1); the events of each system are appended to `state.events` immediately, and the following systems read them.

`combat` runs fights over time (DEC-24): a fight is a `Fight` in `GameState.fights` (iterated by id), a group has the field `fight`;
rounds every `combat.round_ticks`, the groups of a fight do not move. `combat` gets the bonuses of scheduled orders (gathered, DEC-41, item 10) from `systems.orders.active_bonuses(state)`
and removes the bonus from a group that entered a fight (it burns up with the fight);
`orders` gathers the bonuses of waiting planned orders and removes the intents and bonuses of finished orders (SIM-10).
The toll of road fortifications (DEC-43, item D, `systems.fortify`) is the first step of `combat`, before the edge meetings and the node contacts: it reads the moves of the tick the same way the edge meetings do.

The fog memory is stored in `GameState` (for each player), so `project()` stays a pure function and a replay stays reproducible.

### 4.3 Commands

- The client and the bot send an **intent** (`Move(group, dest, planned)`), never a state.
- `validate(state, rules, player, cmd) -> Ok | Reject(code)`: ownership, visibility, reachability, CP (costs come from `rules`).
- **The same rejection** `NOT_FOUND_OR_HIDDEN` for "does not exist" and "not visible".
- Commands are applied **at the start of the next tick** in the order `(player_id, seq)`; one player's commands do not affect the validity of another player's commands in the same tick.
- A rejected command does not change the state.
- Surrender and technical defeat are the command `Forfeit` in the log, not a special code path.
- Opaque ids from commands are turned into internal ones by a single function `gow_sim.view.resolve(state, player, cmd, match_key)`: both the server and `run_headless` use it. An unknown id gives `NOT_FOUND_OR_HIDDEN`.

### 4.4 Fog of war and projection

- `project(state, rules, player, match_key) -> PlayerView` is **the only** thing that leaves the simulation toward a player. Bots get the same `PlayerView` as humans. `rules` and the secret `match_key` are not part of `GameState`, so they are passed explicitly.
- A `PlayerView` **must not** contain:
  - entities in invisible nodes and edge halves; numbers beyond the level of the place per the terrain table
    (DEC-21: `EXACT` gives `units` and `charged`, `RANGE` only a range of `units`, `PRESENCE` only
    "an enemy is there" and the modes); the warehouse of an enemy city where no own group stands (DEC-21, item 3, DEC-35: vision sources are own groups only, own nodes are not sources; the halves of roads of the own capital are at least `PRESENCE` under `vision.capital_land`, DEC-51, and open nothing in the neighbours);
  - sequential global ids: only opaque per-player ids (keyed blake2b with the secret `match_key` of the match, not with public data);
  - the enemy's CP, stance, production and overall counters, its local stance progress (DEC-44: `SelfView.cp_ticks`, `capital_ticks` are own only);
  - fight and supply events in the fog;
  - the size and id of a group in intents; the target of an enemy's ordinary order; the bonus of the enemy's waiting plan outside a fight (in a fight the remaining reserve of the fight is visible to both: `FightView.virtual_left`, DEC-32);
  - enemy figures on edges (`EdgeView.enemy_groups`, DEC-33) outside the halves of visible nodes, of the own capital (DEC-51) and
    of edges with an own group on them (DEC-35: the group is a vision source in the node of its half of the edge,
    the other half has the level the terrain table gives it; DEC-10's "only `PRESENCE`, end nodes hidden" is superseded) and
    groups in a fight (they are shown by `fights`); of a figure only the opaque `id` (new on every
    exit from the fog), `pos`, `toward_b` (the nearest node of the edge, not the destination), the mode and the numbers by
    the level of the half are visible; the memory of halves (`HalfView.seen` in the fog) has no position and no direction;
  - a barracks (except a built barracks of an enemy city adjacent to your own node: DEC-31), the warehouse capacity, construction and the recruit queue of enemy cities (DEC-25, DEC-26);
  - factories (DEC-41): the enemy's factory builds, its factory rates and the request or gathered bonus of its planned
    orders; a built enemy factory only by the DEC-31 rule (a city joined by an edge to an own node);
  - road fortifications (DEC-43, item D): an enemy one (built or being built) outside the half of its node that is not in fog,
    the tick an enemy one starts to work, any memory of one; the toll of an enemy line is told to its owner (`toll_taken`) only
    when the owner sees that half in the tick of the toll, never with the id of the paying group.
  - the supply flow (DEC-43): the enemy's leaf shift, its field, its downhill roads and the plan of its next dispatch (never, in any state);
    The capacity of a node is public and exact: it is set by the kind of node (DEC-22), there is no estimate.
- A new field in `PlayerView` only together with a fog test for that field.
- Event fields are a declared contract (ARC-02, #457): `event_for_player` sends a field of an event only if `gow_protocol.convert.EVENT_FIELDS` lists it for the kind, and turns into opaque ids only the fields `EVENT_ID_FIELDS` lists; the rest of the event is dropped. A new event field only together with a fog test for that field, like a `PlayerView` field (a field of a public or fight kind goes to the opponent). The test `packages/protocol/tests/test_event_fields.py` compares the table with every `event(...)` call of `gow_sim`.

### 4.5 Replays and versions

- The replay log: a header `{sim_version, ruleset_hash, python_version, map_id, map_hash, match_key}` + `(tick, player, seq, cmd)` + control hashes every 50 ticks. The format is `.jsonl.gz` (gzip from the standard library).
- For viewing, after a match the server re-simulates the log in a `ProcessPoolExecutor` (not in the event loop and not in a thread) and writes a file of full frames: it does not depend on future simulation versions. Format: `docs/design/replay-frames.md`.
- `state_hash()` is blake2b of the canonical JSON (`sort_keys=True`, no float).
- Golden replays live in `tests/golden/v{SIM_VERSION}/`. **You changed a rule or the order of systems** → raise `SIM_VERSION`, create the directory of the new version, explain in the PR what changed. Directories of earlier versions are not changed; the directory of the current version is always kept, and older ones may be removed only by an owner-approved cleanup (the first: 2026-11-09, #894, kept only `v47` with the games of the kept rulesets).
- The ruleset that was played is saved to `rulesets/archive/<hash>.toml`.

---

## 5. Server (`gow_server`)

### 5.1 Process model

- **One process, `--workers 1`.** The state of matches lives in the memory of one process.
- One `asyncio` task per match. Scaling later: several processes, each with its own matches.
- `lifespan` instead of `@app.on_event`.

### 5.2 Tick loop

Time comes through the `Clock` abstraction: in tests the clock is controllable, and tests do not wait for real time.

```python
async def run(self) -> None:
    dt = 1.0 / self.tick_hz
    next_t = self.clock.now()
    while not self.match.finished:
        if self.paused:
            await self.resumed.wait()
            next_t = self.clock.now()
        now = self.clock.now()
        if now - next_t > 3 * dt:     # far behind (GC, VM): reset, do not catch up
            next_t = now
        while now >= next_t and not self.match.finished:
            self.step()                # synchronous: apply commands, step, projections, put into queues
            next_t += dt
        await self.clock.sleep(next_t - self.clock.now())
```

- **There is no `await` inside the step**: no network, no database.
- An exception in a match is logged with the match id and does not affect other matches. Keep strong references to tasks.

### 5.3 Connections

- Sockets that have not sent `hello` yet are capped per client address (IPv6: /64) and in total (`ConnectionGate`, `GOW_WS_UNAUTH_*`); over the cap: close 1013 at once.
- The first message is `hello` with a token, timeout 5 seconds. The token is **never** in the URL or in logs.
- The `Origin` is checked on the WebSocket upgrade.
- The reading and writing tasks live in a `TaskGroup`. Two queues per connection:
  - **snapshots**: a "latest only" cell: a slow client skips frames and does not slow the tick;
  - **everything else** (`ack`, `event`, `match_end`, `error`): a reliable FIFO queue.
- `send` with a timeout; a hung client is disconnected.
- Application-level `ping/pong` (the browser does not see protocol-level pings).
- Deduplication by `seq`, `ack` with the tick of application and the path or the rejection code, a token bucket for commands.
- Reconnection: the same token, the full `PlayerView` and `last_seq` in `welcome`.
- Disconnect (DEC-05, `MatchRunner`): the window `GOW_RECONNECT_WINDOW_S` (60 s), the match keeps going. When it expires, the server queues the disconnected player's `Forfeit` command like an ordinary command (it goes into the replay log, `match_end.reason = disconnect`). The window runs before the first connection too. Pauses only in private matches (`pause`/`resume`, one per player, up to `GOW_PAUSE_MAX_S`).
- A new connection of the same player closes the old one with code 4009; after 4009 the client does **not** reconnect (otherwise two tabs would push each other out forever).

### 5.4 Match lifecycle (SRV-09, `gow_server.lifecycle`)

- States: created → waiting for readiness → running → finished → saved → cleaned up (`MatchState`, the table `TRANSITIONS`); a match that has not started (the invite expired, was replaced, no-show `GOW_READY_TIMEOUT_S`) goes to `aborted` and is cleaned up at once.
- The `matches` row is created before the start (`status=running`), the runner is started with `match_id=str(matches.id)`. The result (`status`, `end_reason`, `ticks`, `match_players.result`) is written through `asyncio.to_thread` after the match ends; unfinished rows get `aborted` / `server_restart` when the process starts.
- Rating (#924): `GOW_RATING_ENABLED` is off by default (no rating at MVP): `MatchLifecycle.start` rates nothing, the queue pairs first come, first served, the leaderboard is empty. Pauses follow `private` (the kind of match), never the rating.
- A player has at most one active match (`MatchLifecycle.claim`, 409): from the moment of pairing (a guest joining, a bot match) until the match ends. The queue (MM-01) occupies the player the same way.
- Caps (#412): `GOW_MAX_MATCHES` running matches in all and the lower `GOW_MAX_BOT_MATCHES` against a bot; past them starting a match is `503` (`ServerFullError`, a metric and an alert). A bot match nobody connects to within `GOW_BOT_CONNECT_TIMEOUT_S` is dropped as never started: no replay, saved `aborted` with `end_reason = never_started`.
- The server's ruleset is archived in `GOW_RULESETS_DIR/<hash>.toml` on start; `test-short` is not started when `GOW_ENV=prod`.
- Maps (`gow_server.maps`, #771): `MapCatalog.pool()` is what the queue plays (`GOW_QUEUE_MAPS=pool`, the default; `generated` gives every queue match a map made for it, #924) and every random pick draws from; `MapCatalog.generated()` (`maps/gen/`) is played only by an explicit choice (`map_id` or `random_generated`) in an unrated match (an invite by link, a public lobby match, #889, or a bot match), and `MatchLifecycle.start` never rates a map with `meta.symmetry = "none"`. An invite (by link or public) or a bot match without a map choice gets a map made for it (#884, #889, `gow_server.mapgen`): generated, baked and validated in a worker process, stored in `<GOW_REPLAYS_DIR>/maps/` and removed with the replay of its match; the match starts only when the map is there (`InviteOut.map_ready`), and a pool map takes its place when it cannot be made in time.
- Tutorial chapters (#806, `docs/design/tutorial.md`, section 7): `POST /api/tutorial-matches {chapter}` (`gow_server.tutorialmatch`) plays a chapter file against its scripted opponent (`gow_bots.bots.scripted`, called every tick) on `mvp-7` with only `cp.start` replaced (a chapter may also start the player's CP progress, `cp_ticks_start`, #1054); the server walks the beats (`gow_server.tutorial.TutorialDirector`): no tick passes before the page says the map is on screen (`shown`, 60 s from the first connection at most); a command the beat does not allow is answered at once with `INVALID_ARGUMENT` and never reaches the simulation, a card pauses the runner (no limit, not the private pause), the goal, or chapter IV's clock running out (won by VP, #1054), queues the opponent's `Forfeit`. The row is `matches.kind = tutorial` (no profile, record or count), unrated, no replay. The progress belongs to the account (`players.tutorial`, `GET`/`PUT /api/me/tutorial`, `gow_server.tutorialprogress`, #1049): the server records a chapter itself when its match ends with the goal reached, the client writes only the interface flags.

### 5.5 Security

- Only the SHA-256 of the token is stored in the database.
- Incoming messages are validated with `TypeAdapter(ClientMsg).validate_json(raw)`, models with `extra="forbid"` and `hide_input_in_errors=True` (otherwise the token ends up in the error text and in the logs).
- Rate limits: creating guests, matches, joining the queue, small writes to the own account (the colour and the tutorial flags, #1215), commands in a match.
- HTTP requests hold at most `GOW_HTTP_DB_SESSIONS` of the 15 database connections (`db.http_slot`, part of `DbSession`; past the wait 503 with `Retry-After`), the rest stays for the bookkeeping of matches, which uses `app.state.sessions` (#1215).
- The ruleset `test-short` is available only in the dev and e2e environments.

---

## 6. Protocol (`gow_protocol`)

- **Pydantic models are the only source of truth.** Messages are a tagged union on the field `type`.
- `apps/client/src/protocol.gen.ts` and `api.gen.ts` are generated and **are not edited by hand**. CI fails on drift.
  The protocol chain: models → `gow_protocol.schema` → `packages/protocol/protocol.schema.json` →
  json-schema-to-typescript → `protocol.gen.ts` (the command is in section 3). The same place holds the map file type `MapFile`
  (`gow_protocol.mapfile`) the client uses to read `GET /api/maps/{id}`.
- Any protocol change → raise `PROTOCOL_VERSION`. A client with an old version gets close code 4001.
  `PROTOCOL_VERSION` and `CLOSE_PROTOCOL_VERSION` reach the client the same way: the schema carries them in `x-constants`,
  `apps/client/scripts/protocol-consts.js` appends `export const` to the end of `protocol.gen.ts`.
- The codec is in one module (`codec`): JSON now, msgpack later by replacing one file.
- Protocol models and database models are different classes.

---

## 7. Client (`apps/client`)

### 7.1 There is no game logic in the client

- The client draws snapshots and sends intents. It does not decide who wins a fight, whether a packet arrived, or whether the capacity is enough. The path and the arrival tick of an order come in the `ack`, the reachable nodes and the travel time to them in the `reach` response to `reach_query` (DEC-20), with the size that fits each node behind the stack limit (#762): the client does not compute them.
- No exceptions: the client computes neither the outcome of a fight nor an "estimate" of a fight. The fight estimate in the HUD was removed by the owner (#252); the test vectors `packages/protocol/vectors/combat.json` remain only for the simulation (SIM-09).

### 7.2 PixiJS and Svelte

- PixiJS draws only the map in a single `<canvas>`; **the entire interface is HTML/CSS in Svelte** on top. Do not draw buttons and windows in PixiJS.
- PixiJS objects live **outside Svelte reactivity**. The snapshot buffer and interpolation are plain TypeScript.
- The HUD is a class in `.svelte.ts` with a field `current = $state.raw(...)` that is replaced once per snapshot (10 Hz), not every frame. Exporting a reassignable `$state` directly from a module is not possible: Svelte does not compile it.
- Container layers (`apps/client/src/render/layers.ts`): background → territory → roads → forts → nodes → fog → groups → intents → badges → effects → tolls (the groups and the intents are drawn over the fog veil: an own group on a road into the fog must not be dimmed, #419; the orders lie in `groups` under the pieces, the line-ups of the fights in `effects`, #1077).
- Destroy everything you create: `obj.destroy({ children: true })`, created textures, `app.destroy()` on unmount. An asynchronous `app.init()` can finish after unmount: check a flag.
- Map objects with a gradient, a shadow or a rim (cities, group helmets, badges, the helmets of a fight) are baked sprites from `SpriteCache` (`apps/client/src/render/bake.ts`, what is baked: `bakedShapes.ts`): one texture per look (a bounded key), never a filter on every object; the cache lives as long as the `Application` (`createSceneSprites`), a view only lets go of its sprites. A blur is allowed only on one cached layer (`cacheAsTexture`), redrawn when its input changes (the fog veil, the territory glow).
- CSP: the target policy lives in `apps/client/csp.ts` (Caddy generates the header from it when the image is built, `deploy/caddy.Dockerfile`). `import 'pixi.js/unsafe-eval'` instead of allowing `unsafe-eval`; textures are loaded without workers (`Assets.setPreferences({ preferWorkers: false })`, `worker-src 'none'`); `style-src 'self'` without `unsafe-inline`, so Svelte markup has no static `style="..."` attributes (styles from JS through the CSSOM and `style:` directives are allowed).

### 7.3 Network and smoothness

- Rendering runs 2 to 3 snapshots behind the latest one and interpolates positions on edges. No extrapolation and no prediction.
- A sent order is shown at once as a "ghost" and is confirmed or rolled back by the `ack`.

### 7.4 Interface

- All strings go through `t("key")` from the first screen (INF-03). The game ships English only (`en`), and the i18n mechanism stays: a new locale is a new dictionary with the same set of keys (checked by `check:i18n`).
- **State is not conveyed by color alone**: a charge is a filled or empty dot, the owner is color plus outline or pattern.
- No `{@html}` and no `innerHTML` with user data (nicks).

### 7.5 Visual loop and the process for visual decisions

Style guide: `docs/design/ui-style.md` (section 23 "Visual decision process"). Motion rules: `docs/design/motion.md`, read before any animation. In short:

- **Before drawing or judging anything a player sees, read `docs/design/style-card.md`** (two pages and a picture: the hand of the game today); whoever changes the look renews it in the same PR.
- **An agent that changes the look** (map, figures, colors, HUD) looks at the result themselves: `mise run shots before` before the edit, `mise run shots after` after it, then reads the PNGs from `.shots/before/` and `.shots/after/` (Read) and edits until it looks right. The PR description names the scenes viewed and what was seen; the before and after PNGs are attached (how: `apps/client/visual/README.md`). "The frame opens" alone does not count as a check. If the change moves, the shots are a strip (0, 10, 25, 50, 75, 100 % and at rest, at density 1 and 2, once with less motion: `motion.md`, section 7), and the PR says whether it was also seen moving.
- **The `visual` references** (`mise run test:visual`) are updated by the author of an intended change of look per `apps/client/visual/README.md`; a snapshot that changed unintentionally is a regression.
- **A major visual decision** (a new map or unit style, a change of icon shape, a new arena look, a rework of a screen) does not start with code: first a simple schematic (section 23, step 0), then a self-contained interactive HTML mockup with switchable variants in `docs/design/mockups/` (example: `fight-arena.html`, #327) and an issue with a table of variants (whether DEC, protocol, simulation, client are needed, an estimate) and a recommendation; the decision field is "awaiting the owner's decision"; code after the owner chooses. Small edits (color, unifying a shape, spacing) go straight into code. Details: `docs/design/ui-style.md`, section 23.

---

## 8. Bots (`gow_bots`)

- A bot implements `Controller.decide(view: PlayerView, tick) -> list[Command]`, sees only the `PlayerView` and is called every 5 ticks.
- One driver calls every controller: `gow_sim.match.Seat` (cadence, `Glancer`, `seq`, resolve), used by `run_headless`, `play`, the tournament and the server's bot matches; `Seat.build` and `play` make a bot from `Match.rules`, and a `Bot` applies `apply_map_tempo` to whatever rules it is given, so no bot sees the unscaled periods of `[map_tempo]` (#994).
- Travel times and the path of a `Move` come only from `gow_bots.bots.travel` (the bots may not import `gow_sim.systems`); `apps/bots/tests/test_travel.py` holds it equal to `gow_sim.systems.movement` (#994).
- Bot parameters are chosen deterministically from the match seed: without this, deterministic matches repeat and the tournament measures nothing.
- The choice "ordinary or scheduled order" is a common utility function of the ruleset prices.
- The smart bots (`gow_bots.bots.smart`) play at a human tempo: a difficulty level `easy`, `normal` or `hard` (`smart_rusher@easy`; the name alone is `hard`) limits how often they think, how late they notice a shown enemy and their commands per minute (`gow_bots.bots.tempo`, `docs/balance/README.md`). A tempo is integer and deterministic like the rest of the bot.
- A tournament plays each match in a worker process (reused from match to match, no module state survives a match, #787), both sides for each pair; the JSONL result is reproducible.
- Under `[stances]` (DEC-44) the smart bots change the stance by a policy (`gow_bots.bots.stance`, #881: the stance of the match phase by personality, a step toward Economy while CP burn or units wait for charges, toward War while the warehouses are full, at most one change per `stance_dwell` ticks; the numbers are `PARAMS`, tuned by #689); the plain bots stay in the start stance, Balance (`Bot.allowed`).
- Under `combat.retreat = "none"` (DEC-40) the smart bots count, before an attack, the reinforcements the defender can bring while the fight lasts and the enemy figures met on the road in (`CampaignBot.support`, `meets`, #881); under `"round"` the estimate is unchanged.
- Under `combat.retreat = "none"` (DEC-40: `mvp-6`, `mvp-7`, `test-short`) the bots send no withdrawal from a fight (`Bot.fight_commands`); they still reinforce.
- Every bot takes an open enemy capital at once (owner rule 2026-11-12, #1019, `gow_bots.bots.capital`): right after its fights, a free group that reaches the enemy capital and pays for the capture by the numbers the view shows there (empty or weakly held) is ordered there, past `radius`, scores, kept CP and the APM bucket. A planned order is never sent from a node where another own group gathers a plan (`Bot.plan_clash`, #899: the simulation serves the plans of one node by internal group id, which the bot cannot see).
- Agents' tournaments run only on `mvp-7`, the played ruleset of `stack` and `compose.yaml` (owner decision 2026-11-09, #885: `mvp-6` with map tempo, DEC-46, and every factory following the stance of its owner, DEC-47, #888). `mvp-6` (played on 2026-11-09 only, #626, #759) is `mvp-5` with a capture that costs a charge (DEC-38), built factories twice as fast (DEC-41, item 2) and no retreat from a fight (DEC-40); `mvp-5` (played from 2026-11-07, #805) is economy v2 with the automatic supply flow (DEC-43), the stances of DEC-44 and the terrain burn of DEC-45. `mvp-5` and `mvp-6` stay as historical and test rulesets (unit tests, golden replays), we do not run tournaments on them; `mvp-0` to `mvp-4` were removed with their code (owner decision 2026-11-09, #894), their files stay only in `rulesets/archive/`. After a rules change no tournament gates the merge: the required CI is the gate (golden replays, determinism and property tests, `py-slow` catch crashes). **A tournament runs only when the owner asks, or when a bot task needs a measurement** (owner decision 2026-11-09): not after a rules change, the owner plays a new ruleset by hand first. The sizes then: a smoke is `--seeds 3` (crashes and gross imbalance), numbers of a ruleset are the field run of 16 bots x 20 seeds. Tournaments run on GitHub runners (`tournament:gh`), not on the owner's laptop; a local `mise run tournament -- --seeds 3` (at most 3 seeds) only when GitHub is unavailable (owner decision 2026-11-03).

---

## 9. Data

- SQLite in WAL mode (`journal_mode=WAL`, `synchronous=NORMAL`, `foreign_keys=ON`, `busy_timeout=5000`), SQLAlchemy 2 with `Mapped[]` and `select()`, Alembic migrations (`render_as_batch=True`).
- **Synchronous SQLAlchemy only in `def` endpoints** (FastAPI runs them in a threadpool) or through `asyncio.to_thread`. A database call inside `async def` blocks the event loop of all matches.
- Replays are files in `data/replays/`; the database holds only metadata and the path.
- A database schema change only through a migration.

---

## 10. Testing

| Level | What | Where |
|---|---|---|
| Rule table tests | every row of the DEC tables and the examples of mechanics.md | `packages/sim/tests/test_<system>.py` |
| Scenario tests | tiny maps, the exact state at tick N | `packages/sim/tests/scenarios/` |
| Mirror symmetry | mirrored start + mirrored commands → mirrored state | `packages/sim/tests/test_symmetry.py` |
| Property tests | Hypothesis: charges are conserved, none negative, no fog leaks | `packages/sim/tests/test_properties.py` |
| Determinism | one match in fresh processes with different `PYTHONHASHSEED` | `packages/sim/tests/test_determinism.py` |
| Golden replays | checkpoint hashes of the current version | `packages/sim/tests/golden/v*/` |
| Server | integration through a real WebSocket client, controllable clock | `apps/server/tests/` |
| Client | Vitest: interpolation, network, HUD | `apps/client/src/**/*.test.ts` |
| E2E | Playwright: two browsers, a match via an invite on `test-short` | `e2e/` |
| Balance | bot tournament, a report with confidence intervals | `docs/balance/` |

**What is mandatory when you change:**

| You change | Mandatory |
|---|---|
| a rule in `gow_sim` | a test from mechanics.md; `SIM_VERSION`++; new golden replays; a fix to mechanics.md |
| a number in the ruleset | no tournament by itself (section 8) |
| a field in `PlayerView` | a fog test for that field |
| a field of an event | an entry in `EVENT_FIELDS` (and `EVENT_ID_FIELDS` for an id), a fog test for that field, `mise run regen:protocol` (`vectors/event_fields.json`) |
| the protocol | `PROTOCOL_VERSION`++; regenerate the TS types |
| the database schema | an Alembic migration |
| a project command | `mise.toml` and section 3 |

---

## 11. Process

- **Branches:** `feature/<issue number>-<slug>` from `develop`, for example `feature/91-combat-bounce`; fixes: `fix/<number>-<slug>`.
- **Commits:** `<type>(<scope>): <message> (#<number>)`, for example `feat(sim): add bounce rule (#91)`.
  - The number goes at the end, not at the start: when editing a message in an editor and during a rebase, git removes lines that start with `#`.
  - `type`: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `perf`.
  - `scope`: `sim`, `protocol`, `server`, `bots`, `client`, `maps`, `infra`, `docs`.
- **A PR** into `develop`, the description has `Closes #<number>` and the acceptance criteria ticked. `develop` is the default branch on GitHub (otherwise `Closes` does not close the issue). `main` is for releases only.
- **CI:** the required checks are `py`, `web` and `docker` (`.github/workflows/ci.yml`, details in the README); `py` is green only when its parallel jobs `py-check`, `py-test (<shard>)`, `py-perf` and `py-golden` are (#798). The not required `py-slow` runs the tests marked `slow` (long statistical bot matches); mark a new test longer than about 5 s per full match with `@pytest.mark.slow`, and timing measurements with `@pytest.mark.perf`. Merge only when all required checks are green (`gh pr checks <PR> --watch`; analyze a red `py-slow`, but it does not block). `webkit` (the client's tests in Safari's engine), `visual` and `e2e` are not required either: look at a red one before the merge. GitHub does not enforce this: branch protection is unavailable on the current plan, and the rule rests on the process.
- **Templates:** `.github/pull_request_template.md` (the Definition of Done checklist below) and `.github/ISSUE_TEMPLATE/` (feature, bug, decision). If you change the Definition of Done, change the PR template too.
- **`Closes #N` closes the issue automatically** when the PR is merged into `develop` (the default branch). A PR that must **not** close its issue (a docs-only or mockup PR of a decision issue, one step of a multi-step issue) writes `Refs #N` instead. After the merge check that the issue is closed (`gh issue view <N>`); if it is still open, close it: `gh issue close <N> --comment "Done in #<PR>"`.

### Definition of Done

- [ ] All acceptance criteria of the issue are met and ticked in the PR.
- [ ] CI is green: ruff, pyright strict, lint-imports, pytest, lint and check of the client, Vitest, protocol drift.
- [ ] New rules are covered by tests with expected values from mechanics.md.
- [ ] When rules or the protocol change, versions are raised and artifacts are regenerated (section 10).
- [ ] mechanics.md, AGENTS.md or the README are updated if behavior or commands changed.
- [ ] There is no `TODO` without an issue number in the code.

---

## 12. Performance budgets

The reference machine is described in `docs/perf.md`.

| What | Budget |
|---|---|
| A simulation step without projections, 40 nodes, 40 groups | on average ≤ 0.3 ms, p99 ≤ 1 ms |
| One `project()` projection | ≤ 0.3 ms |
| The same on maps with 45..55 nodes (`grid55`, DEC-27, item 7) | step and supply: the 40-node budgets; projection: 0.45 ms (accepted by the owner 2026-10-22, #371) |
| The supply step (part of the simulation step) | ≤ 0.1 ms |
| The supply flow step on a stress state (`test_bench_supply_flow_busy`, `docs/perf.md`): the busiest dispatch of DEC-43, about 18 packets at once | ≤ 0.3 ms on `grid40` and `grid55` (accepted by the owner 2026-11-04, #735; 0.2 ms before) |
| A bot decision (every 5 ticks) | ≤ 1 ms |
| A full headless match of two bots | ≤ 8 s |
| A tournament of 1000 matches on 8 cores | ≤ 20 min |
| Server: one process (one core) | 30 parallel matches, tick lag < 10% |
| Client | 60 FPS on integrated graphics |
| The replay frames file of a full match (15 minutes, DEC-22) | ≤ 2 MB |

Benchmarks use `pytest-benchmark`; a regression of more than 50% breaks CI.

---

## 13. Outdated APIs that agents often write from memory

| Library | Do not write | Write |
|---|---|---|
| PixiJS 8 | `new Application({...})` synchronously; `beginFill` / `drawRect` / `endFill`; `BaseTexture` | `await app.init({...})`; `g.rect(...).fill(...).stroke(...)`; `Texture`, `Assets` |
| Svelte 5 | `export let`, `$:`, `on:click`, `createEventDispatcher`, stores for component state | `$props()`, `$derived`, `$effect`, `onclick`, callback props, `$state` / `$state.raw` |
| Pydantic 2 | `.dict()`, `.json()`, `parse_obj`, `@validator`, `class Config` | `.model_dump()`, `.model_dump_json()`, `model_validate`, `@field_validator`, `model_config = ConfigDict(...)` |
| SQLAlchemy 2 | `session.query(...)`, `declarative_base()`, `Column(...)` without types | `session.execute(select(...))`, `DeclarativeBase`, `Mapped[...] = mapped_column(...)` |
| FastAPI | `@app.on_event("startup")` | `lifespan` |

---

## 14. Do not

- Game logic in the client (including an estimate of a fight outcome).
- `float`, `time`, `random`, `set` iteration and `hash()` in `gow_sim`; tie-breaks between players.
- Rule numbers in system code instead of `Ruleset`.
- Sending a player anything other than the result of `project()`; different errors for "does not exist" and "not visible".
- `await` inside a match step; a synchronous database inside `async def`; several uvicorn workers.
- Editing `protocol.gen.ts` and `api.gen.ts` by hand.
- Tokens in URLs, logs and in the clear in the database.
- UI in PixiJS; PixiJS objects in `$state`; updating the HUD every frame.
- State conveyed by color alone.
- ECS, a custom UI engine, "for the future" abstractions without a task.
- New mechanics outside mechanics.md and without a ruleset flag.

---

## 15. Glossary

| Term | In code | Meaning |
|---|---|---|
| tick | `tick` | a simulation step, 10 per second |
| ruleset | `Ruleset` | all numbers and flags of the rules, `rulesets/*.toml` |
| city / node | `Node` | a vertex of the graph; a node is a city with a warehouse or a province (DEC-23) |
| province | `kind = province` | a node without a city: a warehouse of 1 (`warehouse.province`, DEC-41 item 13), capacity 3, no VP, no barracks, no factory (DEC-23) |
| road / edge | `MapDef.edges` | a link between nodes; roads have no levels and no upgrades (#894; the map field `max_level` is read by no rule, kept as a drawing hint of the previews, `docs/design/map-format.md`, #980) |
| border point | `border_permille` | a point on an edge in thousandths from the end `a`; splits the edge into halves for vision (DEC-21, DEC-23) |
| internal edge | `is_internal` | both ends belong to one owner; only along it does supply go |
| buffer edge | (no code name: not `is_internal`) | the ends belong to different owners, or one is neutral |
| group | `Group` | units of one player in one place: `units`, `charged` |
| charge | `charged` | a charged unit; each charge is one "shot" |
| warehouse | `warehouse` | a node's stock of charges; its capacity is fixed by the kind (`warehouse.start_by_kind`: city 3, capital 6; a province `warehouse.province` = 1; DEC-43, item C) |
| barracks | `has_barracks` | the city can recruit; the capital has it from the start, other cities build it for `city_upgrades.barracks_charges` charges (DEC-26, DEC-41 item 7) |
| recruit queue | `recruit_queue` | the units a city produces one per `recruit.unit_ticks`; CP at queueing, cancelling the last one refunds (DEC-25) |
| capacity | `capacity` | how many units a node holds; fixed by the kind of node (DEC-22) |
| starvation | `starvation` | the garrison of a factory-less pocket (an own component without the own capital) spends charges (DEC-43, item H; the consumption of DEC-19) |
| packet | `Packet` | charges travelling along a road |
| factory | `Node.factory`, `BuildFactory`, `Node.factory_ticks` | a city that makes charges into its own warehouse; the capital from the start, others built for charges (DEC-41, item 2), at most `factory.max`; a captured one passes to the capturer (`systems.flow.settle_factories`); under `stances.factories_follow` (DEC-47, `mvp-7`) every factory, built or captured, makes 1 charge per the capital period of its owner's stance on its own counter `factory_ticks` (0 when it starts working or is captured, carried over on a stance change) |
| supply flow | `systems.flow`, `Node.flow` | the only supply (DEC-43): every own node knows its distance in roads to the nearest leaf (a node touching a foreign one); per dispatch each node behind the level sends one charge per road downhill to a neighbour with room, then evens out level roads; a tired army pulls the level to itself; a full factory spills |
| leaf shift | `PlayerState.leaf_shift`, `SetLeafShift` | the one lever of the supply flow: the level (the nodes that keep what they get) moves this many roads back from the front, `0..d0(capital)`; free, hidden from the enemy (DEC-43, item B); not in `mvp-7` and `test-short`: under `supply.leaf_shift = false` (DEC-50, #929) the shift is always 0 and `SetLeafShift` gives `INVALID_ARGUMENT` |
| bounce | `bounce` | an attacker without a win returns to the source node discharged |
| scheduled order | `planned=True` | visible to everyone as an intent, gives a one-off bonus: the price of a move, the requested bonus `Move.bonus` is gathered in the node, one warehouse charge per `orders.plan_ticks_per_bonus` ticks, departs at the request, at the cap or by `ReleasePlan` (DEC-41, item 10) |
| fight | `Fight` | a fight over time (DEC-24): a node or an edge with a meeting point `point`, rounds every `combat.round_ticks`, reinforcements and retreat (no retreat under `combat.retreat = "none"`, DEC-40: `mvp-6`, `mvp-7`, `test-short`); visible to both (`PlayerView.fights`) |
| terrain burn | `Fight.mute`, `burned_0`, `burned_1` | a negative terrain takes that many charges of the defender in the tick of contact of a fight, told as a `fight_round` without shots (DEC-45, #1083; it replaced the silencing of DEC-24, item F2) |
| map tempo | `[map_tempo]`, `apply_map_tempo`, `Match.rules`, `Match.source_rules` | under the section (DEC-46, on in the main ruleset `mvp-7`, #885) the economy periods of a match (both stance tables and `factory.built_period_ticks`) are scaled once by the node count `N` of its map: `pct = isqrt(N * 10000 // ref_nodes)` clamped to `min_pct..max_pct`, each period `p * 100 // pct`; `Match.rules` are the scaled rules the match plays, `Match.source_rules` the given ones (their hash is in the replay header) |
| intent | `Intent` | the part of a scheduled order visible to everyone: from where, to where, the kind, without the size and group id |
| mode | `Mode.ATTACK` | every group attacks; "Defense" was removed with economy v1 (DEC-41, item 5; #894); the mode stays in the views as the sign of an enemy in a place |
| road fortification | `Node.road_forts`, `FortifyRoad`, `EdgeView.forts` | `[fort]`, DEC-43, item D: a line of an own node on a road leaving it, at the border point of the road, bought for CP; an enemy group crossing it towards the node loses 1 charge per started 3 units (`toll_paid`, `toll_taken`); destroyed when the node is captured. Code name `road_fort` |
| progressive payment | `Build.owed`, `FactoryBuild.owed`, `systems.build.pay` | a building takes charges from the node warehouse, then from the own standing groups, until paid; its build time starts then (DEC-41, item 7) |
| CP | `cp` | command points; flat regeneration, they do not grow with territory; stored in hundredths; credited in quanta of `cp.per_period` (`mvp-7`: 0.5 CP, owner 2026-11-10, #900) |
| stance | `Stance.ECONOMY / BALANCE / WAR` | the section `[stances]` (DEC-44, every ruleset): the stance sets the periods of the CP income and of the own capital, and with `stances.factories_follow` (DEC-47, `mvp-7`) of every other factory too |
| stance progress | `PlayerState.cp_ticks`, `capital_ticks`, `Node.factory_ticks` | ticks since the last CP quantum and the last charge of the own capital (with `factories_follow`, DEC-47: of each other factory); a counter that reaches the period of the stance fires and restarts, a real stance change carries each over to the new period, `ticks * new // old` rounded down (DEC-44, revised 2026-11-07, #792) |
| player view | `PlayerView` | the state filtered by fog for a player or a bot |
| VP | `vp` | victory points for holding cities |
| auto-merge | `groups_merged` | your own group that finished moving in your own node, or was recruited there, merges with the node's group at the end of the tick (DEC-20) |
| stack limit | `STACK_LIMIT` | a group goes only through nodes whose capacity is not less than its size; a big group splits first (DEC-20) |
