# Spec: twists for the other 14 briefs

Status: **approved** (2026-11-26) with every open question's recommendation: the three
rule-only twists stay, budgets rise by what the intended change costs, `textbook-price-watch`
falls back to `site-on-cdn` if the functions serve the files anyway, and one merge at the end.

**Built** (2026-11-26): all 14 twists on `feat/brief-twist-rollout`, one commit each. Numbers,
deviations and findings are in [tasks/brief-twist-rollout/todo.md](tasks/brief-twist-rollout/todo.md).
Deviations from the tables below:
- the textbook price watch didn't need its fallback rule, because the functions can't serve
  the files;
- several polling and file rates were raised so that the biggest cache the budget allows
  can't pass the twist;
- the link checker's page saves were lowered from 300 to 60 a minute;
- `twist-bad` names and counts differ where a planned one wasn't a single wrong way to
  adapt.

Module id `brief-twist-rollout`. Branch `feat/brief-twist-rollout`, from `main` (`23cf4ef`).
It follows [SPEC-brief-twist.md](SPEC-brief-twist.md), which built the twist and two pilots
(`link-shortener`, `course-registration`), and the load page's polling
([SPEC-loadsim-polling.md](SPEC-loadsim-polling.md)).

## Objective

Every brief gets the second stage the pilots have: once the design passes, the client
comes back with a change and the student has to adapt their design. The format, the
store, the panels, the design files and the load page are done. This module only adds
YAML: a `twist` block in each `brief.yaml` and its fixtures.

Each twist follows the rules in G of the twist spec:
- `good.yaml` fails the twist;
- `twist-good.yaml` is `good.yaml` plus the one intended change, and passes;
- at least two `twist-bad-*.yaml`, each one wrong way to adapt, and each is caught;
- the latency target is within 3× of `twist-good`'s estimate;
- `LOADSIM_PROBE` shows `good.yaml` struggling under the twist's load wherever it fails
  the engine. The numbers go in the task notes.

## How the twists were chosen

The engine can tell five things apart, so each twist turns on one of them:

| Mechanism | Brief field | What fails without the change | The change |
|---|---|---|---|
| Slow work | `backgroundWorkMs` | Latency | A queue that a task worker reads |
| Polling | `pollingRpm` | Throughput | Push over SSE, a WebSocket or Web Push |
| Files | `fileRpm` | Throughput | Files from a store, through a CDN |
| Writes | `writeRpm` | Write capacity | Shards, and batching through a queue |
| A new edge | a rule | The rule | Whatever the rule names |

These were the rules for picking:
- **The change is new to the brief.** A twist doesn't ask for something the base design
  already has. For example, the chat app already pushes, so its twist isn't about
  polling.
- **The client asks for it.** Where the brief's Out of scope list has an item the client
  could plausibly reverse, the twist reverses it, as the link shortener's did. Several
  briefs' reflection questions already point at their twist.
- **More instances don't fix it.** A bigger server or extra instances doesn't fix any
  twist, so that's the first `twist-bad` for most briefs.
- **Mechanisms are spread out.** Counting the pilots: slow work 5, polling 4, files 2,
  writes 2, rule only 3.

Numbers are set with the probes during the build, as for the pilots. The ones below are
starting points. Where a twist needs the budget raised, it's raised by what the intended
change costs, plus a little, so that the cost check catches overbuilding but not the
change itself.

## The twists

### Slow work → a queue and a worker

| Brief | Twist | The change | Why `good.yaml` fails | Wrong ways (`twist-bad`) |
|---|---|---|---|---|
| `campus-food-guide` | **Reviews get checked.** Review moderation is reversed: the students' union wants every review checked by the university's moderation service before it appears, and that takes about 1.5 s. A new rule, `moderation-from-worker` (task_worker → external_api). | Post review queues the check; a worker calls the service and saves the review. | Latency: Post review waits 1.5 s inline. | Bigger servers; the API calls the moderation service itself; a queue with no worker. |
| `course-assistant` | **Ask about my own notes.** Uploading documents is reversed: students upload their own lecture notes (PDF), and the assistant answers from them too. Reading and indexing a PDF through the model provider takes about 20 s. A new requirement, `upload-notes`. Rules: `notes-in-storage` (compute → object_storage) and `indexing-from-worker` (task_worker → external_api). | The PDF goes to object storage; a worker indexes it from a queue. | Latency: the upload waits 20 s inline, and there's no object storage. | Indexing in the request; notes stored in the database; a worker that never reaches the model API. |
| `file-storage` | **Similarity check on every submission.** Plagiarism checking is reversed: every upload is sent to the university's similarity service, which takes about 5 s. A new rule, `similarity-from-worker` (task_worker → external_api). | The upload is stored and queued; a worker sends it to the service and saves the report. | Latency: Upload submission waits 5 s inline. | More instances; the API calls the service itself; only one of the two instances queues the work (the pool rule). |
| `printing-credits` | **A receipt for every top-up.** The finance office wants a PDF receipt emailed for each confirmed payment, which takes about 2.5 s. The provider gives up on a webhook that takes over a second and sends it again, which is reflection question 2 made real. A new rule, `receipts-from-worker` (task_worker → external_api, the email service). | The webhook records the payment and queues the receipt, then answers at once. A worker makes and sends the receipt. | Latency: Confirm payment waits 2.5 s inline. | Bigger servers; a queue with no worker; the receipt sent from the API. |

### Polling → push

| Brief | Twist | The change | Why `good.yaml` fails | Wrong ways |
|---|---|---|---|---|
| `club-photo-wall` | **The wall on the big screen.** At the ball, societies put the wall on the projector, and everyone at the event keeps refreshing it to see new photos arrive. Browse wall gains a `pollingRpm`. | Push new photos to the wall over SSE from both instances. | Throughput: the wall is polled. | More instances (over budget); SSE drawn from client to server (warns, and is still polled); SSE from one instance only. |
| `lab-autograder` | **See your score appear.** Students keep refreshing the result page while their code is graded (reflection question 3 already asks about this). The course wants the score to appear the moment it's ready. View result gains a `pollingRpm`. | SSE from both instances to the students' machines. | Throughput: the results are polled. | More instances; push drawn backwards; Web Push from the workers only (the result page still polls). |
| `lab-monitor` | **Dashboards on the wall.** Each lab's office now keeps its dashboard open on a wall screen all day, refreshing every few seconds. View dashboard gains a `pollingRpm`. | SSE from both instances to the technicians' screens. | Throughput: the dashboards are polled. | More instances; a bigger cache; push drawn backwards. |

### Files → a store behind a CDN

| Brief | Twist | The change | Why `good.yaml` fails | Wrong ways |
|---|---|---|---|---|
| `chat-app` | **Share a file.** File attachments are reversed: students share images and PDFs, up to 10 MB, in their rooms. A new requirement, `share-file`; Load history gains a `fileRpm`, since opening a room loads its images. A new rule, `attachments-uploaded-direct` (client → object_storage). | Phones upload straight to object storage; rooms load files through a CDN in front of it. | Throughput: the servers serve every file. | Files in the database; object storage with no CDN; uploads through the API. |
| `textbook-price-watch` | **On every course page.** The students' union links the price watch from every course page, so it becomes a web site with book covers, opened from browsers as well as the app. Price history gains a `fileRpm`. | The site's files go to static hosting behind a CDN. | Throughput: the functions serve the files. **To confirm with the probe:** functions may have the capacity anyway. If so, the fallback is a rule, `site-on-cdn` (cdn → static_hosting), as `campus-food-guide` has. | Files from the functions; static hosting with no CDN. |

### Writes → shards and batching

| Brief | Twist | The change | Why `good.yaml` fails | Wrong ways |
|---|---|---|---|---|
| `notification-system` | **Did they see it?** Read tracking is reversed: after the snow-closure alert, staff want to know how many students opened it. Every phone reports when an alert is opened, thousands within minutes. A new requirement, `alert-opened`, with a `writeRpm`. | Opens go on a queue, and workers write them in batches to a sharded database. | Write capacity: one database can't take the opens. | More replicas (they only help reads); writes straight from the API with one shard; a bigger cache. |
| `shuttle-tracker` | **Scooters too, and keep the trips.** The campus adds its 150 rental e-scooters to the map, each reporting every 5 s. The transport office wants every position kept for the semester to plan routes (reflection question 3). Report location gains a `writeRpm`, and its `targetRpm` rises. | Positions go on a queue, and workers batch-write them to a sharded database; the latest positions stay in the cache. | Write capacity, and throughput. | More replicas; more instances; positions only in the cache, so they aren't kept (a new rule, `positions-kept`: task_worker → database). |

### A new edge, caught by a rule only

The engine can't see what changes in these three, so a rule catches the missing edge.
The load page won't show `good.yaml` struggling, and the task notes will say so.

| Brief | Twist | The change | Why `good.yaml` fails | Wrong ways |
|---|---|---|---|---|
| `club-auction` | **Tell me I've been outbid.** Students want to know when they're outbid even with the app closed, so they can bid again before the end. A new requirement, `outbid-alert`, and a rule, `outbid-push` (task_worker → client, Web Push). | The bid worker sends a Web Push to the outbid student. | The rule: SSE only reaches an open app. | SSE only; Web Push from the API; push drawn backwards. |
| `course-link-checker` | **Check it when I save it.** The learning team wants a page checked as soon as a lecturer saves it, not only at night. The learning site calls the checker on every save. A new requirement, `page-saved`, and a rule, `saves-call-in` (external_api → compute or load_balancer). | The learning site calls the API through the load balancer; the API queues the page like a check. | The rule; maybe throughput too, which the probe will show. | The API polls the learning site for changes; the webhook goes straight to a worker. |
| `lecture-video-library` | **Captions.** Captions are reversed: the disability office needs captions on every recording. A speech-to-text service makes them from the audio in about the length of the recording. A new rule, `captions-from-workers` (task_worker → external_api). | The converters, or a second queue and workers, send the audio to the service and store the captions in object storage. | The rule. | The API calls the service; the captions are stored in the database. |

Each brief also gets one or two reflection questions about its change, and an Out of
scope list where an item is reversed.

## Build

- **Branch:** `feat/brief-twist-rollout`, from `main`. The order is slow work, polling,
  files, writes, then rule only. Mechanisms the pilots already proved come first.
- **One commit per brief:**
  - the twist block;
  - `twist-good.yaml` and the `twist-bad-*.yaml` fixtures;
  - `PROBE=1` and `LOADSIM_PROBE=1` for that brief, with their numbers in
    `tasks/brief-twist-rollout/todo.md`;
  - `npm test` green.
- **When a twist doesn't bite** without an engine change, that's a finding: the twist is
  reworded, as the twist spec says, and the change is recorded in the todo.
- **At the end:**
  - the full `npm test`, `tsc` and lint;
  - `npm run test:browser`;
  - one twist from each mechanism checked by hand in the browser;
  - README and `docs/challenges/brief-format.md` only where a count or an example changes;
  - `HANDOVER.md`.

## Out of scope

- Any engine, load-model or UI change. The twist feature is finished; this module only
  adds content.
- A second twist per brief.
- Changing stage 1 of any brief. Every existing fixture and probe number stays the same.

## Open questions

1. **Are three rule-only twists acceptable** (`club-auction`, `course-link-checker`,
   `lecture-video-library`)? Or should those be reworked into engine-visible ones, which
   means repeating a mechanism the brief already has?
   **Recommend accepting them.** Each is a real change for its brief, and the twist spec
   allows a rule where the engine can't see the flaw.
2. **Budgets:** raise each twist's budget by what its intended change costs, plus a
   little, as the link shortener's twist did (+$25)?
   **Recommend yes.** Otherwise a twist teaches "you can't afford it" instead of its own
   lesson.
3. **`textbook-price-watch`:** if the functions can serve the files anyway, should it fall
   back to the `site-on-cdn` rule?
   **Recommend yes**, rather than changing how the engine treats functions.
4. **Merging:** merge into `main` once, at the end, or after each mechanism group?
   **Recommend once, at the end.** All 14 commits are on one branch, and each commit
   keeps the tests green.
