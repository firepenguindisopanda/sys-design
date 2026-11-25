# Spec: load simulation, polling (`loadsim-polling`)

Status: **approved** (2026-11-25) with every open question's recommendation:
1. polling requests on top of the scenario's;
2. branched from `feat/brief-twist`;
3. a polled design that doesn't struggle is recorded, not tuned.

A follow-up to [SPEC-brief-twist.md](SPEC-brief-twist.md). Rule G there says the load page
should show `good.yaml` struggling under a twist where the engine fails it.
`course-registration`'s twist ("Tell me when I'm in") can't meet that, because the load
model ignores polling. Branch: `feat/loadsim-polling`, from `feat/brief-twist`
(`370410a`); see open question 2.

## Objective

When clients have to poll for a feature, the load page sends that feature's requests at
its polling rate, as the engine already does for throughput. A design that pushes keeps
the feature's own rate. A student who skips the push then sees the cost on `/simulate`
(busier instances, slower answers, failures if it's bad enough), not just in a
throughput check.

## What's there today

- **The engine** (`runVerification`, `src/lib/simulation.ts`) has `pushesToClients(nodeId)`.
  It's true for an SSE or Web Push edge from that compute node to a client, or a
  WebSocket to a client, directly or through a load balancer. A placed feature with
  `pollingRpm` whose compute doesn't push is **polled**: demand counts `pollingRpm`
  instead of `targetRpm`, and the throughput detail says "X isn't pushed to clients, so
  they poll: 2400 req/min instead of 240. Push updates over SSE or a WebSocket."
- **The load model** splits the scenario's `requests` across features by `targetRpm`
  (`featureLoads`, `src/lib/loadsim/scenario.ts`) and never reads `pollingRpm`. Every
  feature with `pollingRpm` gets a "Not simulated" entry: "X: its polling isn't simulated
  yet." (`notSimulated`, `src/lib/loadsim/graph.ts`). The entry appears whether or not
  the feature is pushed.
- So on the load page, every polling fixture looks exactly like its good design
  (`LOADSIM_PROBE`, today):

| Fixture | Served | p50 / p95 | Busiest compute |
|---|---|---|---|
| `club-auction/good` and `bad-polling` | 100% | 45.5 / 65.5 ms | 16.1% |
| `shuttle-tracker/good` and `bad-polling` | 100% | 59.1 / 74.1 ms | 6.6% |
| `course-registration` (twist) `twist-good` and `twist-bad-polling` | 100% | 55.1 / 81.2 ms | 73.8% |

Four briefs have a polled feature. If each is polled, the traffic grows like this (the
brief's default window):

| Brief | Polled feature | req/min | Requests |
|---|---|---|---|
| `chat-app` | Send and relay message | 900 → 2,400 | 24,000 → 54,000 |
| `club-auction` | Watch item | 600 → 2,400 | 24,000 → 60,000 |
| `shuttle-tracker` | Live map | 900 → 3,600 | 26,400 → 80,400 |
| `course-registration` (twist) | Enrolment result | 240 → 2,400 | 100,000 → 217,391 |

## Change

### A. One rule for "polled", shared by both

Move the engine's test into one exported function, `polledFeatures(nodes, edges,
features)` (in `src/lib/simulation.ts`, beside `pushesToClients`). It returns the placed
features with `pollingRpm` whose compute doesn't push. The engine uses it in place of its
inline filter; that's a refactor, and the engine probe must stay byte-identical. The load
model calls the same function, so the two can't disagree about which features are polled.

### B. Polling adds requests; it doesn't take them from other features

The scenario's **Requests** keep their meaning: requests at the features' own rates.
A polled feature's share is multiplied by `pollingRpm / targetRpm`, so the extra
requests come on top. Other features get exactly the traffic they get today.

- `buildFlowGraph` returns `polled: Record<featureId, factor>` (the factor is
  `pollingRpm / targetRpm`; only polled features appear).
- `simulateLoad` multiplies each class's share by its feature's factor. The run's total,
  `summary.requests`, becomes `scenario.requests × Σ(share × factor)`, so served + failed
  = requests still holds. A design with no polled features gets the same total as today.
- An unplaced feature is never polled, as in the engine: its requests fail as "isn't
  placed" at its own rate.
- The arrival shape (steady, spike, ramp) applies to the polling requests too. Students
  who are waiting poll hardest at the busiest moment.

### C. What the page says

- The "its polling isn't simulated yet" entry goes. A feature with both polling and
  `fileRpm` keeps "its file requests aren't simulated yet".
- A note for each polled feature, in the summary's notes, in the engine's words: "Watch
  item isn't pushed to clients, so they poll: 2,400 req/min instead of 600, adding 36,000
  requests to the 24,000. Push updates over SSE or a WebSocket."
- The served and failed figures are already shares of `summary.requests`, so they read
  correctly ("54,000 of 54,000"). The **Requests** field still shows the scenario's
  figure, and the note explains the difference.
- Nothing else changes: no new control, and no change to the canvas or the editor.

### D. The sandbox

A sandbox feature's **If polled** field (`pollingRpm`) now counts on the load page too,
by the same rule.

## Expected effect

- **Unchanged:** every design with no polled feature, which includes every good fixture,
  both demos, and the stress designs (`generateDesign` sets no `pollingRpm`). The 30
  designs in `tests/loadsim-unchanged-baseline.json` must stay identical, except any that
  are polled; list them if there are any.
- **Changed:** exactly the fixtures the engine says poll:
  - `chat-app/bad-http-polling`;
  - `club-auction/bad-polling`;
  - `shuttle-tracker/bad-polling` and `bad-sse-wrong-direction`;
  - `course-registration`'s `twist-bad-polling`, `twist-bad-more-instances` and
    `twist-bad-push-backwards`.
  
  The engine probe's "they poll" notes give the exact list. The build checks it, and the
  spec's results record each design's before and after.
- **How much they struggle depends on what a poll costs** (compute ms and `dbMs`). A
  cheap lookup polled 4× may only make the instances busier, not fail. That's an honest
  result. `dbMs` stays realistic: never raise it to make a polling design fail
  (`brief-format.md`). If a twist still doesn't show on the load page after this, record
  it rather than tune it (open question 3).

## Tests (written first)

- **`src/lib/simulation.test.ts`:** `polledFeatures` across these cases:
  - SSE out to a client;
  - SSE drawn backwards;
  - Web Push;
  - a WebSocket to a client, and one through a load balancer;
  - an unplaced feature;
  - no `pollingRpm`.
  
  The engine's throughput detail is unchanged.
- **`src/lib/loadsim/model.test.ts`:**
  - a polled feature sends `pollingRpm / targetRpm` times its requests, and other
    features' counts are unchanged;
  - pushing restores the plain total;
  - conservation (served + failed = requests) with polling;
  - unplaced polled features fail at their own rate.
- **`src/lib/loadsim/graph.test.ts`:** the "isn't simulated yet" entry is gone for
  polling and stays for files; the polling note's text.
- **Every fixture** (`tests/challenges.test.ts` or a new loop): the load model's polled
  features equal the ones the engine names in its throughput detail.
- **`tests/loadsim-pilots.test.ts`:** the unchanged baseline still holds (B).
- **New pilot expectations:** for each changed fixture, the polled design's peak
  compute utilisation, or its p95, is above the pushed design's. For
  `course-registration`'s twist, `twist-bad-polling` against `twist-good`, under the twist's
  scenario.
- The stress invariants and the conservation tests run unchanged.

## Out of scope

- File requests (`fileRpm`): the same "isn't simulated yet" gap, but a different route
  (CDN or static hosting); a step of its own.
- How a push itself loads the server: open SSE connections and memory per connection.
- Any engine behaviour change; A is a refactor only.
- New brief fields, or changes to any brief's numbers.

## Verification

- **Before:** save `PROBE=1` and `LOADSIM_PROBE=1` output.
- **After:**
  - the engine probe is byte-identical;
  - the load probe changes only for the polled fixtures, with before and after recorded
    here;
  - `npm test`, `tsc`, lint and build are clean;
  - `npm run test:browser` passes.
- **Browser:**
  - `/simulate` for `club-auction/bad-polling` against `good`: the note, the higher
    request count, and busier instances;
  - the same for `course-registration`'s twist, in stage 2.
- **Docs:**
  - `docs/challenges/brief-format.md`: drop the "doesn't simulate polling" caveat, and
    say how polling shows on the load page;
  - `SPEC-brief-twist.md` and `tasks/brief-twist/todo.md` (T7): the gap is closed, if it
    is;
  - `HANDOVER.md`.

## Results (2026-11-25)

- **Where the rule lives.** `polledFeatures` and `pushesToClients` are in a new module,
  `src/lib/polling.ts`, not in `simulation.ts` as A said. The load page never imports
  the engine (it would add the engine to `/simulate`'s bundle), so both import the small
  module instead. The engine probe is byte-identical.
- **Tests:**
  - `src/lib/polling.test.ts` (the rule);
  - `model.test.ts`: request counts, conservation, the note, unplaced features, files
    still listed, the engine and model agreeing on every fixture, and the four pilots;
  - `graph.test.ts`: the not-simulated test now covers files only, and checks
    `graph.polled`.
  
  The 30-design unchanged baseline holds, since none of those designs polls.
  `npm test`: 2,169 passed, 32 skipped. `tsc`, lint and build are clean, and `npm run test:browser` passes 27 of 27.
- **Load probe.** Only the seven polled fixtures changed:

| Fixture | Requests | Busiest compute | Served | p50 / p95 |
|---|---|---|---|---|
| `chat-app/bad-http-polling` | 24,000 → 54,000 | 17.9% → 35.7% | 100% | 69.3 / 85.3 → 72.1 / 87.9 ms |
| `club-auction/bad-polling` | 24,000 → 60,000 | 16.1% → 26.8% | 100% | 45.5 / 65.5 → 45.8 / 64.8 ms |
| `shuttle-tracker/bad-polling`, `bad-sse-wrong-direction` | 26,400 → 80,400 | 6.6% → 14.6% | 100% | 59.1 / 74.1 → 59.2 / 64.2 ms |
| `course-registration` (twist) `twist-bad-polling`, `twist-bad-push-backwards` | 100,000 → 217,391 | 73.8% → 108.7%, saturated at 0:00 | 96.7% (7,082 failed) | 55.1 / 81.2 → 76.5 / 4,973.6 ms |
| `course-registration` (twist) `twist-bad-more-instances` | 100,000 → 217,391 | 36.9% → 54.3% | 100% | 54.3 / 77.3 → 49.4 / 64.3 ms |

- **Open question 3.** Only `course-registration`'s twist fails requests. In the other
  three briefs, the polled design is only busier: each poll is a cheap read, and the
  instances have plenty of headroom. As agreed, that's recorded, not tuned.
- **p95 can drop.** In `club-auction`, `shuttle-tracker` and `twist-bad-more-instances`,
  p95 falls slightly, because many cheap polls pull the distribution down. Busy and
  served are the figures that show the cost, which is why the pilots compare peak
  compute.
- **Browser** (dev server): `course-registration`'s `twist-bad-polling` in stage 2 on
  `/simulate`.
  - Requests field 100,000; load balancer 217,391.
  - Served 210,310 (96.7%), failed 7,082.
  - "Registration API 1 saturated at 0:00".
  - The note: "Enrolment result isn't pushed to clients, so they poll: 2,400 req/min
    instead of 240, adding 117,391 requests to the 100,000."
  - No polling entry under "Not simulated yet", and no console errors.

## Open questions

1. **Add polling requests on top, or split the same total?** Splitting the scenario's
   requests across features by polling rate would make the other features lighter in a
   polled design, which is wrong. **Recommend on top (B):** the Requests field keeps its
   meaning, and the note says how many polling added.
2. **Which branch?** `feat/brief-twist` isn't merged into `main` yet, and this work needs
   its course-registration fixtures to check the twist. **Recommend branching from
   `feat/brief-twist`** and merging that first (or both together). The other way is to
   wait for the merge, then branch from `main`.
3. **If a polled design still doesn't struggle visibly** (cheap polls, plenty of headroom),
   do we change anything? **Recommend no:** record it. Calibrating briefs so polling
   hurts on the load page would be a brief change, with its own reasons.
