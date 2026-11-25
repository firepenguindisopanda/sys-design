# Tasks: `brief-twist`

Spec: [SPEC-brief-twist.md](../../SPEC-brief-twist.md) (approved). Plan: [plan.md](plan.md).

Standing verification: `npm test`, `npx tsc --noEmit`, `npm run lint` and `npm run build`
pass. Every existing fixture's result, both demos, and the engine and load-model probes
for stage 1 are unchanged. Save `PROBE=1` and `LOADSIM_PROBE=1` output before T2, and
diff it after each task.

---

## Task 1: Tests first (done 2026-11-25, not committed)

- [x] New `src/lib/challenges/twist.test.ts`: the merge rules, appended requirements and
  rules in order, `outOfScope` replaced, `load` merged by feature, `stage` ids and `base`,
  `twist` removed, input not mutated, a throw without a twist, `baseBrief`, and
  `buildDesign` / `runFixture` with a `stage: twist` fixture.
- [x] `validate.test.ts`: the twist read with defaults; refusals with paths (an unknown
  key, a missing title or summary, an unknown requirement id or feature field, a bad value,
  an unknown target, a bad new requirement or rule, a clashing id, the twist's load
  checked against the merged requirements); fixture `stage`; design-file `stage`.
- [x] `store.test.ts`: `twistOffered` in each of the six false cases and the true case;
  `takeTwist` keeps nodes, edges, placements, `hintSteps` and `layoutVersion`, adds
  unplaced features, clears results, leaves `hasUnsavedWork` false (a canvas edit then
  makes it true), stays locked, checks the new rules, and does nothing outside stage 1 of
  a twist; `startChallenge` returns to stage 1; `loadDesign` opens a stage-2 file.
- [x] `design-file.test.ts`: a stage-2 round trip; no `stage` in stage 1; refused
  `stage: twist`; a fixture loads into the current stage. The every-fixture round trip
  uses the stage-2 brief for twist fixtures.
- [x] `handoff.test.ts`: a stage-2 design reaches the load page with the twist's load.
- [x] `verification-panel.test.tsx`: the offer only after a passing, current run of a
  twist brief, by title without the summary; after `takeTwist`, no results and "Run again
  against the new requirements"; the live region and its text; "Stage 2 passed".
- [x] `brief-panel.test.tsx`: nothing of the twist in stage 1; What changed before the
  scenario, Stage 2 of 2, the twist's out of scope, both sets of questions, no rules.
- [x] New `requirements-panel.test.tsx`: New and Changed tags only in stage 2; a new
  requirement shows Needs placement.
- [x] `a11y.test.tsx`: the button is named; every control in stage 2 is named.
- [x] `tests/challenges.test.ts`: `twist-*` names exactly the `stage: twist` fixtures;
  for a brief with a twist, `twist-good`, at least two `twist-bad-*`, and `good.yaml`
  fails the twist. `tests/calibration.test.ts`: the 3× rule for twist targets. Both pass
  trivially until T6.
- [x] Test-only twist: `src/test/twist-brief.ts` (`TEST_TWIST` on the link shortener).
- [x] Stub `src/lib/challenges/twist.ts` (`applyTwist` throws, `baseBrief` returns its
  input), so files that import it still load and their existing tests still run.

**Result:** 48 failed, 1,914 passed, 52 skipped (20 of the skips are new tests behind a
failing `beforeAll` that calls the `applyTwist` stub). Every failure is a new twist test,
and each fails for the expected reason: `twist` / `stage: unknown field`, the `applyTwist`
stub, `takeTwist` / `twistOffered` missing, or the offer card not rendered. No existing
test fails. Lint is clean on every touched file. `tsc` has 54 errors, all of them the
missing `twist` / `stage` types and the missing store action (T2 and T3). The probe
baselines are saved in the session scratchpad (`probe-before.txt`,
`loadsim-probe-before.txt`).

## Task 2: Format and `applyTwist` (done 2026-11-25, not committed)

- [x] `types.ts`: `BriefTwist`, `BriefFeatureChange` (no `name` or `description`),
  `BriefStage`, `Brief.twist`, `Brief.stage`, `Fixture.stage`.
- [x] `validate.ts`: `readTwist` (ids checked against the brief's; the twist's load checked
  against stage 2's requirements and slow work), `readStage` for fixtures and design
  files.
- [x] `twist.ts`: `applyTwist`, `baseBrief`, `fixtureBrief`.
- [x] `design.ts` and `run.ts`: `buildDesign` and `runFixture` use `fixtureBrief`.

## Task 3: Store (done)

- [x] `twistOffered(state)`, exported from `store.ts`.
- [x] `takeTwist()`. One fix while building it: the canvas fingerprint lists
  placements, so a new unplaced feature made a saved canvas look unsaved. A canvas that
  was saved before the twist now stays saved after it.
- [x] `loadDesign` already accepted a stage-2 brief; no change.

## Task 4: Design files (done)

- [x] Export writes `stage: twist` and checks the file against `baseBrief`;
  `importDesignFile` takes `currentStage`.
- [x] `design-io.tsx`: Import passes the current stage, so a fixture loads into it.
- [x] `src/test/invariants.ts`: the round-trip invariant imports against `baseBrief`.

## Task 5: Panels (done)

- [x] Results panel: the offer row ("Passed. The client has come back with a change:
  …", **Take on the change**), "Run again against the new requirements.", "Stage 2
  passed. That's the whole brief.", and the `twist-announcement` live region.
- [x] Brief tab: "· Stage 2 of 2" after the tagline; a violet What changed box first.
- [x] Requirements: violet New / Changed tags, with a tooltip.
- [x] The side panel's tabs are keyed by stage, so taking the change opens the Brief tab.

**Result (T2–T5):**
- `npm test`: 1,982 passed, 32 skipped, none failing.
- `tsc`, `npm run lint` and `npm run build` are clean.
- The engine and load-model probes are identical to the T1 baseline.

**Browser (in-app pane, 800×600, dev server):** the test twist was added to the link
shortener's `brief.yaml` for the check, then reverted.
- **Stage 1:** the good design passed, and the offer showed.
- **Taking the change:**
  - Brief showed What changed and Stage 2 of 2;
  - Requirements tagged Redirect "Changed" and View clicks "New".
- **Running stage 2** failed placement, latency (71 against 70 ms: the test twist's 40 ms
  only just bites) and throughput, with one hidden hint.
- **`/simulate`** received stage 2 ("View clicks isn't placed on any compute").
- **Not checked yet (T8):** Export/Import through the file dialogs, and Lighthouse.
- **Pre-existing, not from this change:** going back from `/simulate` logs React's "script
  tag while rendering" error for the early-click script in `src/app/page.tsx`.

## Task 6: Pilot, `link-shortener` ("Click counts after all") (done 2026-11-25)

- [x] Probe first. `backgroundWorkMs: 100` on `redirect`: the story is that an
  announcement's clicks all update one count row, so each waits for it. `good.yaml`
  against the twist reaches 131 ms against 70; with a queue and a worker, 31 ms.
- [x] The `twist` block:
  - `view-clicks` (30 rpm, on compute);
  - the budget goes from $275 to $300, because the queue and worker cost money;
  - `outOfScope` keeps analytics beyond a count;
  - two reflection questions (the worker down for an hour, and how stale a count can
    be);
  - one rule the engine can't see, `clicks-stored` (`task_worker → database`).
- [x] Fixtures:
  - `twist-good`: both instances → `clicks` queue → `counter` worker (concurrency 12) →
    `db`. Result: 31 ms, $287/mo.
  - `twist-bad-bigger-server`: 8 vCPU on Redirect's instance. Fails latency and
    `clicks-stored`.
  - `twist-bad-queue-no-worker`: fails latency and `clicks-stored`, and warns
    `topo-queue`.
  - `twist-bad-worker-no-db`: fails `clicks-stored` only.
  - `good.yaml` against the twist fails placement, latency, throughput and
    `clicks-stored`.
- [x] Load: no `slowMs`, so the slow work is the 100 ms of `backgroundWorkMs`; plus
  `view-clicks: { writeShare: 0, dbMs: 4 }`. `LOADSIM_PROBE` (100,000 requests over
  1,200 s, spike):
  - `good` against the twist: p50 142 ms and p95 162 ms (stage 1 was 55 and 67 ms), and
    2,326 failed because View clicks is unplaced;
  - `twist-good`: all served, p50 56 ms and p95 63 ms. The counter peaks at 136% during
    the spike, the queue peaks at 12,923 jobs and is empty by 8:16, and jobs take p50
    18 s. That lag is what the second reflection question asks about. With the default
    concurrency of 4 the counter ran at 408%;
  - `twist-bad-bigger-server`: p50 142 ms;
  - `twist-bad-queue-no-worker`: 97,674 jobs never done.
- [x] The fixture loops:
  - the load probe, `graph.test.ts`, `model.test.ts`, the stress suite and
    `verification-panel.test.tsx` now take `fixtureBrief(c.brief, f)`;
  - `readiness.test.ts`, `design.test.ts` and `config-limits.test.ts` only call
    `buildDesign`, which already applies the twist.
- [x] The engine probe also runs `good.yaml` against the twist, as "good (twist)", and so
  does the load probe. The load probe gets a 60 s timeout: running beside `npm test`, it
  went over the default 5 s.
- [x] Tests that used the link shortener as their brief with no twist now use
  `withoutTwist(brief)` (`src/test/twist-brief.ts`). The fixture import test compares a
  stage-2 brief by value, since `applyTwist` makes a new one on each import.

**Found in passing (load model, not changed):**
- Compute instances behind one load balancer are a single pool, so every instance needs
  the queue edge. With only `api-2 → clicks`, half the redirects waited inline.
- Once a feature hands its slow work to a queue, its read path (cache, then database)
  isn't modelled.
- An unplaced feature's failure appears once per client, with the same text.

**Result:** `npm test` 2,022 passed, 32 skipped. `tsc`, lint and build are clean. Both
probes for stage 1 are identical to before this task (only rows added). Browser (dev
server):
- `good` passed stage 1 and offered "Click counts after all";
- after taking the change, it failed placement, latency and throughput, with one hidden
  check;
- importing `twist-good` into stage 2 passed all 14 checks: "Stage 2 passed";
- no console errors.

## Task 7: Pilot, `course-registration` ("Tell me when I'm in") (done 2026-11-25)

- [x] Probe first. New requirement `enrol-result` (Enrolment result): `targetRpm` 240,
  `pollingRpm` 2,400, 5 ms of compute. Polled, it raises demand to 4,000 req/min against
  the design's 2,369. Pushed over SSE from both instances, demand is 1,840 and the
  target stays at 1,850.
- [x] The `twist` block has:
  - the new requirement;
  - `load` for it (`writeShare: 0, dbMs: 2`);
  - two reflection questions (how the worker's decision reaches the instance holding
    the stream, and a student who closes the laptop while waiting).
  
  It has no budget change, since SSE costs nothing extra in the engine. It has no rule:
  the engine already sees polling, through throughput.
- [x] Fixtures:
  - `twist-good`: SSE from both instances to both clients, `enrol-result` on `api-2`. 31
    ms, 2,369 rpm, $275/mo.
  - `twist-bad-polling`: fails throughput.
  - `twist-bad-more-instances`: four instances. Still 2,369 rpm, so it fails throughput,
    and it fails cost ($373).
  - `twist-bad-push-backwards`: SSE drawn from the clients. Fails throughput, with four
    `topo-sse-dir` warnings.
  - `good.yaml` against the twist fails placement and throughput.
- [x] Load (`LOADSIM_PROBE`, 100,000 requests over 1,200 s, spike):
  - `twist-good`: p50 55 ms and p95 81 ms, all served;
  - `twist-bad-polling`: the same as `twist-good`;
  - `good` against the twist: 13,043 failed, because Enrolment result is unplaced.

**Finding: the load model doesn't simulate polling yet.** Its note says "its polling
isn't simulated yet". So the load page can't show the polling design struggling, as G
asks, and only the engine catches it. Simulating polling is a load-model change, which is
out of scope here; it belongs with the load-model follow-ups.

**Closed by `SPEC-loadsim-polling.md`.** `twist-bad-polling` and
`twist-bad-push-backwards` now saturate both API instances (109%): 7,082 requests fail
and p95 is 4,974 ms. `twist-good` is unchanged and serves everything.

**Found in passing (engine, not changed):** with a feature unplaced, throughput fails even
when capacity is above the target. The detail then reads "2369 req/min vs ≥ 1850", which
looks like a pass. The link shortener shows the same ("1660 vs ≥ 1300").

**Result:**
- `npm test`: 2,062 passed, 32 skipped.
- `tsc`, lint and build are clean.
- Both probes for stage 1 are identical to before T6; only rows are added.
- Browser (dev server):
  - `good` passed stage 1 and offered "Tell me when I'm in";
  - after taking the change, Stage 2 of 2 showed;
  - `twist-bad-polling` failed throughput with the "they poll" note;
  - `twist-good` passed: "Stage 2 passed".
- The console showed only HMR WebSocket errors from the tab's first load, which failed
  while the dev server was starting.

## Task 8: Docs and checks (done 2026-11-25)

- [x] `docs/challenges/brief-format.md`:
  - a `twist (optional)` section: what the student sees, an abridged example, how each
    field combines with the brief, Changed, rules only where the engine can't see, and
    design files;
  - `stage: twist` under Fixtures, and "Fixtures for a twist" (the G rules and the
    probes' `good (twist)` rows, with the polling gap);
  - the twist fixtures in the folder tree, `load` and `twist` in the fields table, a
    twist step in "Adding a brief", and `twist.ts` in the code table.
- [x] `README.md`: one paragraph under Challenges, after Export and Import.
- [x] Full checks:
  - `npm test`: 2,062 passed, 32 skipped;
  - `tsc` and lint are clean;
  - `npm run test:browser`: 27 passed in 3.5 minutes.
  
  Prettier flags both docs, as it did before this change; the repo has no Prettier
  config.
- [x] Browser: Chrome DevTools on the production build, at 1440×900.
  - The link shortener's `good.yaml`, imported through the file dialog, passed stage 1
    and offered the change.
  - Taking the change showed Stage 2 of 2 and What changed, and tagged Redirect Changed
    and View clicks New.
  - The run failed placement, latency (131 ms against 70), throughput and one hidden
    check.
  - The queue and worker came from importing `twist-good.yaml` through the dialog, not
    by drawing them. It passed 14 of 14, with "Stage 2 passed".
  - **Export** gave `link-shortener-design.yaml` with `stage: twist`. The file was
    captured in the page, not downloaded. After a reload to the sandbox, importing it
    through the dialog reopened the link shortener in stage 2, with 9 nodes and 14 of 14
    passing.
  - **`/simulate`** got stage 2: Clicks and Click counter shown, all 100,000 served,
    p50 55.8 ms, the queue peaking at 12,923 and the counter at 136%, as in
    `LOADSIM_PROBE`. Back to design kept stage 2.
  - No console errors or warnings. The production build doesn't show the dev-only
    early-click `<script>` error.
- [x] Lighthouse (snapshot, desktop) in stage 2, with What changed and the failing
  results showing: accessibility 100, best practices 100, SEO 100, 0 failed audits.
- [x] `HANDOVER.md` and the spec's status.
