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
- [x] **file-storage**, "Similarity check on every submission". Upload submission
  `backgroundWorkMs: 5000`, rule `similarity-from-worker`, budget $300 → $340.
  - Engine: good (twist) fails latency (5,043 ms against 90) and the rule. twist-good passes:
    43 ms, $327.
  - twist-bad: more-instances (latency, cost $350, rule), api-calls-service (latency, rule),
    queue-wrong-instance (latency: the queue is on the instance without the upload).
  - Load page: good (twist) loses 2,400 uploads (11.8%) to the 5 s give-up. twist-good serves
    everything; with 16 similarity workers the queue peaks at 97 jobs near the deadline and is
    empty 30 s after the window (p95 27 s for a report). With 4 workers, 578 were still
    waiting at the end; 20 keeps the queue empty but costs $339.
- [x] **printing-credits**, "A receipt for every top-up". Confirm payment
  `backgroundWorkMs: 2500`, rule `receipts-from-worker`, budget $240 → $260.
  - Engine: good (twist) fails latency (2,566 ms against 140) and the rule. twist-good passes:
    66 ms, $245.
  - twist-bad: bigger-server (latency, cost $266, rule), receipt-from-api (latency, rule),
    queue-no-worker (latency, rule, warns topo-queue).
  - Load page: good (twist) serves everything, but p95 rises from 470 ms to 2,571 ms.
    twist-good is back to 470 ms; 8 receipt workers peak at 63%.

## Polling → push

- [x] **club-photo-wall**, "The wall on the big screen". Browse wall `pollingRpm: 6000` (400
  phones and the projector, every 4 s). No rule, no budget change.
  - Engine: good (twist) fails throughput (1,678 against 6,340). twist-good passes: 31 ms,
    $281.
  - twist-bad: more-instances (throughput, cost $379), push-backwards (throughput, warns the
    four `topo-sse-dir-*`), push-wrong-instance (throughput: SSE from the instance without
    Browse wall).
  - Load page: good (twist) saturates both instances (112%) from the start and fails 5,963
    requests (p95 4,984 ms). twist-good is as stage 1. With 3,200 the instances only reached
    62% and nothing failed, so it was raised to 6,000. Four instances take it at 56%, but
    fail the engine's throughput and cost.
- [x] **lab-autograder**, "See your score appear". View result `pollingRpm: 4800` (160
  students waiting, every 2 s). No rule, no budget change.
  - Engine: good (twist) fails throughput (1,449 against 5,400). twist-good passes: 25 ms,
    $251.
  - twist-bad: more-instances (throughput, cost $349), push-backwards (throughput, warns the
    four `topo-sse-dir-*`), push-from-workers (throughput: Web Push from the sandbox workers
    doesn't stop the result page asking).
  - Load page: busier only. good (twist) peaks at 19% on each instance against 6%, with the
    polling note (67,200 extra requests); nothing fails. The scenario is 17,600 requests over
    an hour (about 290 a minute against the engine's 1,150), so no realistic polling rate
    saturates it. Recorded, not tuned, as decided for polling (SPEC-loadsim-polling.md).
- [x] **lab-monitor**, "Dashboards on the wall". View dashboard `pollingRpm: 4200` (about 70
  wall screens and laptops, every second). No rule, no budget change.
  - Engine: good (twist) fails throughput (2,576 against 5,720). twist-good passes: 25 ms,
    $314.
  - twist-bad: more-instances (throughput, cost $412), bigger-cache (throughput: 12 GB, the
    most the budget allows, reaches 4,876), push-backwards (throughput, warns the two
    `topo-sse-dir-*`).
  - First tried at 1,800 (every 2 s): a 16 GB cache then passed throughput (5,796) and failed
    only on cost, and about 13 GB would have passed the whole twist inside the budget. The
    engine credits cache memory with throughput, so the polling rate has to be above what the
    biggest affordable cache reaches. Raised to 4,200.
  - Load page: busier only. good (twist) peaks at 55% on each instance against 6%, p95 72 ms
    against 44; nothing fails. Recorded, not tuned.

## Files → a store behind a CDN

- [x] **chat-app**, "Share a file". Load history `fileRpm: 3600`, new `share-file` (60 rpm),
  rule `attachments-uploaded-direct`. No budget change.
  - Engine: good (twist) fails placement, throughput (1,660 against 4,860) and the rule.
    twist-good passes: 43 ms, $263.
  - twist-bad: files-in-db (throughput, rule), storage-no-cdn (throughput: a client edge
    straight to storage is an upload, not a download), upload-through-api (rule),
    bigger-cache (throughput: 16 GB, the most the budget allows, reaches 3,660).
  - At `fileRpm: 2400` the 16 GB cache reached exactly the 3,660 demanded and passed, so the
    files were raised to 3,600 (a dozen pictures per room opened).
  - Load page: no change. Files aren't simulated yet (loadsim-delivery), so twist-good and
    the bad designs look the same as stage 1. good (twist) loses 1,143 requests only because
    Share a file is unplaced. Recorded.
- [x] **textbook-price-watch**, "On every course page". Price history `fileRpm: 2400`. No
  rule, no budget change; the `site-on-cdn` fallback isn't needed.
  - Engine: good (twist) fails throughput (758 against 2,760): the functions can't serve the
    files after all. twist-good passes: 23 ms, $144.
  - twist-bad: bigger-cache (throughput: 5 GB, the most the budget allows, reaches 1,678),
    storage-no-cdn (throughput: the functions still read every file from the store).
  - Dropped: extra function apps. With no load balancer, nothing is placed on them, so they add
    no throughput, fail availability (98.9%) and warn topo-lb. That's three lessons at once,
    not one wrong way to adapt.
  - Load page: no change, since files aren't simulated yet. Recorded.

## Writes → shards and batching

- [x] **notification-system**, "Did they see it?". New `alert-opened` (1,200 rpm, `writeRpm:
  1200`), budget $300 → $360. No rule.
  - Engine: good (twist) fails placement and throughput (1,908 against 2,850). The Write
    capacity check only appears once Alert opened is placed, since it counts placed features'
    writes. twist-good passes: three shards, a queue and recorders; 31 ms, 2,966 req/min, $352.
  - twist-bad: more-replicas (throughput, writes 460 against 1,200), too-few-shards (two:
    throughput, writes 920), bigger-cache (writes 460; throughput passes at 3,288).
  - Load page: good (twist) loses 13,895 requests (42%) only because Alert opened is unplaced.
    The bad designs serve everything: with one shard the database peaks at 17% against 6% with
    three. The load page doesn't limit writes per shard the way the engine does (finding 3).
- [x] **shuttle-tracker**, "Scooters too, and keep the trips". Report location `targetRpm` 120 →
  1,020 with `writeRpm: 1020` (150 scooters every 10 s), rule `positions-kept`, budget $275 →
  $325. The twist's load adds the scooters: 44,400 requests instead of 26,400.
  - Engine: good (twist) fails throughput (1,660 against 2,220), writes (400 against 1,020) and
    the rule. twist-good passes: a queue, writers and three shards; 33 ms, 2,966 req/min, $313.
  - twist-bad: more-replicas (throughput, writes), cache-only (throughput, writes, rule),
    direct-writes (two shards with no queue: throughput, writes, rule).
  - Load page: nothing fails anywhere. good (twist) peaks at 9% per instance and 4% on the
    database (finding 3). Recorded.

## Rule only

- [x] **club-auction**, "Tell me I've been outbid". New `outbid-alert` (60 rpm), rule
  `outbid-push` (task_worker → client, Web Push). No budget change.
  - Engine: good (twist) fails placement, throughput (unplaced) and the rule. twist-good passes:
    31 ms, $263, the same as stage 1, since the change is two edges.
  - twist-bad: sse-only (rule), push-from-api (the APIs reach phones by Web Push instead of SSE:
    rule), push-backwards (rule, warns `topo-sse-dir-phone->judge`).
  - Load page: twist-good and the bad designs look the same; good (twist) loses 1,143 requests
    only because Outbid alert is unplaced. As expected for a rule-only twist.
- [x] **course-link-checker**, "Check it when I save it". New `page-saved` (60 rpm,
  `backgroundWorkMs: 4000`), rule `saves-call-in` (external_api → compute or load balancer). No
  budget change.
  - Engine: good (twist) fails placement, throughput (unplaced) and the rule. twist-good passes
    with one edge, learning-site → lb: 25 ms, $296.
  - twist-bad: api-polls-site (latency 60 ms against 50, from the extra hop, and the rule),
    webhook-to-worker (rule).
  - Load page: no difference between twist-good and the bad designs. The page fetchers already
    fall behind in stage 1 (375% busy, the queue empty only at 37:28), so in twist-good a saved
    page waits about 12 minutes (p50 742 s) for its check. That's stage 1's calibration, not the
    twist's; recorded. The first try had 300 saves a minute, more than half the morning's
    requests, which was lowered to 60.
- [x] **lecture-video-library**, "Captions". New `captions` (200 rpm), rule
  `captions-from-workers` (task_worker → external_api). No budget change.
  - Engine: good (twist) fails placement, throughput (unplaced) and the rule. twist-good passes
    with one node and one edge (the converters call the speech-to-text service): 49 ms, $417.
  - twist-bad: api-calls-service (rule), workers-without-service (a second queue and workers
    that never reach the service: cost $456, rule).
  - Load page: twist-good is as stage 1; good (twist) loses 3,470 requests only because Captions
    is unplaced. The service's minutes-long wait isn't on the load page, since `slowMs` for
    the upload is already the conversion's. As expected for a rule-only twist.

## Final checks (2026-11-26)

- [x] `npm test`: 2,711 passed, 32 skipped. `tsc --noEmit` and `npm run lint` are clean.
- [x] `npm run test:browser`: 27 passed (3.7 min).
- [x] One twist per mechanism, by hand in the dev server (Chrome DevTools). For each, I imported
  good.yaml with its `challenge` key, ran it, took the change, ran again, then imported
  twist-good and ran:
  - **campus-food-guide** (slow work): the offer shows after a pass. Stage 2 fails latency
    (1,531 ms), with the rule hidden behind a hint. twist-good shows "Stage 2 passed".
  - **club-photo-wall** (polling): stage 2 fails throughput with the polling note (6,000
    req/min). twist-good passes.
  - **chat-app** (files): stage 2 fails placement and throughput with the files note. Load
    history carries the Changed tag in the Requirements tab. twist-good passes.
  - **shuttle-tracker** (writes): stage 2 fails throughput and Write capacity. twist-good
    passes at 2,966 req/min.
  - **club-auction** (rule only): stage 2 fails placement and throughput, plus "1 scenario
    check not met yet". The first hint names "Outbid alerts sent as Web Push". twist-good
    passes.
  - Console: no errors, only React Flow's attribution warning.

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
3. **The load page doesn't show write capacity.** The engine allows about 400 writes a minute
   per shard; the load page's database takes notification-system's 1,200 opens a minute on one
   shard at 17% busy. A twist about writes is caught by the engine only.
