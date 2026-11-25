import { COMPONENT_CATALOG, isComputeKind } from "@/lib/catalog";
import { configProblem, numericConfigFields } from "@/lib/config-limits";
import { PROTOCOL_META } from "@/lib/edges";
import type { ComponentKind, EdgeProtocol, NonFunctionalRequirements } from "@/lib/types";
import { applyTwist } from "./twist";
import type {
  Brief,
  BriefFeatureChange,
  BriefLoad,
  BriefLoadFeature,
  BriefRequirement,
  BriefTwist,
  CompactDesign,
  CompactEdge,
  CompactNode,
  Fixture,
  FixtureExpectation,
  LoadShape,
  SlowWork,
  NodeMatcher,
  Rule,
} from "./types";

type Obj = Record<string, unknown>;

const KINDS: ReadonlySet<string> = new Set(COMPONENT_CATALOG.map((c) => c.kind));
const MATCHERS: ReadonlySet<string> = new Set([...KINDS, "client", "compute"]);
const PROTOCOLS: ReadonlySet<string> = new Set(Object.keys(PROTOCOL_META));
const SEVERITIES: ReadonlySet<string> = new Set(["fail", "warn"]);
const EDGE_MODES: ReadonlySet<string> = new Set(["required", "forbidden"]);
const LOAD_SHAPES: ReadonlySet<string> = new Set(["steady", "ramp", "spike"]);
const SLOW_WORK: ReadonlySet<string> = new Set(["cpu", "wait"]);

/** String config fields limited to a fixed set of values (mirrors types.ts). */
const CONFIG_ENUMS: Partial<Record<ComponentKind, Record<string, ReadonlySet<string>>>> = {
  database: { engine: new Set(["relational", "document", "graph", "vector"]) },
  cache: { engine: new Set(["redis", "memcached"]) },
  message_queue: { mode: new Set(["queue", "pubsub"]) },
};

/** Prefixes of the ids runVerification gives its checks. */
export const ENGINE_CHECK_PREFIXES = ["placement-", "topo-", "nfr-"];

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const EDGE_SHORTHAND = /^\s*([\w-]+)\s*->\s*([\w-]+)\s*:\s*([a-z_]+)\s*$/;

function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function defaultConfig(kind: ComponentKind): Obj {
  return COMPONENT_CATALOG.find((c) => c.kind === kind)!.defaultConfig as Obj;
}

/** Small typed readers that throw `<file>: <path>: <problem>`. */
function reader(file: string) {
  const fail = (path: string, problem: string): never => {
    throw new Error(`${file}: ${path || "(root)"}: ${problem}`);
  };
  const at = (path: string, key: string | number) =>
    typeof key === "number" ? `${path}[${key}]` : path ? `${path}.${key}` : key;

  const obj = (v: unknown, path: string, allowedKeys: string[]): Obj => {
    if (!isObj(v)) return fail(path, "expected a mapping");
    for (const k of Object.keys(v)) {
      if (!allowedKeys.includes(k)) fail(at(path, k), "unknown field");
    }
    return v;
  };
  const str = (v: unknown, path: string): string =>
    typeof v === "string" && v.trim() ? v : fail(path, "expected a non-empty string");
  const slug = (v: unknown, path: string): string => {
    const s = str(v, path);
    return SLUG.test(s) ? s : fail(path, `"${s}" must be lowercase kebab-case`);
  };
  const num = (v: unknown, path: string, min = 0): number =>
    typeof v === "number" && Number.isFinite(v) && v >= min
      ? v
      : fail(path, `expected a number >= ${min}`);
  const list = (v: unknown, path: string): unknown[] =>
    Array.isArray(v) ? v : fail(path, "expected a list");
  const optList = (v: unknown, path: string): unknown[] => (v === undefined ? [] : list(v, path));
  const oneOf = <T extends string>(
    v: unknown,
    path: string,
    allowed: ReadonlySet<string>,
    what: string,
  ): T =>
    typeof v === "string" && allowed.has(v)
      ? (v as T)
      : fail(path, `unknown ${what} ${JSON.stringify(v)}`);
  const unique = (ids: string[], path: string, what: string) => {
    const seen = new Set<string>();
    ids.forEach((id, i) => {
      if (seen.has(id)) fail(at(path, i), `duplicate ${what} "${id}"`);
      seen.add(id);
    });
  };

  return { fail, at, obj, str, slug, num, list, optList, oneOf, unique };
}

type Reader = ReturnType<typeof reader>;

/** Config overrides may only use fields the kind's default config has, with the same types. */
function checkConfigShape(r: Reader, value: unknown, shape: Obj, path: string) {
  const overrides = r.obj(
    value,
    path,
    Object.keys(shape).filter((k) => k !== "kind"),
  );
  for (const [key, v] of Object.entries(overrides)) {
    const expected = shape[key];
    const p = r.at(path, key);
    if (isObj(expected)) {
      checkConfigShape(r, v, expected, p);
    } else if (typeof v !== typeof expected) {
      r.fail(p, `expected a ${typeof expected}`);
    }
  }
}

function readRequirement(r: Reader, raw: unknown, path: string): BriefRequirement {
  const o = r.obj(raw, path, ["id", "text", "feature"]);
  const fp = r.at(path, "feature");
  const f = r.obj(o.feature, fp, [
    "name",
    "description",
    "resources",
    "targetRpm",
    "computeMsPerRequest",
    "backgroundWorkMs",
    "pollingRpm",
    "fileRpm",
    "writeRpm",
  ]);
  const rp = r.at(fp, "resources");
  const res = r.obj(f.resources, rp, ["memoryGb", "vcpus", "storageGb"]);
  return {
    id: r.slug(o.id, r.at(path, "id")),
    text: r.str(o.text, r.at(path, "text")),
    feature: {
      name: r.str(f.name, r.at(fp, "name")),
      description: f.description === undefined ? "" : r.str(f.description, r.at(fp, "description")),
      resources: {
        memoryGb: r.num(res.memoryGb, r.at(rp, "memoryGb")),
        vcpus: r.num(res.vcpus, r.at(rp, "vcpus")),
        storageGb: r.num(res.storageGb, r.at(rp, "storageGb")),
      },
      targetRpm: r.num(f.targetRpm, r.at(fp, "targetRpm")),
      computeMsPerRequest: r.num(f.computeMsPerRequest, r.at(fp, "computeMsPerRequest"), 1),
      ...(f.backgroundWorkMs === undefined
        ? {}
        : { backgroundWorkMs: r.num(f.backgroundWorkMs, r.at(fp, "backgroundWorkMs"), 1) }),
      ...(f.pollingRpm === undefined ? {} : { pollingRpm: r.num(f.pollingRpm, r.at(fp, "pollingRpm"), 1) }),
      ...(f.fileRpm === undefined ? {} : { fileRpm: r.num(f.fileRpm, r.at(fp, "fileRpm"), 1) }),
      ...(f.writeRpm === undefined ? {} : { writeRpm: r.num(f.writeRpm, r.at(fp, "writeRpm"), 1) }),
    },
  };
}

/** The load simulation's default scenario (SPEC-dataflow-sim.md); every field optional. */
function readLoad(r: Reader, raw: unknown, frIds: string[], slowIds: ReadonlySet<string>, path: string): BriefLoad {
  const o = r.obj(raw, path, ["requests", "windowSeconds", "shape", "features"]);
  const intIn = (v: unknown, p: string, min: number, max: number): number =>
    Number.isInteger(v) && (v as number) >= min && (v as number) <= max
      ? (v as number)
      : r.fail(p, `expected a whole number from ${min} to ${max}`);
  const load: BriefLoad = {};
  if (o.requests !== undefined) load.requests = intIn(o.requests, r.at(path, "requests"), 1_000, 1_000_000);
  if (o.windowSeconds !== undefined) {
    load.windowSeconds = intIn(o.windowSeconds, r.at(path, "windowSeconds"), 60, 3_600);
  }
  if (o.shape !== undefined) load.shape = r.oneOf<LoadShape>(o.shape, r.at(path, "shape"), LOAD_SHAPES, "shape");
  if (o.features !== undefined) {
    const fp = r.at(path, "features");
    const features = r.obj(o.features, fp, frIds);
    load.features = {};
    for (const [id, value] of Object.entries(features)) {
      const p = r.at(fp, id);
      const f = r.obj(value, p, ["writeShare", "dbMs", "batch", "slowWork", "apiMs", "slowMs"]);
      const entry: BriefLoadFeature = {};
      if (f.writeShare !== undefined) {
        const share = r.num(f.writeShare, r.at(p, "writeShare"));
        entry.writeShare = share <= 1 ? share : r.fail(r.at(p, "writeShare"), "expected a share from 0 to 1");
      }
      if (f.dbMs !== undefined) {
        const ms = r.num(f.dbMs, r.at(p, "dbMs"));
        entry.dbMs = ms > 0 ? ms : r.fail(r.at(p, "dbMs"), "expected a number > 0");
      }
      if (f.batch !== undefined) entry.batch = intIn(f.batch, r.at(p, "batch"), 1, 1_000);
      if (f.slowWork !== undefined) {
        entry.slowWork = r.oneOf<SlowWork>(f.slowWork, r.at(p, "slowWork"), SLOW_WORK, "slowWork");
      }
      if (f.apiMs !== undefined) {
        const ms = f.apiMs;
        entry.apiMs =
          typeof ms === "number" && Number.isFinite(ms) && ms >= 1 && ms <= 60_000
            ? ms
            : r.fail(r.at(p, "apiMs"), "expected a number of ms from 1 to 60,000");
      }
      if (f.slowMs !== undefined) {
        // Only a time for slow work the engine knows about (SPEC-brief-load-rollout.md).
        if (!slowIds.has(id)) r.fail(r.at(p, "slowMs"), "only for a feature with backgroundWorkMs");
        const ms = f.slowMs;
        entry.slowMs =
          typeof ms === "number" && Number.isFinite(ms) && ms >= 1 && ms <= 600_000
            ? ms
            : r.fail(r.at(p, "slowMs"), "expected a number of ms from 1 to 600,000");
      }
      load.features[id] = entry;
    }
  }
  return load;
}

function readNfr(r: Reader, raw: unknown, path: string): NonFunctionalRequirements {
  const o = r.obj(raw, path, [
    "maxLatencyMs",
    "minThroughputRpm",
    "minAvailabilityPct",
    "maxMonthlyCostUsd",
  ]);
  const avail = r.num(o.minAvailabilityPct, r.at(path, "minAvailabilityPct"));
  if (avail > 100) r.fail(r.at(path, "minAvailabilityPct"), "must be at most 100");
  return {
    maxLatencyMs: r.num(o.maxLatencyMs, r.at(path, "maxLatencyMs"), 1),
    minThroughputRpm: r.num(o.minThroughputRpm, r.at(path, "minThroughputRpm")),
    minAvailabilityPct: avail,
    maxMonthlyCostUsd:
      o.maxMonthlyCostUsd == null
        ? null
        : r.num(o.maxMonthlyCostUsd, r.at(path, "maxMonthlyCostUsd")),
  };
}

function readRule(r: Reader, raw: unknown, path: string): Rule {
  if (!isObj(raw)) return r.fail(path, "expected a mapping");
  const id = r.slug(raw.id, r.at(path, "id"));
  if (ENGINE_CHECK_PREFIXES.some((p) => id.startsWith(p))) {
    r.fail(r.at(path, "id"), `"${id}" clashes with engine check ids (${ENGINE_CHECK_PREFIXES.join(", ")})`);
  }
  const severity = r.oneOf<Rule["severity"]>(raw.severity, r.at(path, "severity"), SEVERITIES, "severity");
  const title = r.str(raw.title, r.at(path, "title"));
  const why = r.str(raw.why, r.at(path, "why"));

  if (raw.type === "component") {
    const o = r.obj(raw, path, ["id", "title", "type", "kind", "min", "minConfig", "severity", "why"]);
    const kind = r.oneOf<NodeMatcher>(o.kind, r.at(path, "kind"), MATCHERS, "kind");
    const minConfig: Record<string, number> = {};
    if (o.minConfig !== undefined) {
      const mp = r.at(path, "minConfig");
      const shape = KINDS.has(kind) ? defaultConfig(kind as ComponentKind) : null;
      const mc = r.obj(
        o.minConfig,
        mp,
        shape ? Object.keys(shape).filter((k) => typeof shape[k] === "number") : [],
      );
      for (const [k, v] of Object.entries(mc)) minConfig[k] = r.num(v, r.at(mp, k));
    }
    return {
      id,
      title,
      type: "component",
      kind,
      min: o.min === undefined ? 1 : r.num(o.min, r.at(path, "min"), 1),
      minConfig,
      severity,
      why,
    };
  }

  if (raw.type === "edge") {
    const o = r.obj(raw, path, ["id", "title", "type", "mode", "from", "to", "protocols", "severity", "why"]);
    const pp = r.at(path, "protocols");
    const matchers = (v: unknown, p: string): NodeMatcher[] => {
      if (!Array.isArray(v)) return [r.oneOf<NodeMatcher>(v, p, MATCHERS, "kind")];
      if (v.length === 0) r.fail(p, "expected at least one kind");
      return v.map((m, i) => r.oneOf<NodeMatcher>(m, r.at(p, i), MATCHERS, "kind"));
    };
    return {
      id,
      title,
      type: "edge",
      mode: r.oneOf(o.mode, r.at(path, "mode"), EDGE_MODES, "mode"),
      from: matchers(o.from, r.at(path, "from")),
      to: matchers(o.to, r.at(path, "to")),
      protocols:
        o.protocols === undefined
          ? null
          : r.list(o.protocols, pp).map((p, i) =>
              r.oneOf<EdgeProtocol>(p, r.at(pp, i), PROTOCOLS, "protocol"),
            ),
      severity,
      why,
    };
  }

  return r.fail(r.at(path, "type"), `unknown rule type ${JSON.stringify(raw.type)}`);
}

/** Feature fields a twist may change, read as readRequirement reads them. */
function readFeatureChange(r: Reader, raw: unknown, path: string): BriefFeatureChange {
  const f = r.obj(raw, path, [
    "resources",
    "targetRpm",
    "computeMsPerRequest",
    "backgroundWorkMs",
    "pollingRpm",
    "fileRpm",
    "writeRpm",
  ]);
  const change: BriefFeatureChange = {};
  if (f.resources !== undefined) {
    const rp = r.at(path, "resources");
    const res = r.obj(f.resources, rp, ["memoryGb", "vcpus", "storageGb"]);
    change.resources = {
      memoryGb: r.num(res.memoryGb, r.at(rp, "memoryGb")),
      vcpus: r.num(res.vcpus, r.at(rp, "vcpus")),
      storageGb: r.num(res.storageGb, r.at(rp, "storageGb")),
    };
  }
  if (f.targetRpm !== undefined) change.targetRpm = r.num(f.targetRpm, r.at(path, "targetRpm"));
  for (const key of ["computeMsPerRequest", "backgroundWorkMs", "pollingRpm", "fileRpm", "writeRpm"] as const) {
    if (f[key] !== undefined) change[key] = r.num(f[key], r.at(path, key), 1);
  }
  return change;
}

/** Partial targets, each read as readNfr reads it. */
function readNfrChange(r: Reader, raw: unknown, path: string): Partial<NonFunctionalRequirements> {
  const o = r.obj(raw, path, ["maxLatencyMs", "minThroughputRpm", "minAvailabilityPct", "maxMonthlyCostUsd"]);
  const nfr: Partial<NonFunctionalRequirements> = {};
  if (o.maxLatencyMs !== undefined) nfr.maxLatencyMs = r.num(o.maxLatencyMs, r.at(path, "maxLatencyMs"), 1);
  if (o.minThroughputRpm !== undefined) {
    nfr.minThroughputRpm = r.num(o.minThroughputRpm, r.at(path, "minThroughputRpm"));
  }
  if (o.minAvailabilityPct !== undefined) {
    const avail = r.num(o.minAvailabilityPct, r.at(path, "minAvailabilityPct"));
    if (avail > 100) r.fail(r.at(path, "minAvailabilityPct"), "must be at most 100");
    nfr.minAvailabilityPct = avail;
  }
  if (o.maxMonthlyCostUsd !== undefined) {
    nfr.maxMonthlyCostUsd =
      o.maxMonthlyCostUsd === null ? null : r.num(o.maxMonthlyCostUsd, r.at(path, "maxMonthlyCostUsd"));
  }
  return nfr;
}

/**
 * A brief's twist (SPEC-brief-twist.md, A). Ids are checked against the brief's, and the
 * twist's load against the requirements and slow work stage 2 will have.
 */
function readTwist(
  r: Reader,
  raw: unknown,
  brief: Pick<Brief, "functionalRequirements" | "rules">,
  path: string,
): BriefTwist {
  const o = r.obj(raw, path, [
    "title",
    "summary",
    "outOfScope",
    "features",
    "functionalRequirements",
    "nfr",
    "rules",
    "load",
    "reflection",
  ]);
  const twist: BriefTwist = { title: r.str(o.title, r.at(path, "title")), summary: r.str(o.summary, r.at(path, "summary")) };

  if (o.outOfScope !== undefined) {
    const p = r.at(path, "outOfScope");
    twist.outOfScope = r.list(o.outOfScope, p).map((s, i) => r.str(s, r.at(p, i)));
  }

  const frIds = brief.functionalRequirements.map((fr) => fr.id);
  if (o.features !== undefined) {
    const p = r.at(path, "features");
    const features = r.obj(o.features, p, frIds);
    twist.features = {};
    for (const [id, value] of Object.entries(features)) {
      twist.features[id] = readFeatureChange(r, value, r.at(p, id));
    }
  }

  if (o.functionalRequirements !== undefined) {
    const p = r.at(path, "functionalRequirements");
    const seen = new Set(frIds);
    twist.functionalRequirements = r.list(o.functionalRequirements, p).map((fr, i) => {
      const req = readRequirement(r, fr, r.at(p, i));
      if (seen.has(req.id)) r.fail(r.at(p, i), `duplicate requirement id "${req.id}"`);
      seen.add(req.id);
      return req;
    });
  }

  if (o.nfr !== undefined) twist.nfr = readNfrChange(r, o.nfr, r.at(path, "nfr"));

  if (o.rules !== undefined) {
    const p = r.at(path, "rules");
    const seen = new Set(brief.rules.map((rule) => rule.id));
    twist.rules = r.list(o.rules, p).map((rule, i) => {
      const read = readRule(r, rule, r.at(p, i));
      if (seen.has(read.id)) r.fail(r.at(p, i), `duplicate rule id "${read.id}"`);
      seen.add(read.id);
      return read;
    });
  }

  if (o.load !== undefined) {
    // Stage 2's requirements, with the slow work the twist adds.
    const stage2 = [
      ...brief.functionalRequirements.map((fr) => ({
        id: fr.id,
        feature: { ...fr.feature, ...twist.features?.[fr.id] },
      })),
      ...(twist.functionalRequirements ?? []),
    ];
    twist.load = readLoad(
      r,
      o.load,
      stage2.map((fr) => fr.id),
      new Set(stage2.filter((fr) => fr.feature.backgroundWorkMs !== undefined).map((fr) => fr.id)),
      r.at(path, "load"),
    );
  }

  if (o.reflection !== undefined) {
    const p = r.at(path, "reflection");
    twist.reflection = r.list(o.reflection, p).map((s, i) => r.str(s, r.at(p, i)));
  }
  return twist;
}

/** A fixture's or design file's `stage`, applied to `brief` (SPEC-brief-twist.md, F and G). */
function readStage(r: Reader, raw: unknown, brief: Brief): Brief {
  if (raw === undefined) return brief;
  if (raw !== "twist") return r.fail("stage", 'expected "twist"');
  if (brief.stage) return brief;
  return brief.twist ? applyTwist(brief) : r.fail("stage", `the "${brief.id}" brief has no twist`);
}

export function validateBrief(raw: unknown, file: string): Brief {
  const r = reader(file);
  const o = r.obj(raw, "", [
    "id",
    "title",
    "tagline",
    "source",
    "summary",
    "outOfScope",
    "functionalRequirements",
    "nfr",
    "rules",
    "reflection",
    "load",
    "twist",
  ]);

  const frs = r.list(o.functionalRequirements, "functionalRequirements");
  if (frs.length === 0) r.fail("functionalRequirements", "needs at least one requirement");
  const functionalRequirements = frs.map((fr, i) =>
    readRequirement(r, fr, r.at("functionalRequirements", i)),
  );
  r.unique(functionalRequirements.map((fr) => fr.id), "functionalRequirements", "requirement id");

  const rules = r.optList(o.rules, "rules").map((rule, i) => readRule(r, rule, r.at("rules", i)));
  r.unique(rules.map((rule) => rule.id), "rules", "rule id");

  return {
    id: r.slug(o.id, "id"),
    title: r.str(o.title, "title"),
    tagline: r.str(o.tagline, "tagline"),
    source: r.str(o.source, "source"),
    summary: r.str(o.summary, "summary"),
    outOfScope: r.optList(o.outOfScope, "outOfScope").map((s, i) => r.str(s, r.at("outOfScope", i))),
    functionalRequirements,
    nfr: readNfr(r, o.nfr, "nfr"),
    rules,
    reflection: r.optList(o.reflection, "reflection").map((s, i) => r.str(s, r.at("reflection", i))),
    ...(o.load === undefined
      ? {}
      : {
          load: readLoad(
            r,
            o.load,
            functionalRequirements.map((fr) => fr.id),
            new Set(functionalRequirements.filter((fr) => fr.feature.backgroundWorkMs !== undefined).map((fr) => fr.id)),
            "load",
          ),
        }),
    ...(o.twist === undefined ? {} : { twist: readTwist(r, o.twist, { functionalRequirements, rules }, "twist") }),
  };
}

function readPosition(r: Reader, v: unknown, path: string): { x: number; y: number } {
  if (!Array.isArray(v) || v.length !== 2 || !v.every((n) => typeof n === "number" && Number.isFinite(n))) {
    return r.fail(path, "expected [x, y] with two numbers");
  }
  return { x: v[0], y: v[1] };
}

function readDesign(r: Reader, raw: unknown, frIds: string[], path: string): CompactDesign {
  const o = r.obj(raw, path, ["nodes", "edges", "placements"]);

  const np = r.at(path, "nodes");
  const nodes: CompactNode[] = r.list(o.nodes, np).map((n, i) => {
    const p = r.at(np, i);
    const no = r.obj(n, p, ["id", "kind", "label", "purpose", "at", "config"]);
    const kind = r.oneOf<ComponentKind>(no.kind, r.at(p, "kind"), KINDS, "kind");
    if (no.config !== undefined) {
      const cp = r.at(p, "config");
      checkConfigShape(r, no.config, defaultConfig(kind), cp);
      for (const [field, allowed] of Object.entries(CONFIG_ENUMS[kind] ?? {})) {
        const v = (no.config as Obj)[field];
        if (v !== undefined) r.oneOf(v, r.at(cp, field), allowed, field);
      }
      // One set of limits for import, the store and the inspector (SPEC-config-bounds.md).
      for (const [field, value] of numericConfigFields(no.config as Obj)) {
        const problem = configProblem(kind, field, value);
        if (problem) r.fail(field.split(".").reduce((at, key) => r.at(at, key), cp), problem);
      }
    }
    return {
      id: r.slug(no.id, r.at(p, "id")),
      kind,
      label: no.label === undefined ? null : r.str(no.label, r.at(p, "label")),
      purpose: no.purpose === undefined ? null : r.str(no.purpose, r.at(p, "purpose")),
      position: no.at === undefined ? null : readPosition(r, no.at, r.at(p, "at")),
      config: (no.config as Obj | undefined) ?? {},
    };
  });
  r.unique(nodes.map((n) => n.id), np, "node id");
  const byId = new Map(nodes.map((n) => [n.id, n]));

  const ep = r.at(path, "edges");
  const edges: CompactEdge[] = r.optList(o.edges, ep).map((e, i) => {
    const p = r.at(ep, i);
    // Unquoted `- a -> b : http` parses as the one-key mapping { "a -> b": "http" };
    // a quoted string works too.
    const text =
      isObj(e) && Object.keys(e).length === 1
        ? `${Object.keys(e)[0]} : ${String(Object.values(e)[0])}`
        : e;
    const m = typeof text === "string" ? EDGE_SHORTHAND.exec(text) : null;
    if (!m) return r.fail(p, `expected "source -> target : protocol", got ${JSON.stringify(e)}`);
    const [, source, target, protocol] = m;
    if (!byId.has(source)) r.fail(p, `unknown node "${source}"`);
    if (!byId.has(target)) r.fail(p, `unknown node "${target}"`);
    // The canvas refuses these too (SPEC-config-bounds.md).
    if (source === target) r.fail(p, `an edge can't connect "${source}" to itself`);
    return {
      id: `${source}->${target}`,
      source,
      target,
      protocol: r.oneOf<EdgeProtocol>(protocol, p, PROTOCOLS, "protocol"),
    };
  });
  r.unique(edges.map((e) => e.id), ep, "edge");

  const pp = r.at(path, "placements");
  const po = o.placements === undefined ? {} : r.obj(o.placements, pp, frIds);
  const placements: Record<string, string> = {};
  for (const [frId, nodeId] of Object.entries(po)) {
    const p = r.at(pp, frId);
    const node = byId.get(r.str(nodeId, p));
    if (!node) r.fail(p, `unknown node ${JSON.stringify(nodeId)}`);
    else if (!isComputeKind(node.kind)) r.fail(p, `"${node.id}" is ${node.kind}; features go on compute`);
    placements[frId] = nodeId as string;
  }

  return { nodes, edges, placements };
}

function readExpectation(r: Reader, raw: unknown, brief: Brief, path: string): FixtureExpectation {
  const o = r.obj(raw, path, ["pass", "fails", "warns"]);
  const ruleIds = new Set(brief.rules.map((rule) => rule.id));
  const ids = (key: "fails" | "warns") => {
    const p = r.at(path, key);
    return r.optList(o[key], p).map((v, i) => {
      const id = r.str(v, r.at(p, i));
      if (!ruleIds.has(id) && !ENGINE_CHECK_PREFIXES.some((pre) => id.startsWith(pre))) {
        r.fail(r.at(p, i), `"${id}" is not a rule id in this brief or an engine check id`);
      }
      return id;
    });
  };
  const fails = ids("fails");
  const warns = ids("warns");
  const pass = o.pass === true;
  if (o.pass !== undefined && typeof o.pass !== "boolean") r.fail(r.at(path, "pass"), "expected true or false");
  if (pass && fails.length > 0) r.fail(path, "pass: true cannot also list fails");
  if (!pass && fails.length === 0 && warns.length === 0) {
    r.fail(path, "needs pass: true, or at least one id under fails or warns");
  }
  return { pass, fails, warns };
}

export function validateFixture(raw: unknown, stageOne: Brief, file: string, name: string): Fixture {
  const r = reader(file);
  const o = r.obj(raw, "", ["description", "stage", "design", "expect", "knownGap"]);
  // A twist fixture is checked against the stage-2 brief (SPEC-brief-twist.md, G).
  const brief = readStage(r, o.stage, stageOne);
  return {
    name,
    description: r.str(o.description, "description"),
    ...(o.stage === undefined ? {} : { stage: "twist" as const }),
    design: readDesign(
      r,
      o.design,
      brief.functionalRequirements.map((fr) => fr.id),
      "design",
    ),
    expect: readExpectation(r, o.expect, brief, "expect"),
    knownGap: o.knownGap == null ? null : r.str(o.knownGap, "knownGap"),
  };
}

export type DesignFile = {
  /** The challenge the design is for; null for a sandbox design */
  brief: Brief | null;
  functionalRequirements: BriefRequirement[];
  nfr: NonFunctionalRequirements;
  design: CompactDesign;
};

/**
 * Read an exported design or a fixture. `challenge: <id>` picks that brief; a sandbox
 * file carries its own requirements and targets; a file with neither (a fixture) is for
 * the current challenge, in its current stage. `stage: twist` opens the challenge's stage
 * 2 (SPEC-brief-twist.md, F). Fixture-only keys are accepted and ignored.
 */
export function validateDesignFile(
  raw: unknown,
  briefs: Brief[],
  currentBriefId: string | null,
  file: string,
  currentStage: "twist" | null = null,
): DesignFile {
  const r = reader(file);
  const o = r.obj(raw, "", [
    "challenge",
    "stage",
    "functionalRequirements",
    "nfr",
    "design",
    "description",
    "expect",
    "knownGap",
  ]);

  let brief: Brief | null;
  let functionalRequirements: BriefRequirement[];
  let nfr: NonFunctionalRequirements;
  if (o.challenge !== undefined) {
    const id = r.str(o.challenge, "challenge");
    const found = briefs.find((b) => b.id === id) ?? r.fail("challenge", `no challenge called ${JSON.stringify(id)}`);
    brief = readStage(r, o.stage, found);
    if (o.functionalRequirements !== undefined) {
      r.fail("functionalRequirements", "not allowed with challenge; the brief sets the requirements");
    }
    if (o.nfr !== undefined) r.fail("nfr", "not allowed with challenge; the brief sets the targets");
    ({ functionalRequirements, nfr } = brief);
  } else if (o.functionalRequirements !== undefined) {
    if (o.stage !== undefined) r.fail("stage", "only allowed with challenge; the sandbox has no stages");
    brief = null;
    functionalRequirements = r
      .list(o.functionalRequirements, "functionalRequirements")
      .map((fr, i) => readRequirement(r, fr, r.at("functionalRequirements", i)));
    r.unique(functionalRequirements.map((fr) => fr.id), "functionalRequirements", "requirement id");
    nfr = readNfr(r, o.nfr, "nfr");
  } else {
    if (o.nfr !== undefined) r.fail("nfr", "only allowed with functionalRequirements");
    const current = briefs.find((b) => b.id === currentBriefId);
    if (!current) {
      throw new Error(`${file}: This design has no requirements. Pick its challenge first, then import it.`);
    }
    // The current stage, unless the file asks for stage 2.
    brief = readStage(r, o.stage ?? (currentStage ?? undefined), current);
    ({ functionalRequirements, nfr } = brief);
  }

  const design = readDesign(
    r,
    o.design,
    functionalRequirements.map((fr) => fr.id),
    "design",
  );
  return { brief, functionalRequirements, nfr, design };
}
