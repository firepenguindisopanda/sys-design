import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { TEST_TWIST, withTestTwist, withoutTwist } from "@/test/twist-brief";
import { buildDesign } from "./design";
import { loadChallenges } from "./load";
import { runFixture } from "./run";
import { applyTwist, baseBrief } from "./twist";
import type { Brief } from "./types";
import { validateFixture } from "./validate";

const ROOT = path.resolve(__dirname, "../../../challenges");
const linkShortener = loadChallenges(ROOT).find((c) => c.brief.id === "link-shortener")!.brief;
const base = withTestTwist(linkShortener);

describe("applyTwist (SPEC-brief-twist.md, B)", () => {
  let twisted: Brief;
  beforeAll(() => {
    twisted = applyTwist(base);
  });

  it("keeps the brief's identity and its own scenario text", () => {
    expect(twisted.id).toBe(base.id);
    expect(twisted.title).toBe(base.title);
    expect(twisted.tagline).toBe(base.tagline);
    expect(twisted.summary).toBe(base.summary);
    expect(twisted.source).toBe(base.source);
  });

  it("merges feature overrides into existing requirements and keeps their other fields", () => {
    const redirect = twisted.functionalRequirements.find((fr) => fr.id === "redirect")!;
    const before = base.functionalRequirements.find((fr) => fr.id === "redirect")!;
    expect(redirect.text).toBe(before.text);
    expect(redirect.feature).toEqual({ ...before.feature, backgroundWorkMs: 40 });
    const createLink = twisted.functionalRequirements.find((fr) => fr.id === "create-link")!;
    expect(createLink).toEqual(base.functionalRequirements.find((fr) => fr.id === "create-link"));
  });

  it("appends new requirements, rules and reflection questions in order", () => {
    expect(twisted.functionalRequirements.map((fr) => fr.id)).toEqual(["create-link", "redirect", "view-clicks"]);
    expect(twisted.rules.map((r) => r.id)).toEqual([...base.rules.map((r) => r.id), "click-queue"]);
    expect(twisted.reflection).toEqual([...base.reflection, ...TEST_TWIST.reflection!]);
  });

  it("replaces out of scope, and merges the targets", () => {
    expect(twisted.outOfScope).toEqual(TEST_TWIST.outOfScope);
    expect(twisted.nfr).toEqual({ ...base.nfr, maxMonthlyCostUsd: 320 });
  });

  it("merges the load block by feature, keeping the brief's scenario", () => {
    expect(twisted.load).toEqual({
      ...base.load,
      features: {
        ...base.load!.features,
        redirect: { ...base.load!.features!.redirect, writeShare: 1 },
        "view-clicks": { writeShare: 0, dbMs: 4 },
      },
    });
  });

  it("lets a twist override the load's scenario fields", () => {
    const t = applyTwist({ ...base, twist: { ...TEST_TWIST, load: { shape: "ramp", requests: 150000 } } });
    expect(t.load).toMatchObject({ shape: "ramp", requests: 150000, windowSeconds: base.load!.windowSeconds });
    expect(t.load!.features).toEqual(base.load!.features);
  });

  it("marks the stage, with new and changed requirement ids and the brief it came from", () => {
    expect(twisted).not.toHaveProperty("twist");
    expect(twisted.stage).toEqual({
      title: TEST_TWIST.title,
      summary: TEST_TWIST.summary,
      newRequirementIds: ["view-clicks"],
      changedRequirementIds: ["redirect"],
      base,
    });
  });

  it("counts a requirement whose load entry alone changed as changed", () => {
    const t = applyTwist({
      ...base,
      twist: { title: "T", summary: "S", load: { features: { "create-link": { dbMs: 12 } } } },
    });
    expect(t.stage!.changedRequirementIds).toEqual(["create-link"]);
    expect(t.stage!.newRequirementIds).toEqual([]);
  });

  it("leaves everything the twist doesn't mention as it was", () => {
    const t = applyTwist({ ...base, twist: { title: "T", summary: "S" } });
    const rest: Partial<Brief> = { ...t };
    delete rest.stage;
    const baseRest: Partial<Brief> = { ...base };
    delete baseRest.twist;
    expect(rest).toEqual(baseRest);
    expect(t.stage!.changedRequirementIds).toEqual([]);
  });

  it("doesn't change the brief it's given", () => {
    const copy = structuredClone(base);
    applyTwist(base);
    expect(base).toEqual(copy);
  });

  it("refuses a brief without a twist, and a brief already in stage 2", () => {
    expect(() => applyTwist(withoutTwist(linkShortener))).toThrow(/no twist/);
    expect(() => applyTwist(twisted)).toThrow(/no twist/);
  });
});

describe("baseBrief", () => {
  it("gives the stage-1 brief back for either stage", () => {
    expect(baseBrief(base)).toBe(base);
    expect(baseBrief(applyTwist(base))).toBe(base);
    expect(baseBrief(linkShortener)).toBe(linkShortener);
  });
});

describe("runFixture with stage: twist (SPEC-brief-twist.md, G)", () => {
  const goodRaw = parse(
    readFileSync(path.join(ROOT, "link-shortener/fixtures/good.yaml"), "utf8"),
  ) as Record<string, unknown>;

  it("runs a twist fixture against the stage-2 brief", () => {
    const fixture = validateFixture(
      { ...goodRaw, stage: "twist", expect: { fails: ["click-queue"] } },
      base,
      "challenges/link-shortener/fixtures/twist-bad-test.yaml",
      "twist-bad-test",
    );
    expect(fixture.stage).toBe("twist");
    const run = runFixture(base, fixture);
    expect(run.rules.map((r) => r.id)).toContain("click-queue");
    expect(run.mismatches).toEqual([]);
  });

  it("builds a twist fixture with the stage-2 requirements and targets", () => {
    const fixture = validateFixture(
      { ...goodRaw, stage: "twist", expect: { fails: ["click-queue"] } },
      base,
      "challenges/link-shortener/fixtures/twist-bad-test.yaml",
      "twist-bad-test",
    );
    // Every loop over all fixtures builds them with the brief as loaded, so buildDesign
    // applies the twist itself.
    const built = buildDesign(base, fixture);
    expect(built.features.map((f) => f.id)).toEqual(["create-link", "redirect", "view-clicks"]);
    expect(built.nfr.maxMonthlyCostUsd).toBe(320);
  });

  it("runs a stage-1 fixture against the stage-1 brief, even when the brief has a twist", () => {
    const fixture = validateFixture(goodRaw, base, "challenges/link-shortener/fixtures/good.yaml", "good");
    expect(fixture.stage).toBeUndefined();
    const run = runFixture(base, fixture);
    expect(run.rules.map((r) => r.id)).not.toContain("click-queue");
    expect(run.mismatches).toEqual([]);
  });
});
