# Implementation Plan: `brief-twist`

Spec: [SPEC-brief-twist.md](../../SPEC-brief-twist.md) (approved 2026-11-25, with the
recommended answers). Task checklist: [todo.md](todo.md). Branch:
`feat/brief-twist`, from `main` (`ac70662`).

## Overview

- **The format:** a brief gains one optional `twist` block. `applyTwist(brief)` (pure)
  turns it into an ordinary stage-2 `Brief` with a `stage` field, so the engine, rules,
  hints, design files and `/simulate` need almost no changes.
- **The store** offers the twist after a passing run that isn't stale. `takeTwist()` keeps
  the canvas and swaps the requirements.
- **The panels** show the offer, What changed, and the New and Changed tags.
- **Two pilot twists**, `link-shortener` and `course-registration`, each with
  `twist-good` and at least two `twist-bad-*` fixtures. The tests require `good.yaml` to
  fail its twist.

## Dependency graph

```
T1 tests: twist.ts, validator, store, design file, handoff, panels (failing)
        │
        ▼
T2 types + validate + twist.ts + runFixture stage
        │
        ├──────────────────────────────┐
        ▼                              ▼
T3 store (twistOffered,          T4 design-file stage
   takeTwist, loadDesign)           (+ handoff test passes)
        │                              │
        └──────────────┬───────────────┘
                       ▼
T5 panels: offer card, What changed, Stage 2 of 2, New/Changed tags, live region
                       │
                       ▼
T6 pilot twist: link-shortener (brief, twist-good, twist-bad-*, probe numbers)
                       │
                       ▼
T7 pilot twist: course-registration (same)
                       │
                       ▼
T8 docs (brief-format.md, README), full checks, browser check, Lighthouse
```

T3 and T4 only share the types from T2, so they can go in either order. T6 and T7 each get
their own commit, like the phase brief steps.

## Architecture decisions

- **Stage 2 is a `Brief`, not a mode.** `applyTwist` returns
  `{ ...brief, ...merged, twist: undefined, stage }`. `stage` holds the title, the summary
  and the new and changed requirement ids, for the tags. Nothing outside `twist.ts`, the
  store's offer, the panels and the design file looks at `stage`.
- **Merging:**
  - `features[id]` is spread over that requirement's `feature`;
  - `nfr` is spread over `nfr`;
  - `outOfScope` replaces the list;
  - `functionalRequirements`, `rules` and `reflection` are appended;
  - `load.features[id]` is spread per feature, and the twist's top-level `load` fields
    override the brief's.
  - A requirement counts as "changed" when its `feature` differs after the merge, or when
    its `load` entry changed.
- **Validation** runs on the merged brief too: `validateBrief(applyTwist(raw))` must pass.
  Then a twist can't produce a brief the app would otherwise refuse, such as a `slowMs`
  without `backgroundWorkMs`.
- **The offer is a selector, not stored state:** `twistOffered(s) = s.challenge?.twist &&
  !s.challenge.stage && s.verification && s.verification.overall !== "fail" &&
  !resultsAreStale(s)`. There's nothing to reset, and it can't drift.
- **`takeTwist()`:**
  - existing `features` keep `placedOnNodeId`; new ones start unplaced;
  - `functionalReqs` are rebuilt the way `challengeSeed` builds them;
  - `verification` and `ruleResults` are set to null; `hintSteps` is kept;
  - `baseline = { canvas: old baseline.canvas, rest: fingerprint(new).rest }`;
  - `layoutVersion` doesn't change, so the camera stays where it is.
- **Design file:** `stage: twist` goes right after `challenge:`. `importDesignFile`
  applies the twist before `loadDesign`. A fixture-format file keeps the current
  `challenge`, whichever stage it's in.
- **Fixture `stage`:** `buildDesign` and `runFixture` call `applyTwist` when
  `fixture.stage === "twist"`. About fifteen tests loop over every fixture with the brief
  as loaded (`buildDesign(c.brief, f)`), so `buildDesign` doing it keeps them working with
  no changes. `fixtureDesign` (`src/test/loadsim-designs.ts`) returns the stage-2 brief
  for a twist fixture.
- **Signatures settled in T1:**
  - `applyTwist(brief)` and `baseBrief(brief)` in `src/lib/challenges/twist.ts`;
    `stage.base` is the stage-1 brief, so Export validates against it;
  - `validateDesignFile(raw, briefs, currentBriefId, file, currentStage?)` and
    `importDesignFile(text, fileName, briefs, currentBriefId, currentStage?)`, where
    `currentStage` is `"twist" | null`. A file without `challenge` but with
    `stage: twist` moves the current challenge to stage 2;
  - `twistOffered(state)` exported from `src/lib/store.ts`;
  - `takeTwist()` checks only that the brief has a twist and is in stage 1. The UI shows
    it only when `twistOffered` is true;
  - the live region `id="twist-announcement"` in the results panel. Its text comes from
    state (stage 2 with no results yet), so static markup can test it.
  `tests/challenges.test.ts` gains one block per brief with a twist. It runs `good.yaml`
  against the twisted brief and expects at least one fail.

## Risks

- **A twist that can't bite without an engine change.** Check each pilot with the probe in
  T6 and T7 *before* writing fixtures. If it doesn't bite, record it as a finding and
  reword the twist. The engine stays untouched.
- **Placement of new features.** A new requirement starts unplaced, and an unplaced feature
  fails today's checks. That's correct (the student has to place it), but the card and
  What changed should make it obvious. The panel test covers it.
- **`/simulate` with the twist's load:** covered by the handoff test. Also check it once in
  the browser in T8.
