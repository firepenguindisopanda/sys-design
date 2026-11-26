import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { fixtureDesign } from "@/test/loadsim-designs";
import { simulateLoad } from "@/lib/loadsim/model";
import type { Outage } from "@/lib/loadsim/outages";
import { defaultScenario, featureLoads } from "@/lib/loadsim/scenario";
import { SURPRISE_ANSWERS, surpriseCandidates } from "@/lib/loadsim/surprise";
import { OutageList } from "./outage-list";
import {
  SurprisePanel,
  cantStartReason,
  concealing,
  isSurprise,
  markSurprise,
  questionsAnnouncement,
  type SurpriseChoice,
  type SurpriseState,
} from "./surprise-panel";

// SPEC-surprise-outages.md: the side panel's Surprise outage section, and marking answers.

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");

// course-registration/good with its cache off at 2:00: the database can't cope.
const built = fixtureDesign("course-registration", "good");
const cacheOff: Outage = { nodeId: "cache", offAt: 120, onAt: null };
const run = simulateLoad({
  nodes: built.nodes,
  edges: built.edges,
  features: built.features,
  scenario: defaultScenario(built.brief),
  loads: featureLoads(built.features, built.brief),
  outages: [cacheOff],
});
const label = (id: string) => built.nodes.find((n) => n.id === id)?.data.label ?? id;
const candidates = surpriseCandidates(built.nodes);
const dbId = built.nodes.find((n) => n.data.componentKind === "database")!.id;

function panel(surprise: SurpriseState | null, choice: SurpriseChoice = { nodeId: null, outcome: null }, list = candidates) {
  const noop = () => {};
  return renderToStaticMarkup(
    <SurprisePanel
      surprise={surprise}
      candidates={list}
      run={run}
      choice={choice}
      label={label}
      onChoice={noop}
      onStart={noop}
      onAnswerNow={noop}
      onCheck={noop}
      onShowMe={noop}
      onWatchAgain={noop}
    />,
  );
}

describe("markSurprise", () => {
  it("marks both answers right", () => {
    const r = markSurprise(run, built.nodes, cacheOff, { nodeId: "cache", outcome: 1 });
    expect(r).toMatchObject({ guessed: "cache", nodeRight: true, outcomeRight: true, trueOutcome: SURPRISE_ANSWERS.cache[1] });
    expect(r.note).toMatch(/was off from 2:00/);
  });

  it("marks a wrong second answer", () => {
    const r = markSurprise(run, built.nodes, cacheOff, { nodeId: "cache", outcome: 0 });
    expect(r).toMatchObject({ nodeRight: true, outcomeRight: false });
  });

  it("doesn't mark the second answer when the component is wrong", () => {
    const r = markSurprise(run, built.nodes, cacheOff, { nodeId: dbId, outcome: 1 });
    expect(r).toMatchObject({ guessed: dbId, nodeRight: false, outcomeRight: null, trueOutcome: SURPRISE_ANSWERS.cache[1] });
  });

  it("reveals without marking after Show me", () => {
    const r = markSurprise(run, built.nodes, cacheOff, null);
    expect(r).toMatchObject({ guessed: null, nodeRight: null, outcomeRight: null });
  });
});

describe("concealing and isSurprise", () => {
  it("conceals until the surprise is answered", () => {
    expect(concealing(null)).toBe(false);
    expect(concealing({ phase: "watching", outage: cacheOff })).toBe(true);
    expect(concealing({ phase: "asking", outage: cacheOff })).toBe(true);
    const result = markSurprise(run, built.nodes, cacheOff, null);
    expect(concealing({ phase: "answered", outage: cacheOff, result })).toBe(false);
  });

  it("knows the surprise by component and start, even after it's brought back", () => {
    const s: SurpriseState = { phase: "watching", outage: cacheOff };
    expect(isSurprise(s, { ...cacheOff, onAt: 300 })).toBe(true);
    expect(isSurprise(s, { ...cacheOff, offAt: 121 })).toBe(false);
    expect(isSurprise(null, cacheOff)).toBe(false);
  });
});

describe("SurprisePanel", () => {
  it("offers to start one", () => {
    const t = text(panel(null));
    expect(t).toContain("Surprise outage");
    expect(t).toContain("Something will go down at a random moment. Watch, then say what it was.");
    expect(t).toContain("Start a surprise outage");
  });

  it("says why it can't start when nothing can be switched off", () => {
    const html = panel(null, undefined, []);
    expect(text(html)).toContain(cantStartReason(0)!);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>[^]*?Start a surprise outage/);
  });

  it("names nothing while watching, and offers Answer now", () => {
    const t = text(panel({ phase: "watching", outage: cacheOff }));
    expect(t).toContain("Answer now");
    expect(t).not.toContain(label("cache"));
    expect(t).not.toContain("What went down?");
  });

  it("asks what went down, with every component that can be switched off", () => {
    const html = panel({ phase: "asking", outage: cacheOff });
    const t = text(html);
    expect(t).toContain("What went down?");
    for (const n of candidates) expect(t).toContain(n.data.label);
    expect(t).not.toContain("What did that do?");
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled=""/);
  });

  it("asks what that did, with the two answers for the kind picked", () => {
    const html = panel({ phase: "asking", outage: cacheOff }, { nodeId: dbId, outcome: null });
    const t = text(html);
    expect(t).toContain("What did that do?");
    expect(t).toContain(SURPRISE_ANSWERS.database[0]);
    expect(t).toContain(SURPRISE_ANSWERS.database[1]);
    expect(t).not.toContain(SURPRISE_ANSWERS.cache[0]);
    const ready = panel({ phase: "asking", outage: cacheOff }, { nodeId: "cache", outcome: 1 });
    expect(ready).not.toMatch(/<button[^>]*type="submit"[^>]*disabled=""/);
    expect(text(ready)).toContain("Show me");
  });

  it("shows the result: right, wrong, and revealed", () => {
    const right = text(
      panel({ phase: "answered", outage: cacheOff, result: markSurprise(run, built.nodes, cacheOff, { nodeId: "cache", outcome: 1 }) }),
    );
    expect(right).toContain(`You said ${label("cache")}. Right.`);
    expect(right).toContain(`Right: ${SURPRISE_ANSWERS.cache[1]}`);
    expect(right).toMatch(/was off from 2:00/);
    expect(right).toContain("Watch again");
    expect(right).toContain("Another surprise");

    const wrong = text(
      panel({ phase: "answered", outage: cacheOff, result: markSurprise(run, built.nodes, cacheOff, { nodeId: dbId, outcome: 1 }) }),
    );
    expect(wrong).toContain(`You said ${label(dbId)}. It was ${label("cache")}.`);
    expect(wrong).toContain(`What it did: ${SURPRISE_ANSWERS.cache[1]}`);

    const shown = text(panel({ phase: "answered", outage: cacheOff, result: markSurprise(run, built.nodes, cacheOff, null) }));
    expect(shown).toContain(`It was ${label("cache")}.`);
    expect(shown).not.toContain("You said");
  });

  it("announces the questions", () => {
    expect(questionsAnnouncement(true)).toBe("Playback finished. What went down?");
    expect(questionsAnnouncement(false)).toBe("What went down?");
  });
});

describe("OutageList with a surprise", () => {
  it("marks the answered surprise", () => {
    const s: SurpriseState = { phase: "answered", outage: cacheOff, result: markSurprise(run, built.nodes, cacheOff, null) };
    const t = text(
      renderToStaticMarkup(
        <OutageList outages={[cacheOff]} label={label} onRemove={() => {}} onClear={() => {}} isSurprise={(o) => isSurprise(s, o)} />,
      ),
    );
    expect(t).toContain(`${label("cache")}: off 2:00 (surprise)`);
  });
});
