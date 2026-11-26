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
- [x] **course-assistant**, "Ask about my own notes". New `upload-notes` (20 rpm,
  `backgroundWorkMs: 20000`), rules `notes-in-storage` and `indexing-from-worker`, budget
  $260 → $290.
  - Engine: good (twist) fails placement, throughput (unplaced) and both rules. twist-good
    passes: 60 ms, $281.
  - twist-bad: index-in-request (latency 20,060 ms, rule), notes-in-db (notes-in-storage),
    worker-no-model (indexing-from-worker).
  - Load page: with Upload notes done in the request, 389 uploads (2.8%) give up after 5 s;
    good (twist) loses the same 389 as unplaced. twist-good serves everything.
  - The indexers need concurrency 12. With 4 they sat at 163% busy, because every write
    from an instance with a queue goes on that queue (finding 2), Ask a question's included.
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
2. **A queue added for one feature takes every write on that instance.** The load model sends
   the writes of every feature placed on an instance with a queue to that queue
   (`graph.ts`, "Writes, and every request of a feature with slow work"). So the worker added
   for the twist also does the stage-1 writes, and needs more concurrency than the twist's own
   work suggests (course-assistant: 6,222 jobs, 389 of them uploads). The engine doesn't
   model this. Recorded, not changed.
