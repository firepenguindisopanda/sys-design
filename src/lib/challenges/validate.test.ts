/* eslint-disable @typescript-eslint/no-explicit-any -- these tests mutate raw, untyped parsed YAML */
import { beforeAll, describe, expect, it } from "vitest";
import { rawTestTwist, TEST_TWIST } from "@/test/twist-brief";
import type { Brief } from "./types";
import { validateBrief, validateDesignFile, validateFixture } from "./validate";

const FILE = "challenges/test/brief.yaml";
const FIXTURE_FILE = "challenges/test/fixtures/good.yaml";

// Same shape as the example brief in SPEC.md, as parsed from YAML.
function rawBrief(): Record<string, any> {
  return {
    id: "link-shortener",
    title: "Campus link shortener",
    tagline: "Short links for course pages",
    source: "Adapted from architect-it starter bitly",
    summary: "Staff create short links; students click them.",
    outOfScope: ["analytics"],
    functionalRequirements: [
      {
        id: "create-link",
        text: "Create a short link.",
        feature: {
          name: "Create link",
          resources: { memoryGb: 0.5, vcpus: 0.5, storageGb: 1 },
          targetRpm: 60,
          computeMsPerRequest: 30,
        },
      },
      {
        id: "redirect",
        text: "Redirect to the long URL.",
        feature: {
          name: "Redirect",
          resources: { memoryGb: 1, vcpus: 1, storageGb: 1 },
          targetRpm: 1200,
          computeMsPerRequest: 10,
        },
      },
    ],
    nfr: {
      maxLatencyMs: 120,
      minThroughputRpm: 1300,
      minAvailabilityPct: 99.9,
      maxMonthlyCostUsd: 250,
    },
    rules: [
      {
        id: "cache-on-read-path",
        title: "Cache on the read path",
        type: "edge",
        mode: "required",
        from: "compute",
        to: "cache",
        severity: "fail",
        why: "Hot links should be served from a cache.",
      },
      {
        id: "db-replicas",
        title: "Replicated database",
        type: "component",
        kind: "database",
        minConfig: { replicas: 2 },
        severity: "fail",
        why: "One copy is a single point of failure.",
      },
    ],
    reflection: ["How are short codes generated?"],
  };
}

function rawFixture(): Record<string, any> {
  return {
    description: "Reference design.",
    design: {
      nodes: [
        { id: "phone", kind: "mobile" },
        { id: "api", kind: "paas", config: { capacity: { vcpus: 4 } } },
        { id: "cache", kind: "cache" },
        { id: "db", kind: "database", config: { replicas: 2 } },
      ],
      // Mapping form is what unquoted YAML `- phone -> api : http` produces.
      edges: [{ "phone -> api": "http" }, "api->cache:db", "api -> db : db"],
      placements: { "create-link": "api", redirect: "api" },
    },
    expect: { pass: true },
  };
}

function briefError(mutate: (b: Record<string, any>) => void): string {
  const b = rawBrief();
  mutate(b);
  try {
    validateBrief(b, FILE);
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error("expected validateBrief to throw");
}

function fixtureError(mutate: (f: Record<string, any>) => void): string {
  const brief = validateBrief(rawBrief(), FILE);
  const f = rawFixture();
  mutate(f);
  try {
    validateFixture(f, brief, FIXTURE_FILE, "good");
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error("expected validateFixture to throw");
}

describe("validateBrief", () => {
  it("accepts the spec example and fills defaults", () => {
    const b = rawBrief();
    delete b.functionalRequirements[0].feature.description;
    const brief = validateBrief(b, FILE);
    expect(brief.functionalRequirements[0].feature.description).toBe("");
    const dbRule = brief.rules[1];
    expect(dbRule).toMatchObject({ type: "component", min: 1, minConfig: { replicas: 2 } });
    expect(brief.rules[0]).toMatchObject({
      type: "edge",
      from: ["compute"],
      to: ["cache"],
      protocols: null,
    });
  });

  it("reads rule titles and requires them", () => {
    const brief = validateBrief(rawBrief(), FILE);
    expect(brief.rules.map((rule) => rule.title)).toEqual([
      "Cache on the read path",
      "Replicated database",
    ]);
    expect(briefError((b) => delete b.rules[0].title)).toBe(
      `${FILE}: rules[0].title: expected a non-empty string`,
    );
    expect(briefError((b) => (b.rules[1].title = ""))).toBe(
      `${FILE}: rules[1].title: expected a non-empty string`,
    );
  });

  it("accepts a list of kinds as an edge rule endpoint", () => {
    const b = rawBrief();
    b.rules[0].to = ["cache", "load_balancer"];
    expect(validateBrief(b, FILE).rules[0]).toMatchObject({ to: ["cache", "load_balancer"] });
  });

  it("reads the optional background work, polling, file and write fields", () => {
    const b = rawBrief();
    Object.assign(b.functionalRequirements[1].feature, {
      backgroundWorkMs: 3000,
      pollingRpm: 2400,
      fileRpm: 1200,
      writeRpm: 1500,
    });
    const [plain, marked] = validateBrief(b, FILE).functionalRequirements;
    expect(marked.feature).toMatchObject({ backgroundWorkMs: 3000, pollingRpm: 2400, fileRpm: 1200, writeRpm: 1500 });
    expect(plain.feature).not.toHaveProperty("backgroundWorkMs");
    expect(plain.feature).not.toHaveProperty("pollingRpm");
    expect(plain.feature).not.toHaveProperty("fileRpm");
    expect(plain.feature).not.toHaveProperty("writeRpm");
    for (const field of ["backgroundWorkMs", "pollingRpm", "fileRpm", "writeRpm"]) {
      for (const bad of [0, -5, "fast"]) {
        expect(briefError((x) => (x.functionalRequirements[0].feature[field] = bad))).toBe(
          `${FILE}: functionalRequirements[0].feature.${field}: expected a number >= 1`,
        );
      }
    }
  });

  it("treats a missing cost budget as null", () => {
    const brief = validateBrief(
      { ...rawBrief(), nfr: { maxLatencyMs: 100, minThroughputRpm: 0, minAvailabilityPct: 99 } },
      FILE,
    );
    expect(brief.nfr.maxMonthlyCostUsd).toBeNull();
  });

  it("names the file and field path in errors", () => {
    expect(briefError((b) => (b.rules[0].to = "databse"))).toBe(
      `${FILE}: rules[0].to: unknown kind "databse"`,
    );
  });

  it("rejects unknown protocols, groups and fields", () => {
    expect(briefError((b) => (b.rules[0].protocols = ["grpc"]))).toContain(
      "rules[0].protocols[0]: unknown protocol",
    );
    expect(briefError((b) => (b.rules[0].from = "server"))).toContain("rules[0].from: unknown kind");
    expect(briefError((b) => (b.rulez = []))).toContain("rulez: unknown field");
    expect(briefError((b) => (b.rules[0].to = ["cache", "redis"]))).toContain(
      'rules[0].to[1]: unknown kind "redis"',
    );
    expect(briefError((b) => (b.rules[0].to = []))).toContain("rules[0].to: expected at least one kind");
    expect(briefError((b) => (b.rules[1].minConfig = { replica: 2 }))).toContain(
      "rules[1].minConfig.replica: unknown field",
    );
  });

  it("rejects duplicate ids", () => {
    expect(
      briefError((b) => (b.functionalRequirements[1].id = "create-link")),
    ).toContain('functionalRequirements[1]: duplicate requirement id "create-link"');
    expect(briefError((b) => (b.rules[1].id = "cache-on-read-path"))).toContain(
      "rules[1]: duplicate rule id",
    );
  });

  it("rejects rule ids that clash with engine check ids", () => {
    expect(briefError((b) => (b.rules[0].id = "topo-cache"))).toContain("clashes with engine check ids");
  });

  it("rejects missing or invalid required fields", () => {
    expect(briefError((b) => delete b.source)).toBe(`${FILE}: source: expected a non-empty string`);
    expect(briefError((b) => (b.functionalRequirements = []))).toContain("needs at least one requirement");
    expect(briefError((b) => (b.nfr.minAvailabilityPct = 101))).toContain("must be at most 100");
    expect(briefError((b) => (b.id = "Link Shortener"))).toContain("kebab-case");
    expect(briefError((b) => (b.rules[0].type = "path"))).toContain('unknown rule type "path"');
  });
});

describe("validateFixture", () => {
  const brief = validateBrief(rawBrief(), FILE);

  it("parses nodes, edge shorthand and placements", () => {
    const fx = validateFixture(rawFixture(), brief, FIXTURE_FILE, "good");
    expect(fx.design.edges).toEqual([
      { id: "phone->api", source: "phone", target: "api", protocol: "http" },
      { id: "api->cache", source: "api", target: "cache", protocol: "db" },
      { id: "api->db", source: "api", target: "db", protocol: "db" },
    ]);
    expect(fx.design.nodes[0]).toEqual({
      id: "phone",
      kind: "mobile",
      label: null,
      purpose: null,
      position: null,
      config: {},
    });
    expect(fx.design.placements).toEqual({ "create-link": "api", redirect: "api" });
    expect(fx.expect).toEqual({ pass: true, fails: [], warns: [] });
    expect(fx.knownGap).toBeNull();
  });

  it("reads optional node positions and purposes", () => {
    const f = rawFixture();
    f.design.nodes[1].at = [460, 40.4];
    f.design.nodes[1].purpose = "Creates and resolves links";
    const node = validateFixture(f, brief, FIXTURE_FILE, "good").design.nodes[1];
    expect(node.position).toEqual({ x: 460, y: 40.4 });
    expect(node.purpose).toBe("Creates and resolves links");
  });

  it("rejects malformed positions and purposes", () => {
    const atError = "design.nodes[0].at: expected [x, y] with two numbers";
    expect(fixtureError((f) => (f.design.nodes[0].at = [1]))).toContain(atError);
    expect(fixtureError((f) => (f.design.nodes[0].at = [1, 2, 3]))).toContain(atError);
    expect(fixtureError((f) => (f.design.nodes[0].at = [1, "2"]))).toContain(atError);
    expect(fixtureError((f) => (f.design.nodes[0].at = { x: 1, y: 2 }))).toContain(atError);
    expect(fixtureError((f) => (f.design.nodes[0].at = [1, Infinity]))).toContain(atError);
    expect(fixtureError((f) => (f.design.nodes[0].purpose = ""))).toContain(
      "design.nodes[0].purpose: expected a non-empty string",
    );
  });

  it("rejects malformed edges and unknown nodes", () => {
    expect(fixtureError((f) => (f.design.edges[0] = "phone => api"))).toContain(
      'design.edges[0]: expected "source -> target : protocol"',
    );
    expect(fixtureError((f) => (f.design.edges[0] = "phone -> apii : http"))).toContain(
      'design.edges[0]: unknown node "apii"',
    );
    expect(fixtureError((f) => (f.design.edges[0] = "phone -> api : grpc"))).toContain(
      "unknown protocol",
    );
    expect(fixtureError((f) => f.design.edges.push("phone -> api : websocket"))).toContain(
      'duplicate edge "phone->api"',
    );
  });

  it("rejects bad node kinds, ids and config overrides", () => {
    expect(fixtureError((f) => (f.design.nodes[0].kind = "phone"))).toContain(
      'design.nodes[0].kind: unknown kind "phone"',
    );
    expect(fixtureError((f) => (f.design.nodes[3].id = "api"))).toContain('duplicate node id "api"');
    expect(fixtureError((f) => (f.design.nodes[3].config = { replica: 2 }))).toContain(
      "design.nodes[3].config.replica: unknown field",
    );
    expect(fixtureError((f) => (f.design.nodes[3].config = { replicas: "2" }))).toContain(
      "design.nodes[3].config.replicas: expected a number",
    );
    expect(fixtureError((f) => (f.design.nodes[1].config = { capacity: { cpus: 2 } }))).toContain(
      "design.nodes[1].config.capacity.cpus: unknown field",
    );
    expect(fixtureError((f) => (f.design.nodes[3].config = { engine: "postgres" }))).toContain(
      'design.nodes[3].config.engine: unknown engine "postgres"',
    );
  });

  it("rejects placements naming an unknown requirement or node, or non-compute", () => {
    expect(fixtureError((f) => (f.design.placements.search = "api"))).toContain(
      "design.placements.search: unknown field",
    );
    expect(fixtureError((f) => (f.design.placements.redirect = "nope"))).toContain(
      'design.placements.redirect: unknown node "nope"',
    );
    expect(fixtureError((f) => (f.design.placements.redirect = "db"))).toContain(
      "features go on compute",
    );
  });

  it("checks expectations", () => {
    expect(fixtureError((f) => (f.expect = {}))).toContain("needs pass: true, or at least one id");
    expect(fixtureError((f) => (f.expect = { pass: true, fails: ["nfr-latency"] }))).toContain(
      "pass: true cannot also list fails",
    );
    expect(fixtureError((f) => (f.expect = { fails: ["no-such-rule"] }))).toContain(
      '"no-such-rule" is not a rule id in this brief or an engine check id',
    );
    const fx = validateFixture(
      { ...rawFixture(), expect: { fails: ["cache-on-read-path", "topo-cache"] }, knownGap: "Reason." },
      brief,
      FIXTURE_FILE,
      "bad-no-cache",
    );
    expect(fx.expect).toEqual({ pass: false, fails: ["cache-on-read-path", "topo-cache"], warns: [] });
    expect(fx.knownGap).toBe("Reason.");
    expect(fixtureError((f) => (f.knownGap = ""))).toContain("knownGap: expected a non-empty string");
  });
});

describe("validateDesignFile", () => {
  const brief = validateBrief(rawBrief(), FILE);
  const briefs = [brief];
  const DESIGN_FILE = "my-design.yaml";

  function sandboxFile(): Record<string, any> {
    const b = rawBrief();
    return {
      functionalRequirements: [{ ...b.functionalRequirements[0], id: "feat-4" }],
      nfr: b.nfr,
      design: { ...rawFixture().design, placements: { "feat-4": "api" } },
    };
  }

  function fileError(raw: Record<string, any>, current: string | null = null): string {
    try {
      validateDesignFile(raw, briefs, current, DESIGN_FILE);
    } catch (e) {
      return (e as Error).message;
    }
    throw new Error("expected validateDesignFile to throw");
  }

  it("reads a challenge file against that brief, whatever is current", () => {
    const file = validateDesignFile(
      { challenge: "link-shortener", design: rawFixture().design },
      briefs,
      null,
      DESIGN_FILE,
    );
    expect(file.brief).toBe(brief);
    expect(file.functionalRequirements).toBe(brief.functionalRequirements);
    expect(file.nfr).toEqual(brief.nfr);
    expect(file.design.placements).toEqual({ "create-link": "api", redirect: "api" });
  });

  it("reads a sandbox file's own requirements and targets", () => {
    const file = validateDesignFile(sandboxFile(), briefs, "link-shortener", DESIGN_FILE);
    expect(file.brief).toBeNull();
    expect(file.functionalRequirements.map((fr) => fr.id)).toEqual(["feat-4"]);
    expect(file.functionalRequirements[0].feature.description).toBe("");
    expect(file.nfr.maxLatencyMs).toBe(120);
    expect(file.design.placements).toEqual({ "feat-4": "api" });
  });

  it("allows a sandbox file with no requirements", () => {
    const raw: Record<string, any> = { ...sandboxFile(), functionalRequirements: [] };
    raw.design.placements = {};
    expect(validateDesignFile(raw, briefs, null, DESIGN_FILE).functionalRequirements).toEqual([]);
  });

  it("reads a fixture into the current challenge, ignoring its expectations", () => {
    const file = validateDesignFile(
      { ...rawFixture(), knownGap: "Reason." },
      briefs,
      "link-shortener",
      DESIGN_FILE,
    );
    expect(file.brief).toBe(brief);
    expect(file.design.nodes).toHaveLength(4);
  });

  it("refuses a file with no requirements in the sandbox", () => {
    expect(fileError({ design: rawFixture().design })).toBe(
      `${DESIGN_FILE}: This design has no requirements. Pick its challenge first, then import it.`,
    );
  });

  it("names the file and path in errors", () => {
    expect(fileError({ challenge: "ride-share", design: rawFixture().design })).toBe(
      `${DESIGN_FILE}: challenge: no challenge called "ride-share"`,
    );
    expect(fileError({ ...sandboxFile(), challenge: "link-shortener" })).toContain(
      "functionalRequirements: not allowed with challenge",
    );
    expect(fileError({ ...sandboxFile(), nfr: undefined })).toBe(`${DESIGN_FILE}: nfr: expected a mapping`);
    expect(fileError({ nfr: rawBrief().nfr, design: rawFixture().design })).toContain(
      "nfr: only allowed with functionalRequirements",
    );
    expect(fileError({ challenge: "link-shortener" })).toBe(`${DESIGN_FILE}: design: expected a mapping`);
    expect(fileError({ ...sandboxFile(), extra: 1 })).toBe(`${DESIGN_FILE}: extra: unknown field`);
  });

  // SPEC-config-bounds.md
  it("refuses a config value outside its limit, at the field's path", () => {
    const raw = { challenge: "link-shortener", design: rawFixture().design };
    raw.design.nodes[1].config.capacity.vcpus = 0;
    expect(fileError(raw)).toBe(
      `${DESIGN_FILE}: design.nodes[1].config.capacity.vcpus: expected a number from 0.5 to 64`,
    );
    const inf = { challenge: "link-shortener", design: rawFixture().design };
    inf.design.nodes[3].config.replicas = Infinity;
    expect(fileError(inf)).toBe(`${DESIGN_FILE}: design.nodes[3].config.replicas: expected a whole number from 1 to 8`);
  });

  it("refuses an edge from a node to itself", () => {
    const raw = { challenge: "link-shortener", design: rawFixture().design };
    raw.design.edges.push("api -> api : http");
    expect(fileError(raw)).toBe(`${DESIGN_FILE}: design.edges[3]: an edge can't connect "api" to itself`);
  });

  it("checks placements against the file's own requirement ids", () => {
    const raw = sandboxFile();
    raw.design.placements = { redirect: "api" };
    expect(fileError(raw)).toBe(`${DESIGN_FILE}: design.placements.redirect: unknown field`);
    const dup = sandboxFile();
    dup.functionalRequirements.push(dup.functionalRequirements[0]);
    expect(fileError(dup)).toContain('duplicate requirement id "feat-4"');
  });
});

describe("validateBrief: load block", () => {
  it("reads a valid load block", () => {
    const b = rawBrief();
    b.load = {
      requests: 50000,
      windowSeconds: 600,
      shape: "steady",
      features: { redirect: { writeShare: 0, dbMs: 2 }, "create-link": { writeShare: 1 } },
    };
    expect(validateBrief(b, FILE).load).toEqual({
      requests: 50000,
      windowSeconds: 600,
      shape: "steady",
      features: { redirect: { writeShare: 0, dbMs: 2 }, "create-link": { writeShare: 1 } },
    });
  });

  it("leaves a brief without one as it was", () => {
    expect(validateBrief(rawBrief(), FILE).load).toBeUndefined();
  });

  it("reads a feature's batch (SPEC-loadsim-queues.md)", () => {
    const b = rawBrief();
    b.load = { features: { "create-link": { writeShare: 1, batch: 10 } } };
    expect(validateBrief(b, FILE).load).toEqual({ features: { "create-link": { writeShare: 1, batch: 10 } } });
  });

  it.each([
    ["zero", 0],
    ["a fraction", 1.5],
    ["over 1,000", 1001],
  ])("rejects a batch of %s with its path", (_, batch) => {
    expect(briefError((b) => (b.load = { features: { redirect: { batch } } }))).toMatch(
      new RegExp(`^${FILE.replace(/\./g, "\\.")}: load\\.features\\.redirect\\.batch[:.]`),
    );
  });

  it("reads a feature's slowWork and apiMs (SPEC-loadsim-cascades.md)", () => {
    const b = rawBrief();
    b.load = { features: { redirect: { slowWork: "cpu", apiMs: 2000 }, "create-link": { slowWork: "wait", apiMs: 1 } } };
    expect(validateBrief(b, FILE).load).toEqual({
      features: { redirect: { slowWork: "cpu", apiMs: 2000 }, "create-link": { slowWork: "wait", apiMs: 1 } },
    });
    b.load = { features: { redirect: { apiMs: 60_000 } } };
    expect(validateBrief(b, FILE).load).toEqual({ features: { redirect: { apiMs: 60_000 } } });
  });

  it.each([
    ["zero", 0],
    ["over 60,000", 60_001],
    ["a string", "fast"],
  ])("rejects an apiMs of %s with its path", (_, apiMs) => {
    expect(briefError((b) => (b.load = { features: { redirect: { apiMs } } }))).toMatch(
      new RegExp(`^${FILE.replace(/\./g, "\\.")}: load\\.features\\.redirect\\.apiMs[:.]`),
    );
  });

  describe("slowMs (SPEC-brief-load-rollout.md)", () => {
    /** A brief whose Redirect has 2 s of slow work, so it may set slowMs. */
    const withSlowWork = (b: Record<string, any>) => {
      b.functionalRequirements[1].feature.backgroundWorkMs = 2000;
      return b;
    };

    it("reads a slow-work feature's slowMs, from 1 to 600,000 ms", () => {
      for (const slowMs of [1, 200, 600_000]) {
        const b = withSlowWork(rawBrief());
        b.load = { features: { redirect: { slowMs } } };
        expect(validateBrief(b, FILE).load).toEqual({ features: { redirect: { slowMs } } });
      }
    });

    it.each([
      ["zero", 0],
      ["over 600,000", 600_001],
      ["a string", "quick"],
    ])("rejects a slowMs of %s with its path", (_, slowMs) => {
      expect(briefError((b) => (withSlowWork(b).load = { features: { redirect: { slowMs } } }))).toMatch(
        new RegExp(`^${FILE.replace(/\./g, "\\.")}: load\\.features\\.redirect\\.slowMs[:.]`),
      );
    });

    it("rejects slowMs on a feature with no slow work: the engine wouldn't know about it", () => {
      expect(briefError((b) => (b.load = { features: { redirect: { slowMs: 200 } } }))).toMatch(
        new RegExp(`^${FILE.replace(/\./g, "\\.")}: load\\.features\\.redirect\\.slowMs: .*backgroundWorkMs`),
      );
    });
  });

  it("rejects a slowWork other than cpu or wait with its path", () => {
    expect(briefError((b) => (b.load = { features: { redirect: { slowWork: "gpu" } } }))).toMatch(
      new RegExp(`^${FILE.replace(/\./g, "\\.")}: load\\.features\\.redirect\\.slowWork[:.]`),
    );
  });

  it.each([
    ["an unknown requirement id", (b: Record<string, any>) => (b.load = { features: { nope: { dbMs: 2 } } }), "load.features.nope"],
    ["a write share above 1", (b: Record<string, any>) => (b.load = { features: { redirect: { writeShare: 1.5 } } }), "load.features.redirect.writeShare"],
    ["zero database time", (b: Record<string, any>) => (b.load = { features: { redirect: { dbMs: 0 } } }), "load.features.redirect.dbMs"],
    ["an unknown shape", (b: Record<string, any>) => (b.load = { shape: "burst" }), "load.shape"],
    ["zero requests", (b: Record<string, any>) => (b.load = { requests: 0 }), "load.requests"],
    ["a window under a minute", (b: Record<string, any>) => (b.load = { windowSeconds: 10 }), "load.windowSeconds"],
    ["an unknown field", (b: Record<string, any>) => (b.load = { rate: 5 }), "load"],
  ])("rejects %s with its path", (_, mutate, path) => {
    expect(briefError(mutate)).toMatch(new RegExp(`^${FILE.replace(/\./g, "\.")}: ${path.replace(/\./g, "\.")}[:.]`));
  });
});

describe("validateBrief: twist (SPEC-brief-twist.md, A)", () => {
  const re = (path: string) =>
    new RegExp(`^${FILE.replace(/\./g, "\\.")}: ${path.replace(/[.[\]]/g, "\\$&")}[:.]`);
  const withTwist = (b: Record<string, any>) => {
    b.twist = rawTestTwist();
    return b;
  };

  it("reads a twist, filling defaults like the brief's own", () => {
    const b = withTwist(rawBrief());
    delete b.twist.functionalRequirements[0].feature.description;
    const brief = validateBrief(b, FILE);
    expect(brief.twist).toMatchObject({
      title: TEST_TWIST.title,
      summary: TEST_TWIST.summary,
      outOfScope: TEST_TWIST.outOfScope,
      features: { redirect: { backgroundWorkMs: 40 } },
      nfr: { maxMonthlyCostUsd: 320 },
      reflection: TEST_TWIST.reflection,
      load: TEST_TWIST.load,
    });
    expect(brief.twist!.functionalRequirements![0].feature.description).toBe("");
    expect(brief.twist!.rules![0]).toMatchObject({
      type: "edge",
      from: ["compute"],
      to: ["message_queue"],
      protocols: null,
    });
  });

  it("needs only a title and a summary", () => {
    const b = rawBrief();
    b.twist = { title: "T", summary: "S" };
    expect(validateBrief(b, FILE).twist).toEqual({ title: "T", summary: "S" });
  });

  it("leaves a brief without one as it was", () => {
    expect(validateBrief(rawBrief(), FILE)).not.toHaveProperty("twist");
  });

  it.each([
    ["an unknown field", (b: Record<string, any>) => (b.twist.colour = "red"), "twist.colour"],
    ["a missing title", (b: Record<string, any>) => delete b.twist.title, "twist.title"],
    ["a missing summary", (b: Record<string, any>) => delete b.twist.summary, "twist.summary"],
    [
      "an unknown requirement in features",
      (b: Record<string, any>) => (b.twist.features = { nope: { targetRpm: 5 } }),
      "twist.features.nope",
    ],
    [
      "an unknown feature field",
      (b: Record<string, any>) => (b.twist.features.redirect = { speed: 2 }),
      "twist.features.redirect.speed",
    ],
    [
      "a bad feature value",
      (b: Record<string, any>) => (b.twist.features.redirect = { backgroundWorkMs: 0 }),
      "twist.features.redirect.backgroundWorkMs",
    ],
    ["an unknown target", (b: Record<string, any>) => (b.twist.nfr = { maxLatency: 50 }), "twist.nfr.maxLatency"],
    [
      "a bad new requirement",
      (b: Record<string, any>) => delete b.twist.functionalRequirements[0].text,
      "twist.functionalRequirements[0].text",
    ],
    ["a bad rule", (b: Record<string, any>) => (b.twist.rules[0].to = "databse"), "twist.rules[0].to"],
    [
      "an unknown requirement in the load",
      (b: Record<string, any>) => (b.twist.load = { features: { nope: { dbMs: 2 } } }),
      "twist.load.features.nope",
    ],
    [
      "slowMs on a feature that still has no slow work",
      (b: Record<string, any>) => (b.twist.load = { features: { "create-link": { slowMs: 200 } } }),
      "twist.load.features.create-link.slowMs",
    ],
  ])("refuses %s with its path", (_, mutate, path) => {
    expect(briefError((b) => mutate(withTwist(b)))).toMatch(re(path));
  });

  it("refuses new requirement or rule ids that clash with the brief's", () => {
    expect(briefError((b) => (withTwist(b).twist.functionalRequirements[0].id = "redirect"))).toMatch(
      /twist\.functionalRequirements\[0\].*duplicate requirement id "redirect"/,
    );
    expect(briefError((b) => (withTwist(b).twist.rules[0].id = "db-replicas"))).toMatch(
      /twist\.rules\[0\].*duplicate rule id "db-replicas"/,
    );
  });

  it("lets the twist's load use slow work the twist adds, and its new requirements", () => {
    const b = withTwist(rawBrief());
    b.twist.load = { features: { redirect: { slowMs: 200 }, "view-clicks": { dbMs: 4 } } };
    expect(validateBrief(b, FILE).twist!.load).toEqual(b.twist.load);
  });
});

describe("validateFixture: stage (SPEC-brief-twist.md, G)", () => {
  const twisted = () => validateBrief({ ...rawBrief(), twist: rawTestTwist() }, FILE);

  it("reads a twist fixture against the stage-2 brief", () => {
    const f = rawFixture();
    f.stage = "twist";
    f.design.placements["view-clicks"] = "api";
    f.expect = { fails: ["click-queue"] };
    const fixture = validateFixture(f, twisted(), FIXTURE_FILE, "twist-good");
    expect(fixture.stage).toBe("twist");
    expect(fixture.design.placements["view-clicks"]).toBe("api");
  });

  it("checks a stage-1 fixture against the stage-1 brief", () => {
    const f = rawFixture();
    f.design.placements["view-clicks"] = "api";
    expect(() => validateFixture(f, twisted(), FIXTURE_FILE, "good")).toThrow(/view-clicks/);
    const g = rawFixture();
    g.expect = { fails: ["click-queue"] };
    expect(() => validateFixture(g, twisted(), FIXTURE_FILE, "good")).toThrow(/click-queue/);
  });

  it("refuses stage: twist for a brief without a twist, and any other stage", () => {
    expect(fixtureError((f) => (f.stage = "twist"))).toMatch(
      /^challenges\/test\/fixtures\/good\.yaml: stage: .*no twist/,
    );
    const f = rawFixture();
    f.stage = "two";
    expect(() => validateFixture(f, twisted(), FIXTURE_FILE, "good")).toThrow(/stage: expected "twist"/);
  });
});

describe("validateDesignFile: stage (SPEC-brief-twist.md, F)", () => {
  const plain = validateBrief(rawBrief(), FILE);
  let base: Brief;
  beforeAll(() => {
    base = validateBrief({ ...rawBrief(), twist: rawTestTwist() }, FILE);
  });
  const DESIGN_FILE = "my-design.yaml";

  function read(
    raw: Record<string, any>,
    briefs: Brief[],
    current: string | null = null,
    stage: "twist" | null = null,
  ) {
    return validateDesignFile(raw, briefs, current, DESIGN_FILE, stage);
  }

  function readError(...args: Parameters<typeof read>): string {
    try {
      read(...args);
    } catch (e) {
      return (e as Error).message;
    }
    throw new Error("expected validateDesignFile to throw");
  }

  it("opens a challenge file with stage: twist in stage 2", () => {
    const design = {
      ...rawFixture().design,
      placements: { "create-link": "api", "view-clicks": "api" },
    };
    const file = read({ challenge: "link-shortener", stage: "twist", design }, [base]);
    expect(file.brief!.stage?.title).toBe(TEST_TWIST.title);
    expect(file.brief!.stage?.base).toBe(base);
    expect(file.functionalRequirements.map((fr) => fr.id)).toContain("view-clicks");
    expect(file.nfr.maxMonthlyCostUsd).toBe(320);
  });

  it("opens a challenge file without a stage in stage 1", () => {
    expect(read({ challenge: "link-shortener", design: rawFixture().design }, [base]).brief).toBe(base);
  });

  it("refuses stage: twist for a brief without one, in the sandbox, and any other stage", () => {
    expect(
      readError({ challenge: "link-shortener", stage: "twist", design: rawFixture().design }, [plain]),
    ).toMatch(/^my-design\.yaml: stage: .*no twist/);
    const b = rawBrief();
    expect(
      readError(
        { functionalRequirements: b.functionalRequirements, nfr: b.nfr, stage: "twist", design: rawFixture().design },
        [base],
      ),
    ).toMatch(/^my-design\.yaml: stage: /);
    expect(
      readError({ challenge: "link-shortener", stage: 2, design: rawFixture().design }, [base]),
    ).toMatch(/^my-design\.yaml: stage: expected "twist"/);
  });

  it("loads a fixture into the current stage", () => {
    expect(read(rawFixture(), [base], "link-shortener", null).brief).toBe(base);
    expect(read(rawFixture(), [base], "link-shortener", "twist").brief!.stage?.base).toBe(base);
  });

  it("moves to stage 2 for a fixture marked stage: twist", () => {
    const f = rawFixture();
    f.stage = "twist";
    expect(read(f, [base], "link-shortener", null).brief!.stage?.base).toBe(base);
  });
});
