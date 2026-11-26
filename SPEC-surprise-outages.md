# Spec: surprise outages on the load page (`surprise-outages`)

Status: **approved** (2026-11-26) with every open question's recommendation: two questions,
a kind first then a node, off for the rest of the run, the summary and table hidden until
the answer, and the questions at the end of playback (or with Answer now).

This is the second half of the order agreed after the "cheap reps" review
([HANDOFF-practice-reps.md](HANDOFF-practice-reps.md), idea 3), after the twist
([SPEC-brief-twist.md](SPEC-brief-twist.md), [SPEC-brief-twist-rollout.md](SPEC-brief-twist-rollout.md)).
It builds on switching components off ([SPEC-loadsim-failures.md](SPEC-loadsim-failures.md))
and the cascade notes ([SPEC-loadsim-cascades.md](SPEC-loadsim-cascades.md)). Branch:
`feat/surprise-outages`, from `main` (`dfb3707`).

## Objective

The review's second gap: **students choose their own failures.** Every outage on `/simulate`
is one the student switches off, so they always know what broke and when. The page
never asks the question an on-call engineer gets: "something's wrong, work out what."

With this module, the student can ask for a **surprise outage**:
- the page switches off one component at a random moment, without saying which or when;
- playback looks the way monitoring would: the component stops reporting, requests fail
  where they fail, and the rest of the design reacts;
- the student watches, then answers two questions: **what went down**, and **what did
  that do** to the rest of the design;
- only then does the page show the outage: the grey gauge, the outage note, the summary,
  and whether they were right.

The model doesn't change. Once it's picked, a surprise is an ordinary outage
(`{ nodeId, offAt, onAt }`), so the same design, load and outage still give the same run.
Only the pick is random.

## Change

### A. Picking the outage (`src/lib/loadsim/surprise.ts`, new)

`pickSurprise(nodes, run, random)` returns an `Outage`, or null when nothing can be
switched off. `random` is a `() => number` in [0, 1); the page passes `Math.random`, and
the tests pass a seeded one.
- **Which component** (open question 2): first a kind, chosen evenly from the kinds in the
  design that can be switched off (compute instance, database, cache, task worker), then a
  node of that kind, chosen evenly. A design with four instances and one cache has its cache
  go down as often as an instance.
- **When:** a step chosen evenly between 10% and 60% of the scenario's window, so there's
  normal traffic to compare with before it, and time to watch what happens after.
- **For how long** (open question 3): for the rest of the run (`onAt: null`). There's one
  story to read, with no warm-up or failback mixed in.

`surpriseOutcomes(outage, summary, node)` gives the two answers to "what did that do?",
and says which one is true for this run. The true one comes from the outage's
`OutageSummary`, the same numbers its note uses:

| What went down | The two answers | True when |
|---|---|---|
| An instance behind a load balancer | "The rest of the pool took its share and coped." / "The rest of the pool took its share, but couldn't cope, and requests timed out." | Couldn't cope: `failedElsewhere ≥ 0.5` |
| An instance on its own (or nothing to take over) | "Its requests failed until the end." / "Another instance took its requests." | Always the first |
| A database with a replica | "Reads carried on; writes failed until a replica took over." / "Everything that needed the database failed." | Always the first |
| A database with one copy | the same two | Always the second |
| A cache | "Every read went to the database, which coped." / "Every read went to the database, which couldn't cope, and requests timed out." | Couldn't cope: `failedElsewhere ≥ 0.5` |
| A task worker | "Jobs waited on the queue; none were lost." / "The jobs on its queue were lost." | Always the first |

The second answer is offered for whatever the student named in the first. The wrong
option in each pair is a real misconception: that a lone instance fails over, that one
copy of a database survives, that a dead worker loses jobs.

### B. The page

**Starting one.**
- A **Surprise outage** section in the side panel, under the scenario, with a sentence
  ("Something will go down at a random moment. Watch, then say what it was.") and a
  **Start a surprise outage** button.
- Pressing it clears any outages, picks a surprise, and plays from 0:00.
- With nothing to switch off, the button is disabled, and the sentence says why.
- Changing the scenario cancels the surprise, as it clears outages today.

**While it's hidden**, everything that would name the outage waits:
- **The node that's off** shows its gauge as the model has it, not the off state: "No
  traffic · 833 failed" rather than "Off since 2:00", and no grey band. Red dots still end
  where requests fail. That's the evidence, as a dead machine looks on a dashboard.
- **The power buttons are hidden**, so nothing else goes off in the middle of the puzzle.
- **The Outages list is hidden.**
- **The summary and the table under the canvas are hidden** (open question 4). Both are
  worked out for the whole run up front, so they'd give away the outage, its note, and the
  "Failed while off" column. In their place: "The summary appears once you've said what
  went down."
- **No outage announcement** for screen readers. The first-saturation announcement stays,
  since a saturated gauge is evidence anyone can see.
- Seeking and the speed buttons work as usual, so the student can go back and compare the
  moments before and after.

**The questions** (open question 1):
- They open when playback reaches the end, or earlier with **Answer now**.
- "**What went down?**": a radio group of every component that can be switched off, by
  label.
- "**What did that do?**": the two answers for the kind they picked, in a fixed order.
- **Check** marks both. "**Show me**" reveals the outage without marking.
- Keyboard reachable. Announced when they open: "Playback finished. What went down?"

**After answering:**
- A result card: "You said Registration DB. It was Registration cache." with a tick or a
  cross on each answer, then the outage note, for example "Registration cache was off from
  2:00. Every read went to Registration DB, which peaked at 129% busy; 4,217 requests timed
  out there."
- The second answer is only marked when the first is right. Otherwise the card says what
  really happened.
- The surprise becomes an ordinary outage: the node shows "Off since 2:00", the Outages
  list shows it with "(surprise)", the summary and table appear, and the power buttons
  come back. **Watch again** plays from 0:00 with the outage shown.
- **Another surprise** starts a new one.

Nothing is saved or counted across visits (gap 5 in the review is separate).

### C. Briefs

No change. A surprise works on any design, in a challenge or the sandbox.

## Expectations (checked by tests)

These use a fixed outage, not the random pick, under each brief's default load:

| Fixture and outage | The true answer to "what did that do?" |
|---|---|
| `link-shortener/good`, `api-1` at 2:00 (in the spike) | The pool couldn't cope (the N+1 lesson: `api-2` peaks at 130%) |
| `link-shortener/good`, `api-1` at 6:40 (after it) | The pool coped |
| `link-shortener/bad-no-load-balancer`, `api-2` at 2:00 | Its requests failed until the end |
| `link-shortener/good`, `db` at 2:00 | Reads carried on, writes failed until the replica took over |
| `link-shortener/bad-single-db-replica`, `db` at 2:00 | Everything that needed the database failed |
| `course-registration/good`, `cache` at 2:00 | The database couldn't cope |
| `lab-autograder/good`, the sandbox workers at 40:00 | Jobs waited; none were lost |

## Tests (written first)

- **`surprise.test.ts`:**
  - with a seeded `random`, the same pick every time;
  - kind first: over many seeds, a design with four instances and one cache picks the cache
    about half the time;
  - `offAt` is on a step, between 10% and 60% of the window, and `onAt` is null;
  - null when nothing can be switched off, and never a client, balancer, queue, CDN or
    external API;
  - `surpriseOutcomes` for each row of the outcome table, and the expectations above.
- **Page (`surprise-panel.test.tsx`, plus the existing page tests):**
  - while hidden: no "Off since", no grey band, no power buttons, no Outages list, no
    summary or table, and no outage announcement;
  - the questions open at the end of playback, and with Answer now;
  - Check marks right and wrong, and the second answer only after a right first one;
  - Show me reveals without marking;
  - after the reveal, the outage shows as an ordinary one with "(surprise)";
  - a scenario change cancels the surprise;
  - the disabled button and its reason;
  - the announcement when the questions open.
- **Browser (one Playwright test):** `link-shortener/good` with `Math.random` stubbed through
  `page.addInitScript`, so the surprise is `api-1` at a known time. It plays, answers, and
  checks the result card and the "Off since" gauge. There's no test hook in the app.

## Boundaries

- **Unchanged:** the load model, `outages.ts`, the engine, the rules, the fixtures and the
  editor. A run with no surprise is exactly as today.
- **Not in this module:**
  - more than one surprise at a time, or a component that comes back;
  - picking an answer by clicking a node on the canvas;
  - saving or counting results;
  - a brief choosing its own surprise;
  - partial failures (slow, not dead), and managed services going down.

## Success criteria

- The expectations hold, and every existing test still passes.
- Starting a surprise runs the model once, like a switch-off (55–90 ms for the pilots).
- All tests, `tsc`, lint, `next build` and the browser suite pass. Lighthouse on `/simulate`
  stays at 100 for accessibility with the questions open.
- By hand in the browser: a surprise on `course-registration/good` that hits the cache shows
  the database saturating while the cache reads "No traffic". Naming the cache and
  "couldn't cope" gets two ticks.

## Build

One branch, one commit per task, each with tests green:
1. `surprise.ts` and its tests (the pick and the outcomes, the expectations table).
2. Hiding: a `hidden` flag through the canvas and nodes, and the panel hiding the summary,
   table and Outages list.
3. The Surprise outage section, the questions and the result card.
4. The browser test, README ("Switching things off" gains a paragraph), `HANDOVER.md`, and
   the final checks.

## Open questions

1. **Two questions, or one?**
   - **Recommended: two.** "What went down?" alone is often easy, because the dead component
     reads "No traffic". "What did that do?" makes the student read the cascade (did the
     survivor cope? did the database have a replica?), and that's the lesson.
   - The alternative is only "what went down?", which is simpler but turns into spotting
     the idle gauge.
2. **How the component is picked.**
   - **Recommended: a kind first, then a node of it**, so caches, databases and workers come
     up as often as instances, whatever the count.
   - The alternative is any node evenly. That's mostly instances in most designs, and those
     teach one lesson.
3. **Does it come back?**
   - **Recommended: no, it's off for the rest of the run.** One story to read.
   - The alternative is a random return, which adds the cache warm-up and failback, but
     makes "what did that do?" harder to answer in a sentence.
4. **The summary and table while hidden.**
   - **Recommended: hide both until the student answers.** They're worked out for the whole
     run, so they'd give the outage away.
   - The alternative is to show them with the outage parts taken out (the note, the "Failed
     while off" column, the "while it was off" failure text). The student gets more
     evidence, but it's more work, and the table's per-component failures nearly name it
     anyway.
5. **When the questions open.**
   - **Recommended: at the end of playback, or earlier with Answer now.** Every outcome is
     worked out over the whole run, so a student who watches it all can answer fairly.
   - The alternative is an "alert" that pauses playback a minute or two after the outage.
     It's closer to being on call, but it gives away when, and a pool that copes at first
     may saturate later in a spike.

## Results (2026-11-26)

Built on `feat/surprise-outages` in four commits, one per task in Build.

- **Expectations:** all seven rows of the table hold, under each brief's default load (`surprise.test.ts`).
- **Changed from the draft:**
  - the browser test fixes `Math.random` inside the page for the one click that starts the surprise, rather than with `page.addInitScript`, so nothing else on the page sees a fixed random;
  - the hidden summary and table aren't replaced by anything in the table's place under the canvas. The panel's line covers both.
- **By hand** (dev server, `course-registration/good`):
  - with the cache off at 2:00, the cache read "No traffic", the database "Saturated", and both API instances "Waiting for a database connection";
  - naming the cache and "couldn't cope" got two ticks and the note "Section cache was off from 2:00. Every read went to Registration DB, which peaked at 103% busy; 5,570 requests timed out there.";
  - Another surprise, then Answer now, then Show me revealed the seat allocator off at 11:36, with the queue at 4,200 waiting and no job lost.
- **Checks:**
  - 2,738 tests pass (27 new), 32 skipped;
  - `tsc`, lint and `next build` are clean;
  - the new browser test passes;
  - Lighthouse on `/simulate` with both questions open (production build) scores 100 for accessibility, best practices and SEO;
  - the production page logs no console errors or warnings.
- **Not caused by this module:** in the browser suite, `layout.spec.ts`'s "moving a node after a tidy takes Undo tidy away" failed 3 out of 3 times on `main` too, after passing once there. The drag doesn't register, so "Undo tidy" stays. The other 27 browser tests pass.
- **Noticed for later:**
  - the first-saturation announcement ("Registration DB saturated at 2:00") still plays while a surprise is hidden, as the spec allows. It gives away when, but not what;
  - a worker outage serves 100% of requests, so the only clues are the queue growing and the worker reading "No traffic".
