import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { buildDesign } from "@/lib/challenges/design";
import { loadChallenges } from "@/lib/challenges/load";
import { useSimulatorStore } from "@/lib/store";
import { renderWithStore } from "@/test/render-with-store";
import { TEST_TWIST, withTestTwist } from "@/test/twist-brief";
import { RequirementsPanel } from "./requirements-panel";

const store = () => useSimulatorStore.getState();
const linkShortener = loadChallenges(path.join(process.cwd(), "challenges")).find(
  (c) => c.brief.id === "link-shortener",
)!;
const base = withTestTwist(linkShortener.brief);
const good = linkShortener.fixtures.find((f) => f.name === "good")!;

/** The markup of the requirement card whose text is `text`. */
function card(html: string, text: string): string {
  const found = html.split("<li").find((chunk) => chunk.includes(`>${text}<`));
  if (!found) throw new Error(`no card for ${text}`);
  return found;
}

const tags = (cardHtml: string) => ({
  isNew: />New</.test(cardHtml),
  changed: />Changed</.test(cardHtml),
});

describe("RequirementsPanel tags in stage 2 (SPEC-brief-twist.md, E)", () => {
  beforeEach(() => {
    store().startChallenge(base);
    const { nodes, edges, features } = buildDesign(base, good);
    useSimulatorStore.setState({ nodes, edges, features });
    store().runVerification();
  });

  const text = (id: string) =>
    [...base.functionalRequirements, ...TEST_TWIST.functionalRequirements!].find((fr) => fr.id === id)!.text;

  it("tags nothing in stage 1", () => {
    const html = renderWithStore(<RequirementsPanel />);
    for (const id of ["create-link", "redirect"]) {
      expect(tags(card(html, text(id)))).toEqual({ isNew: false, changed: false });
    }
  });

  it("tags new and changed requirements, and leaves the rest alone", () => {
    store().takeTwist();
    const html = renderWithStore(<RequirementsPanel />);
    expect(tags(card(html, text("view-clicks")))).toEqual({ isNew: true, changed: false });
    expect(tags(card(html, text("redirect")))).toEqual({ isNew: false, changed: true });
    expect(tags(card(html, text("create-link")))).toEqual({ isNew: false, changed: false });
  });

  it("says a new requirement still needs placing", () => {
    store().takeTwist();
    const html = renderWithStore(<RequirementsPanel />);
    expect(card(html, text("view-clicks"))).toContain("Needs placement");
  });
});
