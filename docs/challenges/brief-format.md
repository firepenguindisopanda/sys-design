# Writing a design challenge

A challenge is a folder under `challenges/` holding one brief and a set of fixtures:

```
challenges/<id>/
  brief.yaml            the scenario: requirements, targets, rules, questions
  fixtures/
    good.yaml           a design that should pass
    bad-<flaw>.yaml     designs that should fail, one flaw each (at least three)
    twist-good.yaml     with a twist only: a design that passes stage 2
    twist-bad-<flaw>.yaml   with a twist only: wrong ways to adapt (at least two)
```

`npm test` loads every challenge, validates it, and runs every fixture through the
simulator's verification engine (`runVerification`) plus the brief's own rules. A typo in
a kind, protocol, id or field fails the run with the file and field, for example:

```
challenges/chat-app/brief.yaml: rules[2].to: unknown kind "databse"
```

The four existing briefs are working examples. `link-shortener` is the simplest to copy.

## brief.yaml

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | Lowercase kebab-case; must match the folder name |
| `title` | yes | Short name shown to students |
| `tagline` | yes | One line describing the system |
| `source` | yes | Where the scenario came from. Always fill this in |
| `summary` | yes | The scenario: who uses it, the journeys, and "the hard part" |
| `outOfScope` | no | List of things the student should not design |
| `functionalRequirements` | yes | At least one; see below |
| `nfr` | yes | Targets the design is checked against; see below |
| `rules` | no | Scenario-specific checks; see below |
| `reflection` | no | Questions for the student. Shown, never graded |
| `load` | no | The load page's scenario; see below |
| `twist` | no | A change the client asks for once the design passes: stage 2; see below |

### functionalRequirements

Each requirement becomes one feature block the student places on compute.

```yaml
functionalRequirements:
  - id: redirect                 # kebab-case, unique in the brief
    text: Anyone opening a short link is redirected to its long URL.
    feature:
      name: Redirect
      description: Look up the code and answer with an HTTP redirect.   # optional
      resources: { memoryGb: 1, vcpus: 1, storageGb: 1 }  # what the feature needs on its node;
                                 # storageGb > 0 also means "keeps data" (see topo-data-store),
                                 # so set it to 0 for a stateless feature
      targetRpm: 1200            # peak requests per minute
      computeMsPerRequest: 10    # CPU time per request; drives the throughput estimate
```

Four optional fields describe what the scenario needs, so the engine can charge for a
shortcut:

```yaml
    feature:
      ...
      backgroundWorkMs: 3000     # slow work this request starts (running tests, transcoding,
                                 # sending to thousands of phones)
      pollingRpm: 2400           # requests per minute if clients poll for updates instead
                                 # of being pushed to
      fileRpm: 3000              # file requests per minute this feature has clients make
                                 # (pages, scripts, video segments)
      writeRpm: 1500             # requests per minute of this feature that write to the
                                 # database
```

- **`backgroundWorkMs`:** the work is **inline** unless the compute node the feature is
  placed on has an edge to a message queue, and that queue has an edge to a task worker.
  Inline work is added to the latency estimate (the largest one, if several features have
  it), and `nfr-latency` names the feature. Pick a value that matches the brief's story
  ("takes seconds" → 3000, "takes minutes" → 60000). It only needs to be well above the
  latency target.
- **`pollingRpm`:** the feature is **polled** unless its compute node has an SSE or Web Push
  edge to a client, or a WebSocket edge with a client, directly or through a load balancer
  that has one. A polled feature counts `pollingRpm` instead of `targetRpm` in the
  throughput target, and `nfr-throughput` names it. Work it out from the scenario: for
  example, 300 phones asking every 5 seconds is 3600 req/min. Check that the polling
  design's capacity falls short of the new target. On the load page, a polled feature
  sends `pollingRpm / targetRpm` times its requests, on top of the scenario's
  `requests`, and a note says how many polling added (`SPEC-loadsim-polling.md`). How
  much that hurts depends on what each poll costs, so a cheap lookup may only make the
  instances busier.
- **`fileRpm`:** the servers serve the files unless some client has an edge to static
  hosting, or to a CDN that has an edge to static hosting or object storage. This is
  checked once for the whole design. A CDN in front of the API or a database doesn't
  count, and neither does a client edge straight to object storage: that's how a direct
  upload is drawn, so draw downloads from storage through a CDN. When the servers serve
  the files, each feature's `fileRpm` is added to the throughput target on top of its
  `targetRpm`, and `nfr-throughput` names it. Work it out from the scenario: for example,
  300 students each fetching a video segment every 6 seconds is 3000 req/min. Clients
  fetching straight from static hosting, with no CDN, aren't charged. Leave that to the
  `topo-cdn` warning and brief rules.
- **`writeRpm`:** adds the `nfr-write-throughput` check, which compares the sum of placed
  features' `writeRpm` with what the databases on a request path can write: about 400
  req/min per shard, 15 % more with a connected queue and task worker. Replicas and caches
  don't help, because they only serve reads; overall `nfr-throughput` is unchanged. Only
  mark writes when they are the load the brief is about (every reading, every bid), and
  give the good design enough shards.

Students see the fields a brief sets on the feature card, read-only, as "Slow work", "If
polled", "Files" and "Writes"; in the sandbox anyone can set them there. All four are
numbers ≥ 1;
leave them out when they don't apply. Brief rules should still
require the queue, worker, push or CDN edge, because the engine only checks timing and
load.

### nfr

```yaml
nfr:
  maxLatencyMs: 70          # time to answer a request must be at most this
  minThroughputRpm: 1300    # capacity must reach max(this, sum of targetRpm; see pollingRpm and fileRpm)
  minAvailabilityPct: 99.9  # 0 to 100
  maxMonthlyCostUsd: 275    # optional; leave out for no budget
```

Use **course-scale** numbers. The engine is a teaching heuristic: a database is worth
about 400 req/min per shard, so real-world figures (100k req/s) fail every design.
Calibrate against your good design (see "Calibrating" below).

### rules

Rules check things the generic engine can't know about the scenario. Each rule has an
`id` (kebab-case, unique, and not starting with `placement-`, `topo-` or `nfr-`, which
belong to the engine), a `title` (a short phrase in sentence case, at most about 40
characters, shown to students as the name of the verification row), a `severity`
(`fail` or `warn`) and a `why` sentence the student sees when the rule isn't met.

Students meet a failing **required** rule (a component rule, or an edge rule with
`mode: required`) as a hint they open in steps:
- after a run, only a count ("2 scenario checks not met yet");
- then the `title`;
- then the `why`;
- then the fix the engine writes ("Needs a … connection").

So write a `title` that makes sense on its own, and a `why` that explains the problem
before it names the answer. A **forbidden** rule's violation shows in full at once, since
it points at an edge the student drew. Passing rules show their title.

**Component rule:** at least `min` nodes of a kind, each meeting `minConfig`.

```yaml
- id: db-replicas
  title: Replicated database
  type: component
  kind: database          # a kind or a group
  min: 1                  # optional, default 1
  minConfig: { replicas: 2 }   # optional; numeric config fields, compared with >=
  severity: fail
  why: One database copy is a single point of failure.
```

**Edge rule:** a connection that must exist (`required`) or must not (`forbidden`).

```yaml
- id: realtime-websocket
  title: Clients connect over WebSocket
  type: edge
  mode: required          # required | forbidden
  from: client            # a kind, a group, or a list of them
  to: [compute, load_balancer]
  protocols: [websocket]  # optional; any protocol if left out
  severity: fail
  why: Messages must be pushed to clients as they arrive.
```

- Rules look at **single edges**, not paths. If the real path runs through a load
  balancer, list it as an allowed endpoint, as above.
- Draw a webhook (an outside service calling your server back) as an edge from the
  `external_api` to compute or a load balancer. Latency treats it as a separate request,
  not part of the student's. Draw two-way edges with an external API from your server.
- `websocket` and `webrtc` are two-way, so they match in either direction. Every other
  protocol matches only in the direction it was drawn.
- `minConfig` can only check numbers. String settings such as a queue's `mode` can't be
  checked; check the connections that setting implies instead.

**Kinds:** `mobile`, `desktop`, `iot`, `vm`, `paas`, `functions`, `edge`, `database`,
`cache`, `object_storage`, `message_queue`, `task_worker`, `load_balancer`,
`static_hosting`, `cdn`, `external_api`.

**Groups:** `client` (mobile, desktop, iot) and `compute` (vm, paas, functions, edge).

**Protocols:** `http`, `websocket`, `sse`, `web_push`, `db`, `webrtc`.

### load (optional)

The default scenario for the **load simulation** page (`/simulate`, see
`SPEC-dataflow-sim.md`). Students can change the requests, window and shape there, but not
the per-feature figures. Only the load simulation reads this block: the engine and the
rules never do, so adding it changes no verification result.

```yaml
load:
  requests: 100000        # 1,000 to 1,000,000; default 100,000
  windowSeconds: 1200     # 60 to 3,600; default 1,200 (20 minutes)
  shape: spike            # steady | ramp | spike; default spike
  features:               # by requirement id; every field optional
    browse-sections: { writeShare: 0, dbMs: 25 }
    enrol: { writeShare: 1, dbMs: 8 }
    view-timetable: { writeShare: 0, dbMs: 5 }
```

This is `course-registration`'s block. Its section list is a join that counts the seats
left, so it's heavy (25 ms). The link shortener's redirect is a key lookup (3 ms), so a
missing cache there makes the database about 4× busier without anything failing.

Every brief has a block. Without one, the page sends the generic default (100,000
requests in a spike), which is several times what most briefs describe, so their
reference designs would look broken. Choose the scenario from the brief's story
(`SPEC-brief-load-rollout.md`):
- **The stretch:** the busiest 20 minutes of the story, for example the lunch rush, the
  last 20 minutes before a deadline, or the morning the campus closes for snow.
- **The rate:** on average, the sum of the features' `targetRpm`, which is what the
  engine sizes designs for. That's `requests = sum × windowSeconds ÷ 60`. Go above it
  only where the story describes a bigger rush (`link-shortener` and
  `course-registration` do), and say so in the comment.
- **The shape:** `spike` for a rush, `steady` for constant traffic (readings, location
  updates, an evening of revision), `ramp` for a deadline.
- **A comment** above the block says who sends what and when, and one above each feature
  says why its query costs what it does.
- **The reference design** should serve at least 99.9%, answer its slowest 5% in under
  1,000 ms, saturate no compute instance or database, and empty every queue before the
  end. The tests in `tests/loadsim-briefs.test.ts` check this for each brief. If its
  workers can't keep up at the work's realistic time, give the reference design more
  workers within its budget, rather than shortening the work. Each worker slot costs
  $3 a month; `lecture-video-library/good` runs 24 converters with
  `config: { concurrency: 24 }` (the default is 4).

To calibrate a block, print every fixture's load results:

```bash
LOADSIM_PROBE=1 LOADSIM_BRIEFS=<id> npx vitest run tests/loadsim-probe.test.ts --reporter=verbose
```

- **`shape`:** `steady` is an even rate; `ramp` rises evenly from zero; `spike` puts half
  the requests in the first quarter of the window, then runs at an even rate.
- **`writeShare`:** the part of the feature's requests that write (0 to 1). Writes skip the
  cache and go to the database's primary. If it's left out, it's `writeRpm / targetRpm`
  when the feature has `writeRpm`, otherwise 0.2 for a feature that stores data
  (`storageGb` above 0) and 0 for one that doesn't.
- **`dbMs`:** the database time one request costs, for its reads and writes. If it's left
  out, it's 3 ms for reads and 8 ms for writes.
- **`batch`:** how many writes a task worker groups into one database write (a whole number
  from 1 to 1,000; default 1). It applies only to the writes a worker makes after taking
  a job off a queue (`SPEC-loadsim-queues.md`), so each job's write costs `dbMs ÷ batch`.
  Writes made by the API in the request are never batched. Use it where batching is
  realistic for the data: metric readings or log lines can be grouped by tens or
  hundreds, but a seat claim or a payment is written on its own. For example, in
  `lab-monitor`:

  ```yaml
  report-metrics: { writeShare: 1, dbMs: 8, batch: 50 }
  ```
- **`slowWork`:** `cpu` or `wait` (default `wait`). It only matters for a feature with
  `backgroundWorkMs` whose compute does that work inside the request, because it doesn't
  hand the request to a queue (`SPEC-loadsim-cascades.md`):
  - `cpu` (running tests, transcoding, making thumbnails) costs that much CPU at the
    instance, like `computeMsPerRequest`, and holds one of its 80 request slots meanwhile;
  - `wait` (crawling pages, waiting on another service) costs no CPU but holds a slot for
    the whole time.

  Slow work that a queue's workers do is unaffected. For example, in `lab-autograder`:

  ```yaml
  submit-solution: { writeShare: 1, dbMs: 8, slowWork: cpu }
  ```
- **`apiMs`:** how long an external API call made in the request takes, in ms (1 to
  60,000; no default). The call happens only where the feature's compute has an edge to
  an external API. It adds to the answer time and holds a slot, with no limit on the
  provider. Without `apiMs`, calls to external APIs aren't simulated. Use the provider's
  realistic time: a payment or AI call can take seconds. Leave it out where the
  feature's `backgroundWorkMs` already stands for the call (`textbook-price-watch`), so
  it isn't counted twice. For example, in `printing-credits`, where asking the provider
  for a payment page takes about 400 ms:

  ```yaml
  start-payment: { writeShare: 1, dbMs: 5, apiMs: 400 }
  ```

  The load page doesn't simulate streaming, so for a streamed answer use the time to the
  first words (`course-assistant` uses 1,000 ms), not the whole answer.
- **`slowMs`:** how long the feature's slow work really takes on the load page, in ms (1 to
  600,000; only for a feature with `backgroundWorkMs`). It defaults to `backgroundWorkMs`,
  which the engine keeps using for its latency check (`SPEC-brief-load-rollout.md`). Set
  it where the two differ: the engine's figure can stand for a whole batch of work, while
  the load page needs one job's time. It applies wherever the work runs: a queue's
  workers, or the instance itself when the request doesn't go to a queue. For example,
  in `notification-system`, one push to a phone takes about 200 ms:

  ```yaml
  fan-out: { writeShare: 0, dbMs: 8, slowMs: 200 }
  ```

  It can be longer than `backgroundWorkMs` too: `lecture-video-library` converts a
  recording in 180,000 ms, the "several minutes" its summary describes.
- **Answers over 5 s fail.** Slow work or a call that alone takes 5 s or more fails every
  such request as too slow, however quiet the system is. Jobs on a queue never do.
- **`dbMs` is always a realistic cost for that query.** A heavy query (a join over
  sections and enrolments) can cost tens of milliseconds. A key lookup costs a few. Don't
  raise it to make a bad design fail: where a flaw only costs speed, the page should show
  a busier, slower database, not a failing one.
- Requests are split across features in proportion to `targetRpm`, and evenly across
  client nodes.

### twist (optional)

A twist is the client coming back with a change after the student's design passes
(`SPEC-brief-twist.md`). Once a run passes and its results are current, the results panel
says "The client has come back with a change" and offers **Take on the change**. Taking
it is up to the student. It keeps the canvas as it is, clears the results, and turns the
brief into **stage 2**: the Brief tab says "Stage 2 of 2" and opens with a **What
changed** box, and the Requirements tab tags new and changed requirements **New** and
**Changed**. A brief has at most one twist, and every student gets the same one.

The point is a design that was right a minute ago and now isn't. So write a twist that
forces one real change to `good.yaml`, not just more of the same. `link-shortener`'s
twist, abridged:

```yaml
twist:
  title: Click counts after all
  summary: >-
    Lecturers want to know whether students opened the recording or the form, so
    click counts are back in scope ... so recording a click waits about 100 ms for the
    row. Staff also want to see the counts for their links. The department adds $25 a
    month to the budget to pay for it.
  outOfScope:
    - click analytics beyond a count per link (who clicked, when, from where)
    - custom domains
  features:
    redirect: { backgroundWorkMs: 100 }
  nfr:
    maxMonthlyCostUsd: 300
  functionalRequirements:
    - id: view-clicks
      text: A staff member sees how many times each of their links was opened.
      feature: { ... }          # as in functionalRequirements above
  rules:
    - id: clicks-stored
      ...                       # as in rules above
  load:
    features:
      view-clicks: { writeShare: 0, dbMs: 4 }
  reflection:
    - If the click worker is down for an hour, what do the counts show, and what happens to the clicks?
```

| Field | Required | How it combines with the brief |
|---|---|---|
| `title` | yes | Shown in the offer and at the top of What changed |
| `summary` | yes | What the client asked for and why. Shown in What changed |
| `outOfScope` | no | **Replaces** the brief's list, so repeat the items that still apply |
| `features` | no | Changes to existing requirements' features, by requirement id, merged field by field. `name` and `description` can't change |
| `functionalRequirements` | no | New requirements, added after the brief's. Their ids mustn't clash with the brief's |
| `nfr` | no | Targets that change; the rest stay |
| `rules` | no | New rules, added after the brief's. Their ids mustn't clash either |
| `load` | no | Merged over the brief's `load`: scenario fields replace the brief's, and each feature's entry is merged field by field. Give new requirements an entry |
| `reflection` | no | Questions added after the brief's |

A requirement counts as **Changed** when its feature or its `load` entry differs in stage
2. Unknown keys and unknown requirement ids are refused with their path, as elsewhere,
and the twist's `load` is checked against stage 2's requirements.

A twist adds a rule only for a flaw the engine can't see. `link-shortener` needs one,
because a click worker that never writes to the database looks fine to the engine.
`course-registration` needs none, because the engine already counts polling against
throughput.

**Design files.** A design exported in stage 2 has `stage: twist`, and importing it opens
stage 2. A file without `stage` loads into whichever stage is open.

## Fixtures

A fixture is a design written in a few lines, plus what should happen to it.

```yaml
description: >-
  Good design without the cache. Every redirect hits the database.
design:
  nodes:
    - { id: phone, kind: mobile, label: Student phone }     # label optional
    - { id: lb, kind: load_balancer }
    - { id: api-1, kind: paas }
    - { id: db, kind: database, config: { replicas: 2 } }   # config optional
  edges:
    - phone -> lb : http
    - lb -> api-1 : http
    - api-1 -> db : db
  placements:                 # requirement id → compute node id
    create-link: api-1
    redirect: api-1
expect:
  fails: [cache-on-read-path, nfr-throughput]
  warns: [topo-cache]
knownGap: null                # or a sentence; see below
```

- **Nodes.** `config` is merged over the component's defaults from the catalog. Only
  fields the kind already has are allowed, with the same type; nested fields merge too,
  so `config: { capacity: { vcpus: 8 } }` keeps the default memory and storage.
  Enum-like fields are checked: database `engine` (relational, document, graph,
  vector), cache `engine` (redis, memcached) and queue `mode` (queue, pubsub).
- **`purpose` and `at`** (both optional) are what the canvas shows and where: a short
  phrase replacing the catalog's purpose, and the position as `at: [x, y]` in pixels.
  Without `at` nodes are laid out on a grid of four per row. Hand-written fixtures can
  leave both out; designs exported from the canvas include them.
- **Edges.** `source -> target : protocol`, written unquoted as above. Each edge gets the
  id `source->target`, so one pair of nodes can have only one edge.
- **Placements.** Features can only be placed on compute nodes. A requirement left out
  of `placements` is unplaced, which the engine reports as a failure.
- **`stage: twist`** runs the fixture against stage 2, the brief with its twist applied.
  It's only allowed when the brief has a twist. Name these fixtures `twist-good` and
  `twist-bad-<flaw>`; the tests check that `twist-` names exactly the stage-2 fixtures.

### Fixtures for a twist

For a brief with a twist, the tests also check that the twist bites:

- **`good.yaml` must fail stage 2.** Otherwise the twist didn't ask for a change.
- **`twist-good.yaml` passes stage 2.** Write it as `good.yaml` plus the one intended
  change.
- **At least two `twist-bad-<flaw>.yaml`**, each a single wrong way to adapt (more
  instances instead of a queue, say, or the push arrow drawn backwards).
- **Calibration:** stage 2's latency target is between `twist-good`'s latency and three
  times it.

Both probes also run `good.yaml` against stage 2, as `good (twist)`, so you can see which
checks force the change. On the load page, `good.yaml` should struggle under stage 2 where
it fails the engine. For `course-registration`, a design that adds Enrolment result
without pushing it saturates both API instances and fails 7,082 requests, while
`twist-good` serves them all.

Things the 16 twists taught (`tasks/brief-twist-rollout/todo.md` has the numbers):

- **Try the cheap way out first.** The engine credits a cache's memory with throughput. So a
  polling or file twist has to ask for more than the biggest cache the budget allows can
  serve, or a bigger cache passes it. Write that cache as a `twist-bad` fixture to prove it.
- **Raise the budget only by what the change costs.** If `twist-good` fits the brief's
  budget, leave it. Otherwise raise it a little above `twist-good`, and say so in the
  summary. Then the cost check still catches the design that adds instances instead.
- **A queue takes every write on its instance.** On the load page, every write from an
  instance with a queue goes on that queue, so the twist's workers also do stage 1's
  writes. Size their concurrency with the load probe.
- **Not every twist shows on the load page.** The load page doesn't simulate files yet or
  limit writes per shard. Slow work on a rare feature doesn't move p95. Polling only
  saturates a scenario as busy as the engine's targets. Record what the load page shows;
  don't tune the twist to make it show more.

### expect

- `pass: true` means no engine check and no rule may have status `fail`. Warnings are
  allowed.
- `fails` and `warns` list engine check ids or rule ids that must have exactly that
  status. Ids you don't list aren't checked, so a bad fixture names only the checks its
  one flaw should trip.

### Engine check ids

These are the ids `runVerification` reports. Ids ending in `<node>` or `<edge>` use the
fixture's own node ids or `source->target` edge ids, e.g. `placement-overflow-api-1` or
`topo-sse-dir-phone->worker`.

| Id | Status when triggered | Meaning |
|---|---|---|
| `placement-empty` | fail | No feature blocks at all |
| `placement-unplaced` | fail | Some feature isn't placed on compute |
| `placement-overflow-<node>` | fail | Features on that node exceed its capacity |
| `placement-ok` | pass | Every feature fits |
| `topo-empty` | fail | The canvas is empty |
| `topo-present` | pass | Reports the component and connection counts |
| `topo-reachable` | pass/warn/fail | **fail** if a compute node hosting features isn't on any request path; **warn**, naming them, if other components aren't |
| `topo-db-no-compute` | warn | A database but no compute at all |
| `topo-data-store` | pass/fail | **fail** if a placed feature has `storageGb > 0` and no database or object storage is on a request path; only reported when a feature is placed |
| `topo-intermediate-<node>` | warn | A non-compute node has edges both in and out (exempt: load balancers, CDNs, queues, caches, task workers, and client devices) |
| `topo-lb` | warn | Two or more compute nodes and no connected load balancer |
| `topo-cdn` | warn | Static hosting without a connected CDN |
| `topo-cache` | warn | A database without a connected cache (`topo-cache-ok` passes otherwise) |
| `topo-queue` | pass/warn | **pass** if a queue is on a request path and has a consumer; **warn** if queues exist but none is wired up |
| `topo-api-keys-<edge>` | warn | A client-like node talks to an external API |
| `topo-client-data-<edge>` | warn | A client-side node (mobile, desktop, IoT, static hosting, CDN) is wired straight to a database or cache, either direction |
| `topo-sse-dir-<edge>` | warn | An SSE or Web Push edge isn't drawn server → client |
| `nfr-latency` | pass/fail | Estimated time to answer a client's request against `maxLatencyMs`: the longest chain of hops from a client, leaving out edges out of queues, workers and external APIs and SSE/Web Push edges (background work, callbacks and server push), plus any inline `backgroundWorkMs` |
| `nfr-throughput` | pass/fail | Estimated capacity against the throughput target: max(`minThroughputRpm`, the sum of features' `targetRpm`, using `pollingRpm` for polled features, plus `fileRpm` when the servers serve the files) |
| `nfr-write-throughput` | pass/fail | Only when a placed feature has `writeRpm`: 400 req/min per shard of each database on a request path (× 1.15 with a connected queue and task worker) against the sum of `writeRpm` |
| `nfr-availability` | pass/fail | Estimated availability against `minAvailabilityPct` |
| `nfr-cost` | pass/fail | Estimated monthly cost against `maxMonthlyCostUsd` (only if set) |

### Only connected components count

The engine gives credit (capacity, latency and availability bonuses, and passing
topology checks) only to components on a **request path**: reachable by following edges
from a client node, or, in a design with no clients, from the nodes with no incoming
edges. Edges are followed in the direction drawn; `websocket` and `webrtc` are followed
both ways. On top of that, a load balancer must forward to a compute node, and a queue
must have a consumer (an edge out of it, or a two-way edge).

So in a bad fixture, an unconnected component is a real flaw the engine scores, not a
loophole. See `src/lib/reachability.ts` and `SPEC-reachability.md`.

### knownGap

When a bad design *should* fail a check but the engine gets it wrong, write the
expectation you want anyway and set `knownGap` to one sentence saying what the engine
misses. The test then runs as an expected failure (`it.fails`): the suite stays green
and the gap is listed in the output. When the engine is fixed, that test turns red,
which tells you to delete the `knownGap` line.

Never use `knownGap` for a mistake in the fixture itself, and never leave it empty.

## Adding a brief, step by step

1. Create `challenges/<id>/brief.yaml`. Copy an existing brief and rewrite it.
2. Write `fixtures/good.yaml`, a design you would accept from a strong student.
3. Calibrate: run the probe and read the good design's estimates.

   ```bash
   PROBE=1 npx vitest run tests/probe.test.ts --reporter=verbose
   ```

   Set the NFRs so the good design passes with some headroom (around 15 to 30 percent
   on throughput and cost). Set the latency target to twice the good design's latency,
   rounded up to the next 10 ms, so a correct design with one extra hop still passes;
   `tests/calibration.test.ts` fails if it is more than three times. Change the good
   design or the targets, never the engine.
   Note that a 99.9 % availability target needs a load balancer, two compute nodes and
   a replicated database, and leaves no headroom.
4. Write at least three `bad-<flaw>.yaml` fixtures. Start each one as a copy of
   `good.yaml` and make **one** change, so it can't fail for an unrelated reason.
   Say what the flaw is in `description`.
5. Run the brief's tests: `npx vitest run -t <id>`. Fix the fixture or the rule until
   each bad fixture fails the ids it lists, or mark it `knownGap` if the engine is at fault.
6. Optionally, add a `twist`. Probe first: with the twist written, `good (twist)` must fail
   for the reason you intend. Then write `twist-good.yaml` and the `twist-bad-*` fixtures
   (see "Fixtures for a twist").
7. Run `npm test`, `npx tsc --noEmit` and `npm run lint` before committing.

## Where the code is

| File | What it does |
|---|---|
| `src/lib/challenges/types.ts` | Types for briefs, rules, fixtures and rule results |
| `src/lib/challenges/validate.ts` | Validates parsed YAML and produces typed objects |
| `src/lib/challenges/load.ts` | Reads `challenges/` from disk (Node only) |
| `src/lib/challenges/design.ts` | Turns a fixture into the nodes, edges and features the engine takes |
| `src/lib/challenges/rules.ts` | Evaluates a brief's rules |
| `src/lib/challenges/twist.ts` | `applyTwist`: the stage-2 brief for a brief with a twist |
| `src/lib/challenges/run.ts` | Runs one fixture and compares the outcome with `expect` |
| `tests/challenges.test.ts` | One test per fixture, plus one structure test per brief |
| `tests/calibration.test.ts` | Each brief's latency target is between its good design's latency and three times it |
| `tests/probe.test.ts` | Calibration aid; skipped unless `PROBE=1` |
| `src/lib/loadsim/` | The load simulation's model; reads the brief's optional `load` block |
