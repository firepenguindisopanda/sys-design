import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { loadChallenges } from "@/lib/challenges/load";
import { applyTwist } from "@/lib/challenges/twist";
import { TEST_TWIST, withTestTwist } from "@/test/twist-brief";
import { BriefPanel } from "./brief-panel";

const brief = loadChallenges(path.join(process.cwd(), "challenges")).find(
  (c) => c.brief.id === "link-shortener",
)!.brief;

/** Rendered text with tags removed and React's entity escapes undone. */
function renderText(b = brief): string {
  return renderToStaticMarkup(<BriefPanel brief={b} />)
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

describe("BriefPanel", () => {
  it("shows the summary, out-of-scope items and reflection questions", () => {
    const text = renderText();
    expect(text).toContain(brief.title);
    expect(text).toContain(brief.tagline);
    expect(text).toContain(brief.summary);
    expect(text).toContain("Out of scope");
    for (const item of brief.outOfScope) expect(text).toContain(item);
    expect(text).toContain("Think about");
    for (const q of brief.reflection) expect(text).toContain(q);
  });

  it("leaves out empty sections", () => {
    const text = renderText({ ...brief, outOfScope: [], reflection: [] });
    expect(text).toContain(brief.summary);
    expect(text).not.toContain("Out of scope");
    expect(text).not.toContain("Think about");
  });

  it("does not show the authoring source or the rules", () => {
    const text = renderText();
    expect(text).not.toContain(brief.source);
    for (const rule of brief.rules) expect(text).not.toContain(rule.title);
  });
});

describe("BriefPanel twist (SPEC-brief-twist.md, E)", () => {
  const base = withTestTwist(brief);

  it("gives nothing of the twist away in stage 1", () => {
    const text = renderText(base);
    expect(text).not.toContain("What changed");
    expect(text).not.toContain("Stage 2 of 2");
    expect(text).not.toContain(TEST_TWIST.title);
    expect(text).not.toContain(TEST_TWIST.summary);
    for (const q of TEST_TWIST.reflection!) expect(text).not.toContain(q);
  });

  it("shows what changed first in stage 2, then the scenario", () => {
    const text = renderText(applyTwist(base));
    expect(text).toContain("Stage 2 of 2");
    expect(text).toContain("What changed");
    expect(text).toContain(TEST_TWIST.title);
    expect(text).toContain(TEST_TWIST.summary);
    expect(text).toContain(brief.summary);
    expect(text.indexOf(TEST_TWIST.summary)).toBeLessThan(text.indexOf(brief.summary));
  });

  it("shows the twist's out of scope and both sets of questions, but no rules", () => {
    const text = renderText(applyTwist(base));
    for (const item of TEST_TWIST.outOfScope!) expect(text).toContain(item);
    expect(text).not.toContain("QR codes");
    for (const q of [...brief.reflection, ...TEST_TWIST.reflection!]) expect(text).toContain(q);
    for (const rule of applyTwist(base).rules) expect(text).not.toContain(rule.title);
  });
});

describe("BriefPanel hints", () => {
  it("says that unmet scenario checks appear as hints", () => {
    expect(renderText()).toContain(
      "After a run, scenario checks you haven't met appear as hints you can open one at a time.",
    );
  });
});
