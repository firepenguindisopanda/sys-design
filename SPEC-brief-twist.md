# Spec: a twist after a pass

Status: **approved** (2026-11-25) with every open question's recommendation:
- offered after a passing run, opt in;
- New and Changed tags, without the numbers;
- the two pilots in H;
- a one-line "Stage 2 passed" note.

**Built** (2026-11-25), T1–T8 on `feat/brief-twist`, with both pilots (`link-shortener`,
`course-registration`). At first, one part of G wasn't met: the load model didn't
simulate polling, so `course-registration`'s polling design looked the same on the load
page as the pushed one. [SPEC-loadsim-polling.md](SPEC-loadsim-polling.md) closed that
gap: the polling design now saturates both instances and fails 7,082 requests.

Plan: [tasks/brief-twist/plan.md](tasks/brief-twist/plan.md). Module id `brief-twist`.
Branch: `feat/brief-twist`, from `main` (`ac70662`). Comes out of
[HANDOFF-practice-reps.md](HANDOFF-practice-reps.md), direction 1.

## Objective

**Today a challenge ends when the design passes, and the requirements never move.**
Requirements, feature numbers and targets are locked when the challenge starts
(`startChallenge` and `setNfr` in `src/lib/store.ts`), and nothing happens after a pass.
In real work, the client comes back with a change, and the design that was right yesterday
is wrong today. That's where most of the real lessons come from, and the app never gives
students that experience.

A **twist** is an optional second stage in a brief. Once a student's design passes, the
brief offers a change in the client's own words: a scope decision reversed, a new
journey, or a target moved. The student keeps their canvas and has to adapt it. The
existing checks, hints and load page then judge the new stage as they judge the first.

The twist forces one decision the first stage didn't need. It isn't just "turn the numbers
up": the brief's own good design must fail the twist, and passing it should take a
structural change (a queue, push, a CDN, a shard), not only more instances.

Users: students in a challenge. The sandbox has no twists and doesn't change.

## Change

### A. A brief can carry one twist

An optional `twist` block in `brief.yaml`. Every part is optional except `title` and
`summary`:

```yaml
twist:
  title: Click counts after all
  summary: >-
    Staff keep asking which announcement links students actually open. The registrar's
    office now wants every link's creator to see how many times it has been opened, and
    redirects must stay as fast as before.
  outOfScope:                # replaces the brief's list
    - click analytics beyond a count per link
    - custom domains
  features:                  # field overrides for existing requirements, by id
    redirect: { backgroundWorkMs: 40 }
  functionalRequirements:    # new requirements, same format as the brief's
    - id: view-clicks
      text: A staff member sees how many times each of their links was opened.
      feature: { … }
  nfr: { maxMonthlyCostUsd: 320 }   # overrides
  rules: [ … ]               # added to the brief's rules, same format
  load: { … }                # merged over the brief's load block, by feature
  reflection: [ … ]          # added after the brief's questions
```

- **`features`** may only name existing requirement ids and fields of `BriefFeature`.
  Requirement text can't be changed: a changed journey is a new requirement.
- **New requirement and rule ids** must not clash with the brief's.
- The validator checks all of this, and `npm run build` fails on a bad twist with the file
  and path, as for the rest of the brief.

### B. Applying a twist gives an ordinary brief

A pure function, `applyTwist(brief): Brief`, returns the stage-2 brief: the overrides
merged in, the new requirements and rules appended, `twist` removed, and a new field
`stage: { title, summary }` set. Everything downstream (the engine, the rules, the
hints, both panels, design files, `/simulate`) takes a `Brief` already, so it handles stage
2 with no special cases beyond what's listed below.

### C. The offer comes after a passing run

- **When:** in a challenge whose brief has a twist, still in stage 1, after a run whose
  overall result isn't **fail** (warnings are allowed), and while those results aren't
  stale.
- **Where:** a card at the top of the results panel: "**Passed.** The client has come
  back with a change: *Click counts after all*." The card has a **Take on the change**
  button.
- **Opt in:** nothing changes until the student presses it. They can keep refining stage 1,
  Export, or leave.
- Briefs without a twist show nothing new.

### D. Taking the change

`applyTwist` in the store (`takeTwist()`):

- **Kept:** the nodes, edges and feature placements; `hintSteps` (the twist's new rules
  start hidden, like any other rule); the camera.
- **Replaced:** `challenge` (the stage-2 brief), `functionalReqs`, `features` (existing
  placements kept, new features unplaced) and `nfr`.
- **Cleared:** `verification` and `ruleResults`. The old pass was against requirements that
  no longer exist, so it isn't shown at all, not even marked as old. The panel says "Run
  again against the new requirements."
- **Unsaved work:** `baseline.rest` is set to the new requirements, and `baseline.canvas`
  is kept. Taking the change doesn't count as unsaved work, but the student's design still
  does.
- The right panel switches to the **Brief** tab, and a polite live region announces "The
  client changed the brief: Click counts after all."
- **No way back to stage 1** except restarting the challenge from the picker, which
  already asks first if there's unsaved work.

### E. What stage 2 looks like

- **Brief tab:** a highlighted **What changed** section at the top with the twist's title
  and summary. Under it are the original Scenario, the twist's Out of scope, and Think
  about (the brief's questions, then the twist's).
- **Requirements tab:** new requirements carry a **New** tag, and requirements whose
  feature numbers changed carry a **Changed** tag. The tags don't say what changed (open
  question 2).
- **Toolbar picker:** still shows the brief's title. The Brief tab header adds "Stage 2 of
  2".
- **Hints:** unchanged. "Hints used" counts across both stages.

### F. Design files and the load page

- **Export** in stage 2 writes `stage: twist` next to `challenge: <id>`.
- **Import:**
  - a file with `challenge: <id>` and `stage: twist` opens that challenge with the twist
    taken;
  - `stage: twist` for a brief without a twist is refused, with the file and path;
  - a file with neither (a fixture) loads into the current stage.
- **`/simulate`** gets the design through `saveHandoff`, which uses the design-file format,
  so it receives the stage-2 brief and the twist's `load` with no change of its own. This
  needs a test, not new code.

### G. Fixtures: the twist must bite

Fixtures gain an optional `stage: twist`. Fixtures marked with it are run against
`applyTwist(brief)`. They're named `twist-good.yaml` and `twist-bad-<flaw>.yaml` by
convention. For every brief with a twist:

- **`good.yaml` must not pass the twist.** This proves the twist forces a change.
  `tests/challenges.test.ts` asserts it and names the checks that fail.
- **`twist-good.yaml` passes.** It's `good.yaml` plus the one intended change.
- **At least two `twist-bad-*.yaml`**, each a single wrong way to adapt, such as only
  adding instances, or doing the new work inside the request. Each must be caught, as
  today.
- **Calibration:** `tests/calibration.test.ts` applies its 3× rule to the twist's targets
  against `twist-good`.
- **The load page:** `LOADSIM_PROBE` should show `good.yaml` struggling under the twist's
  load where it fails the engine. Record the numbers in the task notes.

### H. Two pilot twists in this module

The numbers are set with the probe during the build, following the rules in G.

| Brief | Twist | The change it forces | Why `good.yaml` fails |
|---|---|---|---|
| `link-shortener` | **Click counts after all.** The scope item "click analytics dashboards" is reversed: creators want a count per link. Each redirect records a click (`backgroundWorkMs` on `redirect`), plus a new requirement to view the counts. | Record the click on a queue that a worker drains, so the redirect stays fast. | No queue: the click is recorded inside the redirect, so latency goes over 70 ms. |
| `course-registration` | **Tell me when I'm in.** Students keep refreshing to see whether their enrolment went through. The registrar wants them told the moment the seat allocator decides. This adds a new requirement with a high `pollingRpm`. Reflection question 2 already asks about this. | Push the result (SSE or Web Push) from compute to the client, instead of having clients poll. | Polling: the throughput target rises with `pollingRpm`, past what the design serves. |

Each pilot gets one or two added rules, only where the engine can't see the flaw (as with
today's rules). The other 14 briefs get their twists in a follow-up, `brief-twist-rollout`,
one commit per brief, like `brief-load-rollout`.

## Out of scope

- More than one twist per brief, or chains of twists. The format is a single object; a list
  can come later if one twist works.
- Random or surprise twists. The twist is fixed by the brief, so every student gets the same
  one and a TA can discuss it.
- Saving that a student reached or passed stage 2 anywhere but an exported file. Saving
  progress in the browser is a separate step.
- Grading or answering the reflection questions.
- Twists for the 14 other briefs (`brief-twist-rollout`).
- Showing which numbers changed, as a diff.
- Any engine or load-model change. If a pilot twist can't bite without one, that's a
  finding, and the twist is reworded instead.

## Code

- **`src/lib/challenges/types.ts`:** `BriefTwist`; `Brief.twist?: BriefTwist`;
  `Brief.stage?: { title: string; summary: string; newRequirementIds: string[];
  changedRequirementIds: string[] }`; `Fixture.stage?: "twist"`.
- **`src/lib/challenges/validate.ts`:** reads `twist` (unknown keys refused, ids checked
  against the brief) and the fixture `stage`.
- **`src/lib/challenges/twist.ts`** (new, pure): `applyTwist(brief)`.
- **`src/lib/challenges/run.ts`:** `runFixture` applies the twist for `stage: twist`
  fixtures.
- **`src/lib/challenges/design-file.ts`:** writes and reads `stage: twist`.
- **`src/lib/store.ts`:** `twistOffered(state)` (a selector: stage 1, a twist exists, the
  last run isn't a fail, and the results aren't stale); `takeTwist()`; `loadDesign` accepts
  a stage-2 brief.
- **`verification-panel.tsx`:** the offer card and the "Run again against the new
  requirements" line.
- **`brief-panel.tsx`:** What changed, Stage 2 of 2, and the twist's reflection questions.
- **The requirements panel's feature cards:** the New and Changed tags.
- **`docs/challenges/brief-format.md`:** the `twist` block, the fixture `stage`, and the
  rules in G.
- **`README.md`:** one paragraph under the challenge section.
- **Next.js:** no Next API changes. `page.tsx` already passes whole briefs to the client.

## Tests (written first)

- **New `src/lib/challenges/twist.test.ts`:**
  - overrides merge;
  - new requirements and rules are appended in order;
  - `outOfScope` is replaced;
  - `load` is merged by feature;
  - `stage` lists the new and changed ids;
  - `twist` is removed;
  - the input brief isn't mutated;
  - a brief without a twist throws.
- **`validate.test.ts`:** each refusal (an unknown key, an unknown requirement id, a
  clashing id, an unknown feature field, a `stage: twist` fixture for a brief without a
  twist), with its path.
- **`store.test.ts`:**
  - `twistOffered` is false in the sandbox, without a twist, before a run, after a failing
    run, when results are stale, and in stage 2;
  - `takeTwist` keeps nodes, edges, placements and hint steps, adds unplaced features,
    clears results, and doesn't count as unsaved work, while canvas edits still do;
  - `startChallenge` returns to stage 1.
- **`design-file.test.ts`:**
  - a stage-2 export round-trips into stage 2;
  - `stage: twist` for a brief without one is refused;
  - a fixture loads into the current stage.
- **`handoff.test.ts`:** a stage-2 design reaches `/simulate` with the twist's load.
- **`tests/challenges.test.ts`:** the rules in G for every brief with a twist.
- **`tests/calibration.test.ts`:** the 3× rule for twist targets.
- **`verification-panel.test.tsx`** and **`brief-panel.test.tsx`:**
  - the card shows after a passing run, and only then;
  - pressing it shows What changed, and the results are gone;
  - the New and Changed tags.
- **`a11y.test.tsx`:** the button is named, and the live region is present.
- **Unchanged:** every existing fixture's result, both demos, and the engine and load-model
  probes for stage 1. The twist adds rows; it never moves an existing number.

## Open questions

1. **When is the twist offered?** (a) after a passing run, opt in; (b) after a passing run,
   applied automatically; (c) available from the start.
   **Recommend (a).** Passing first is the point, since a twist only hurts if the student
   felt they were done. Opting in keeps stage 1 a complete exercise for students who stop
   there.
2. **Should stage 2 show what changed?** (a) New and Changed tags on requirements, without
   the numbers; (b) nothing beyond the summary, so the student finds the changes; (c) a full
   diff. **Recommend (a).** Working out what a change means for the design is the lesson.
   Hunting for which number moved in a locked panel isn't, and the summary in the client's
   words still has to be read.
3. **Pilots:** link shortener and course registration, as in H? They exercise the two
   mechanisms most likely to bite: slow work and polling. **Recommend yes**, and the other
   14 in `brief-twist-rollout`.
4. **Does a stage-2 pass need its own marker?** For example, "Passed stage 2" on the
   results card. **Recommend** a one-line "Stage 2 passed. That's the whole brief." in the
   results panel and nothing more, until browser progress exists.
