import { describe, expect, it } from "vitest";
import { design, fixtureDesign, requirement, runDesign } from "@/test/loadsim-designs";
import { simulateLoad } from "./model";
import type { Outage } from "./outages";
import { defaultScenario, featureLoads } from "./scenario";
import {
  SURPRISE_ANSWERS,
  pickSurprise,
  surpriseCandidates,
  surpriseKind,
  trueAnswer,
} from "./surprise";
import type { LoadRun } from "./types";

// SPEC-surprise-outages.md: picking a surprise outage, and the true answer to "what did that do?".

/** A seeded random in [0, 1) (mulberry32), so every pick can be repeated. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const stateless = { resources: { memoryGb: 0.5, vcpus: 0.5, storageGb: 0 } };
const steady = { requests: 60_000, windowSeconds: 1200, shape: "steady" as const };

/** desktop → load balancer → four instances → cache → database. */
const fourAndCache = design(
  [requirement("ping", { targetRpm: 60, computeMsPerRequest: 10, ...stateless })],
  [
    ["desktop", "desktop"],
    ["lb", "load_balancer"],
    ["a1", "paas", {}, "API 1"],
    ["a2", "paas", {}, "API 2"],
    ["a3", "paas", {}, "API 3"],
    ["a4", "paas", {}, "API 4"],
    ["cache", "cache", {}, "Cache"],
    ["db", "database", {}, "DB"],
  ],
  [
    "desktop -> lb : http",
    "lb -> a1 : http",
    "lb -> a2 : http",
    "lb -> a3 : http",
    "lb -> a4 : http",
    "a1 -> cache : http",
    "a2 -> cache : http",
    "a3 -> cache : http",
    "a4 -> cache : http",
    "cache -> db : db",
  ],
  { ping: "a1" },
);
const fourRun = runDesign(fourAndCache, steady);

describe("pickSurprise", () => {
  it("gives the same pick for the same seed", () => {
    const a = pickSurprise(fourAndCache.nodes, fourRun, seeded(7));
    const b = pickSurprise(fourAndCache.nodes, fourRun, seeded(7));
    expect(a).not.toBeNull();
    expect(a).toEqual(b);
  });

  it("chooses a kind first, so one cache goes down as often as four instances together", () => {
    const random = seeded(42);
    const picks: Record<string, number> = {};
    const n = 3000;
    for (let i = 0; i < n; i++) {
      const o = pickSurprise(fourAndCache.nodes, fourRun, random)!;
      picks[o.nodeId] = (picks[o.nodeId] ?? 0) + 1;
    }
    // Three kinds here (instances, the cache, the database): about a third each.
    expect(picks.cache / n).toBeGreaterThan(0.28);
    expect(picks.cache / n).toBeLessThan(0.39);
    expect(picks.db / n).toBeGreaterThan(0.28);
    for (const id of ["a1", "a2", "a3", "a4"]) {
      expect(picks[id] / n).toBeGreaterThan(0.05);
      expect(picks[id] / n).toBeLessThan(0.12);
    }
    expect(Object.keys(picks).sort()).toEqual(["a1", "a2", "a3", "a4", "cache", "db"]);
  });

  it("goes off on a step between 10% and 60% of the window, for the rest of the run", () => {
    const random = seeded(3);
    const seen = new Set<number>();
    for (let i = 0; i < 500; i++) {
      const o = pickSurprise(fourAndCache.nodes, fourRun, random)!;
      const step = o.offAt / fourRun.dtSeconds;
      expect(Number.isInteger(Math.round(step * 1e6) / 1e6)).toBe(true);
      expect(o.offAt).toBeGreaterThanOrEqual(0.1 * steady.windowSeconds);
      expect(o.offAt).toBeLessThanOrEqual(0.6 * steady.windowSeconds);
      expect(o.onAt).toBeNull();
      seen.add(o.offAt);
    }
    expect(seen.size).toBeGreaterThan(20);
  });

  it("is null when nothing can be switched off, and never picks a managed service or client", () => {
    const managed = design(
      [requirement("ping", { targetRpm: 60, computeMsPerRequest: 10, ...stateless })],
      [
        ["desktop", "desktop"],
        ["cdn", "cdn"],
        ["site", "static_hosting"],
      ],
      ["desktop -> cdn : http", "cdn -> site : http"],
      {},
    );
    expect(pickSurprise(managed.nodes, fourRun, seeded(1))).toBeNull();
    expect(surpriseCandidates(managed.nodes)).toEqual([]);
    expect(surpriseCandidates(fourAndCache.nodes).map((n) => n.id)).toEqual(["a1", "a2", "a3", "a4", "cache", "db"]);
  });
});

describe("surpriseKind and its answers", () => {
  it("tells a pool member from a lone instance, and names the other kinds", () => {
    const lone = fixtureDesign("link-shortener", "bad-no-load-balancer");
    const loneRun = runDesign(lone, defaultScenario(lone.brief), { brief: lone.brief });
    const byId = (nodes: typeof lone.nodes, id: string) => nodes.find((n) => n.id === id)!;
    expect(surpriseKind(byId(fourAndCache.nodes, "a2"), fourRun)).toBe("pool");
    expect(surpriseKind(byId(fourAndCache.nodes, "cache"), fourRun)).toBe("cache");
    expect(surpriseKind(byId(fourAndCache.nodes, "db"), fourRun)).toBe("database");
    expect(surpriseKind(byId(lone.nodes, "api-2"), loneRun)).toBe("lone");
    const lab = fixtureDesign("lab-autograder", "good");
    const labRun = runDesign(lab, defaultScenario(lab.brief), { brief: lab.brief });
    expect(surpriseKind(byId(lab.nodes, "sandbox"), labRun)).toBe("worker");
  });

  it("offers two answers for every kind", () => {
    for (const answers of Object.values(SURPRISE_ANSWERS)) {
      expect(answers).toHaveLength(2);
      expect(answers[0]).not.toEqual(answers[1]);
    }
  });
});

// The expectations table, each under its brief's default load.
describe("the true answer", () => {
  function truth(briefId: string, fixture: string, outage: Outage) {
    const built = fixtureDesign(briefId, fixture);
    const run: LoadRun = simulateLoad({
      nodes: built.nodes,
      edges: built.edges,
      features: built.features,
      scenario: defaultScenario(built.brief),
      loads: featureLoads(built.features, built.brief),
      outages: [outage],
    });
    const node = built.nodes.find((n) => n.id === outage.nodeId)!;
    const kind = surpriseKind(node, run);
    return { kind, answer: SURPRISE_ANSWERS[kind][trueAnswer(run.summary.outages[0], node, run)] };
  }

  it("link-shortener/good, api-1 in the spike: the pool couldn't cope (N+1)", () => {
    expect(truth("link-shortener", "good", { nodeId: "api-1", offAt: 120, onAt: null })).toEqual({
      kind: "pool",
      answer: SURPRISE_ANSWERS.pool[1],
    });
  });

  it("link-shortener/good, api-1 after the spike: the pool coped", () => {
    expect(truth("link-shortener", "good", { nodeId: "api-1", offAt: 400, onAt: null })).toEqual({
      kind: "pool",
      answer: SURPRISE_ANSWERS.pool[0],
    });
  });

  it("link-shortener/bad-no-load-balancer, api-2: its requests failed until the end", () => {
    expect(truth("link-shortener", "bad-no-load-balancer", { nodeId: "api-2", offAt: 120, onAt: null })).toEqual({
      kind: "lone",
      answer: SURPRISE_ANSWERS.lone[0],
    });
  });

  it("link-shortener/good, db: reads carried on until the replica took the writes", () => {
    expect(truth("link-shortener", "good", { nodeId: "db", offAt: 120, onAt: null })).toEqual({
      kind: "database",
      answer: SURPRISE_ANSWERS.database[0],
    });
  });

  it("link-shortener/bad-single-db-replica, db: everything that needed it failed", () => {
    expect(truth("link-shortener", "bad-single-db-replica", { nodeId: "db", offAt: 120, onAt: null })).toEqual({
      kind: "database",
      answer: SURPRISE_ANSWERS.database[1],
    });
  });

  it("course-registration/good, cache: the database couldn't cope", () => {
    expect(truth("course-registration", "good", { nodeId: "cache", offAt: 120, onAt: null })).toEqual({
      kind: "cache",
      answer: SURPRISE_ANSWERS.cache[1],
    });
  });

  it("lab-autograder/good, the sandbox workers: jobs waited and none were lost", () => {
    expect(truth("lab-autograder", "good", { nodeId: "sandbox", offAt: 2400, onAt: null })).toEqual({
      kind: "worker",
      answer: SURPRISE_ANSWERS.worker[0],
    });
  });
});
