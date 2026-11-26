# brief-twist-rollout: tasks and results

Spec: [SPEC-brief-twist-rollout.md](../../SPEC-brief-twist-rollout.md). Branch `feat/brief-twist-rollout`.
One commit per brief. Each one: twist block, `twist-good`, at least two `twist-bad`, both
probes, `npm test` green.

Probes, for one brief:
`PROBE=1 npx vitest run tests/probe.test.ts --reporter=verbose` (look for `<brief>/`) and
`LOADSIM_PROBE=1 LOADSIM_BRIEFS=<brief> npx vitest run tests/loadsim-probe.test.ts --reporter=verbose`.

## Slow work → a queue and a worker

- [x] **campus-food-guide**, "Reviews get checked". Post review `backgroundWorkMs: 1500`, rule
  `moderation-from-worker`.
  - Engine: good (twist) fails latency (1,531 ms against 70) and the rule. twist-good passes:
    31 ms, $275 against $290. The base budget already fits the change, so it isn't raised.
  - twist-bad: bigger-server (latency, cost $308, rule), api-calls-moderation (latency, rule),
    queue-no-worker (latency, rule, warns topo-queue).
  - Load page: good (twist) serves everything, with p95 66.7 ms against 65.7 ms before. Post
    review is 40 of 1,290 requests a minute, so 1.5 s on it doesn't move p95. twist-good's
    moderation workers peak at 50% busy, and the review checks take p50 1,527 ms. The load
    page can't show this twist; the engine and the rule do.
- [ ] course-assistant
- [ ] file-storage
- [ ] printing-credits

## Polling → push

- [ ] club-photo-wall
- [ ] lab-autograder
- [ ] lab-monitor

## Files → a store behind a CDN

- [ ] chat-app
- [ ] textbook-price-watch

## Writes → shards and batching

- [ ] notification-system
- [ ] shuttle-tracker

## Rule only

- [ ] club-auction
- [ ] course-link-checker
- [ ] lecture-video-library

## Findings

1. **Slow work on a rare feature doesn't show on the load page.** p95 covers every request, so
   1.5 s on 3% of them doesn't move it (campus-food-guide). Per-feature latency on the load
   page would show it; that's a load-page change, out of scope here.
