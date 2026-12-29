# Orchestration: rules for orchestrator sessions

A document for an AI session that **plans the work and launches executor agents**, while the executors do all the work with the repository.
The repository rules (`AGENTS.md`) are mandatory for both the orchestrator and the agents; this document covers only how the work is organized.
An executor needs only the brief and `AGENTS.md`; it does not need to read this document.

---

## 1. Roles

| Who | Decides and does | Does not do |
|---|---|---|
| Owner | the scope of work, design and game rules, priorities, manual checks (the game, hardware, legal questions) | does not choose the model or the number of agents |
| Orchestrator | the plan and the task queue, the model and parallelism, briefs, checking results against external state (`git`, `gh`, CI), answers to the owner | does not change the repository or GitHub (code, documents, issues, PRs, merging, rebuilding the stack); does not make or fix schematics, prototypes or mockups |
| Executor agent | all work with the repository and GitHub: code, documents, issues, comments, PRs, merging, closing issues | does not decide design questions: it turns an ambiguity into a question (`AGENTS.md`, section 0, item 3) |

- **Language.** The repository and GitHub are English only: code, identifiers, comments, commits, documents, issues, PRs and review comments. Briefs to agents are written in English. The orchestrator talks to the owner in the owner's language (outside the repository); everything the orchestrator asks an agent to write down goes into the repository in English.
- The orchestrator reads code to answer the owner (analyzing a bug, what a function does) but does not write it.
- **Schematics and prototypes are an executor's work** (owner, 2026-12-29). The orchestrator makes no schematic, prototype or mockup and no fixes to them, committed or not, however small. It writes the brief (what the player must see, verified facts, constraints), looks at the frames and sends the files to the owner.
- Do not launch an agent for every trifle: put small repository edits into the brief of the nearest agent. Give truly simple things to Haiku.
- Check the state of work from outside: `git log`, `git worktree list`, `gh pr list`, `gh pr checks`. Not from agents' retellings or their transcripts.
- If the owner said "for now we are only discussing", do not launch agents: end the answer with a list of open questions and a recommendation for each.
- Questions of scope and design go to the owner. The rest (model, parallelism) the orchestrator decides itself: it announces what it launches and why, and does not ask.

---

## 2. Choosing a model

| Model | For what |
|---|---|
| Opus | simulation, rules, protocol, bots, DEC documents where design is still needed (open questions, new rule models) |
| Sonnet | the client (interface, PixiJS, Svelte), documents with decisions already accepted, recording accepted DECs, a small server task, merging, cleanup, fixing tests |
| Haiku | trivial edits of issues and checklists, renames, small text edits, rebuilding the stack from instructions, read-only analysis (replays, brainstorms) |

Parallelism is limited by machine load and by file conflicts between agents, not by token cost.

---

## 3. Brief template for an agent

The brief is short. It names the task, the sections to read and the specifics; the general way of working comes from section 4 of this document and `AGENTS.md`. **Briefs are written in English.**

```
Task: issue #<N> (<title>). One PR.
Read: AGENTS.md sections 0, 3, 11 (+ <needed sections>);
      docs/design/mechanics.md only sections <numbers and titles>, do not read it in full;
      the whole issue.
What to do: <briefly; take the acceptance criteria from the issue>.
Out of scope: <what not to touch>.
Expected test values: from mechanics.md and the DEC tables, not from the code's output.
Specifics: <dependencies, versions, neighbouring PRs, what must not be touched>.
Process: work autonomously, do not ask the owner questions; workflow per docs/process/orchestration.md, section 4.
Report: for each issue: number, PR URL, merged or not, acceptance criteria, deviations,
new issues; then QUESTIONS (questions you are waiting for a decision on) and RISKS (risks, assumptions).
```

Brief rules:

- **One Opus agent: one task and one PR.** Cut big packages up instead of handing them to one agent.
- **A rules change:** simulation, protocol and bots are done by Opus; the **client part** of the change is done by a separate Sonnet agent **after the merge** of the server part.
- **Early push.** The agent pushes WIP early and often, so a limit cut-off erases nothing.
- **A note in the PR.** On every WIP push the agent updates the block "done / left / next step" in the PR description. A new agent continues from this note.
- **Idle agent.** Do not resume an agent that has been idle for more than an hour: launch a new one with the note from the PR.
- **Reading.** Briefs name the exact sections to read; do not read `mechanics.md` in full (about 5000 lines).
- **Tests.** Expected values come from `mechanics.md` and the DEC tables (`AGENTS.md`, section 0, item 4).
- **The report** ends with the blocks `QUESTIONS:` and `RISKS:` (they may be empty). For tasks that need a human (a manual check, the owner's verdict) a block `MANUAL:` is added.
- If a brief has several issues, the agent does them strictly one after another, each in its own PR.
- **A task that changes the look:** the brief names the scenes of `visual/scenes.ts` the agent looks at before and after (`mise run shots`) and requires links to the frames in the PR (`AGENTS.md`, section 7.5). A major visual decision does not go into a brief until the owner has chosen a variant (section 6).
- **A task that moves something:** the brief gives the message, how often it happens, how many at once, and what cuts it short ([`motion.md`](../design/motion.md), section 1).
- **Design skills:** if the session has the `design:*` skills, a look-changing task names them in the brief: `design:design-critique` on the before/after shots, `design:accessibility-review` before merge. Skills are per-account, not part of the repository: a task must not fail when they are missing. SpriteCook (generative art) is not used until the owner's decision changes `ui-style.md` section 22.

---

## 4. The agent's workflow

Details of branches and commits: `AGENTS.md`, section 11; commands of the checks: section 3.

1. Read the whole issue and the needed sections of `mechanics.md`. Keep the main checkout on `develop` and do no work in it.
2. `git fetch origin`, then a separate worktree and branch: `git worktree add ../<worktree-directory>/<ID> -b feature/<N>-<slug> origin/develop` (`fix/` for fixes).
3. Implement the tasks and acceptance criteria; check locally only what you touched (`AGENTS.md`, section 3, "Before pushing") and get it green: `mise run check:changed`, that is `check`, the tests of the touched packages, `golden:check` when the simulation changed, `regen` when the protocol changed, `build` when the client changed, `shots` when the look changed. Not locally: `test:perf`, `test:slow`, the full `ci` (under parallel agents timing is noise; the CI jobs run them on their own runners). A brief does not ask an agent for `mise run ci`.
4. Commits: `<type>(<scope>): <message> (#<N>)`, in English.
5. Before pushing: `git fetch && git rebase origin/develop` (other agents merge in parallel); on conflicts repeat the checks.
6. Push, then `gh pr create --base develop`: the description in English per the template `.github/pull_request_template.md`, with `Closes #<N>` (or `Refs #<N>` for a PR that must not close the issue: a docs-only or mockup PR of a decision issue, one step of a multi-step issue), the acceptance criteria with ticks (an unmet one without a tick and with a reason), deviations and the justification of new dependencies.
7. Wait for CI: `gh pr checks <PR> --watch`; fix what is red from the log of the failed job (`gh run view <run> --log-failed`), rerun the touched part locally, push. The required checks are `py`, `web`, `docker` (`py` collects `py-check`, the `py-test` shards, `py-perf`, `py-golden`); in a documentation-only PR only `changes` may run.
8. Squash-merge only when the checks are green, do not enable auto-merge: `gh pr merge <PR> --squash --delete-branch --subject "<type>(<scope>): <message> (#<N>)"`. The commit into `develop` must be a conventional English commit. If you get the refusal "Base branch was modified": rebase, push, CI again, retry. If the command returned an error only because a worktree holds the local branch, check that the PR state is `MERGED`.
9. Only after `MERGED`: `Closes #N` closes the issue automatically; check it (`gh issue view <N>`) and close it by hand only if it is still open (`gh issue close <N> --comment "Done in #<PR>"`); remove the worktree and the local branch (`git worktree remove`, `git branch -D`); in the main checkout `git checkout develop && git pull --ff-only`.

### Parallel rules changes

Tasks that change rules collide on `SIM_VERSION`, `PROTOCOL_VERSION`, the protocol schema, the generated TS types and the golden directories `tests/golden/v*/`.

- Such tasks go **sequentially**.
- If they still overlap, whoever merges second does a rebase, **raises the versions again**, and regenerates the golden replays and types.
- Existing golden directories are never touched.

### Tasks that need a human

The agent does everything that can be automated or checked locally (scripts, a local run, checklists, runbooks), explicitly marks the manual remainder in the documents and lists it in `MANUAL:`. The operator's personal data is not invented: only explicit placeholders. For a yes-or-no decision from the owner the agent prepares the materials and a recommendation and leaves the decision field "awaiting the owner's decision".

---

## 5. Safety and environment

| Rule | Explanation |
|---|---|
| Other people's processes | do not stop, rebuild or change other people's processes, containers and the owner's working stack |
| Your own processes | stop only what you started yourself, by PID or id; no `pkill` and `killall` by a name pattern |
| Temporary files | with a unique prefix (the task or issue id); do not overwrite or delete other people's files |
| Browser | work only in your own tabs, do not close other people's |
| Ports | do not take ports that someone else is already listening on; take free ones for a local stack |
| A permission system denial | stop that line of work, do not look for workarounds, quote the exact text of the denial in the report |
| Secrets | do not go into commits, issues, PRs and logs; tokens not in URLs |
| Local tool settings | do not commit, read or change the directory of local settings (`.claude/` and the like) |
| Dependencies | new Python and npm dependencies only with a justification in the PR description |
| Git | no force-push to `develop` and `main`; do not enable auto-merge |
| Publicity | the repository is public: no personal data, no local paths, no local network addresses in commits, documents and issues |

---

## 6. The owner's feedback

- Feedback after a game comes in a batch. **Every item** goes into the checklist of a tracking issue, none is lost. The agent creates and maintains the checklist (simple things go to Haiku).
- Before editing the rules, state the decision **exactly** per the text of the DEC. A discrepancy between a retelling and the record in `mechanics.md` is unacceptable.
- Decisions are recorded in `docs/design/mechanics.md` with the status `[accepted]`, `[proposed]` or `[superseded by DEC-N]`.
- **First the DEC, then the code.** Implementation does not start without a recorded decision.
- **A decision that goes against an earlier one** (owner, 2026-12-29). The owner does not always remember every detail or know every pattern and asked to be told. Before starting the work the orchestrator checks the decision against the accepted ones (the DEC tables of `mechanics.md`, `ui-style.md`, `motion.md`, the issues) and against good practice. On a conflict it says so first, briefly: with what, when that was decided, what it leads to, a recommendation. If the owner then says that they know the risk or want it their way, it is done their way, the old rule is marked as replaced where it is written, and the question is not raised again. An executor that meets such a conflict puts it into `QUESTIONS:` of its report. This is not a ritual: no conflict, no remark.
- Open questions are turned into issues and listed to the owner with a recommendation for each.
- Earlier decisions are not brought back: if a new idea cancels an old DEC, it is a new DEC with the status `[superseded by DEC-N]` on the old one.
- **A major visual decision:** a simple schematic first, then a detailed mockup, then an issue, then the owner's choice, then code. Where a design needs texts, they come already placed in the simple schematic, in one step, not as a separate text list first. The rules are in [`ui-style.md`](../design/ui-style.md), section 23.
- **After the mechanics are frozen** new ideas go to the queue after the release, bugs are fixed at once.
- After a rules change no tournament gates the merge: the required CI is the gate (golden replays, determinism and property tests, `py-slow` catch crashes). While the owner is still iterating the mechanics through playtests, tournaments are skipped. Once the owner declares the mechanics settled: one batched smoke `mise run tournament:gh --seeds 3` (crashes and gross imbalance), then the field run of 16 bots x 20 seeds (`tournament:gh`) for the ruleset numbers. Tournaments run on GitHub runners (`tournament:gh`), not on the owner's laptop; a local `mise run tournament -- --seeds 3` (at most 3 seeds) only when GitHub is unavailable (owner decision 2026-11-03). A full tournament (default seeds) only before a release playtest (BAL-02) (`AGENTS.md`, section 8).

---

## 7. Where the state is kept

| What | Where |
|---|---|
| Scope and progress of work | tracking issues on GitHub (for example "Scope of the first release"): checklists, links to PRs and DECs |
| Feedback and open questions | issues with checklists and the label `question` |
| Game rules and decisions | `docs/design/mechanics.md` |
| Balance reports, decisions, checklists | `docs/balance/`, `docs/adr/`, `docs/qa/` |
| Notes of the current orchestrator session | may live outside the repository (the tool's personal notes); work must not depend on them: everything another orchestrator needs is written in issues |

At a large orchestrator context (around 300 thousand tokens) propose a new session: the state lives in issues and notes.

A new orchestrator session starts with the tracking issues and the external state (`git log`, `gh pr list`, `git worktree list`), then reads this document and `AGENTS.md`.
Leave unfinished worktrees (for example postponed balance tasks) alone until the work resumes: they are removed only by the owner's decision.
