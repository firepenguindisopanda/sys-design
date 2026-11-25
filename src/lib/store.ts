"use client";

import {
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type XYPosition,
} from "@xyflow/react";
import { create } from "zustand";
import { COMPONENT_CATALOG, DEFAULT_CAPACITIES } from "./catalog";
import { clampPatch, isPlainObject } from "./config-limits";
import { createStyledEdge, styleEdgeForProtocol } from "./edges";
import { evaluateRules } from "./challenges/rules";
import { applyTwist } from "./challenges/twist";
import { layoutByRole } from "./layout";
import { defaultProtocol, freeSpot } from "./placement";
import type { LoadedDesign } from "./challenges/design-file";
import type { Brief, RuleResult } from "./challenges/types";
import { stageRules, type HintSteps } from "./hints";
import { canPlaceFeature, runVerification } from "./simulation";
import { fingerprint, hasUnsavedWork, type Fingerprint, type ReplaceableState } from "./unsaved";
import type {
  CheckStatus,
  ComponentKind,
  DesignNodeData,
  EdgeProtocol,
  FeatureBlock,
  FunctionalRequirement,
  NonFunctionalRequirements,
  VerificationResult,
} from "./types";

export type SimNode = Node<DesignNodeData>;

/** A replace or clear waiting for the student to confirm it. */
export type PendingReplace = {
  kind: "replace" | "clear";
  /** One sentence saying what will happen */
  description: string;
  run: () => void;
};

type SimulatorState = {
  nodes: SimNode[];
  edges: Edge[];
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  /** Protocol applied to the next connection drawn on the canvas */
  pendingProtocol: EdgeProtocol;
  functionalReqs: FunctionalRequirement[];
  features: FeatureBlock[];
  nfr: NonFunctionalRequirements;
  verification: VerificationResult | null;
  /** The design as it was when `verification` ran; null with no result */
  verifiedFingerprint: Fingerprint | null;
  /** True when the design has changed in a way that could alter the last result */
  resultsAreStale: () => boolean;
  /** Active challenge brief; null in the sandbox */
  challenge: Brief | null;
  /** Brief rule results from the last verification in a challenge */
  ruleResults: RuleResult[] | null;
  /**
   * Hints opened per brief rule id. Kept until the challenge is left, restarted or
   * replaced; not part of either fingerprint, so it is never stale or unsaved work.
   */
  hintSteps: HintSteps;
  /** Open the title of the next hidden failing rule, in brief order */
  revealNextHint: () => void;
  /** Open the next step of a rule's hint, up to its fix */
  advanceHint: (ruleId: string) => void;
  /** Raised whenever the whole design is replaced, so the canvas re-fits the view */
  layoutVersion: number;
  /**
   * The positions a Tidy layout replaced, while Undo tidy can still put them back: until the
   * design changes in any way its fingerprint sees (SPEC-auto-layout.md)
   */
  tidyUndo: TidyUndo | null;
  /** Lay the design out in columns by role; returns how many columns, 0 on an empty canvas */
  tidyLayout: () => number;
  /** Put every node back where it was before the last Tidy layout */
  undoTidy: () => void;
  /** Centre of the visible canvas in flow coordinates; null until the canvas reports it */
  viewCentre: { x: number; y: number } | null;
  setViewCentre: (centre: { x: number; y: number } | null) => void;
  onNodesChange: (changes: NodeChange<SimNode>[]) => void;
  onEdgesChange: (changes: EdgeChange[]) => void;
  onConnect: (connection: Connection) => void;
  /** Add a node at `at` (its top-left, from a drop), or at a free spot in view */
  addComponent: (kind: ComponentKind, at?: { x: number; y: number }) => void;
  selectNode: (id: string | null) => void;
  selectEdge: (id: string | null) => void;
  setPendingProtocol: (protocol: EdgeProtocol) => void;
  updateNodeData: (id: string, patch: Partial<DesignNodeData>) => void;
  updateNodeConfig: (id: string, configPatch: Record<string, unknown>) => void;
  updateEdge: (
    edgeId: string,
    patch: {
      protocol?: EdgeProtocol;
      label?: string;
      source?: string;
      target?: string;
    },
  ) => void;
  reverseEdge: (edgeId: string) => void;
  deleteEdge: (edgeId: string) => void;
  /** Remove a node and its edges, unplace its features and clear the selection. */
  deleteNode: (id: string) => void;
  addFunctionalRequirement: (text: string) => void;
  removeFunctionalRequirement: (id: string) => void;
  updateFeature: (id: string, patch: Partial<FeatureBlock>) => void;
  placeFeature: (featureId: string, nodeId: string | null) => { ok: boolean; reason?: string };
  setNfr: (patch: Partial<NonFunctionalRequirements>) => void;
  runVerification: () => void;
  loadDemo: () => void;
  loadFanInDemo: () => void;
  clearCanvas: () => void;
  startChallenge: (brief: Brief) => void;
  /**
   * Move a challenge to its twist's stage 2 (SPEC-brief-twist.md, D): the canvas stays,
   * the requirements and targets change, and the results go. Only in stage 1 of a brief
   * with a twist; the results panel offers it when twistOffered() says so.
   */
  takeTwist: () => void;
  leaveChallenge: () => void;
  /** Replace the canvas with an imported design, in its challenge or the sandbox */
  loadDesign: (loaded: LoadedDesign) => void;
  /** The design as last loaded or exported */
  baseline: Fingerprint;
  /** True when replacing the canvas would lose changes made since the baseline */
  hasUnsavedWork: () => boolean;
  /**
   * True on a page load nobody has touched yet: the starting demo, unchanged, with no
   * result. Only then may the editor bring back the design last sent to /simulate.
   */
  isFreshStart: () => boolean;
  /** Take the current design as the baseline (after an export) */
  markSaved: () => void;
  pendingReplace: PendingReplace | null;
  /** Run `run` now if nothing would be lost; otherwise wait for confirmReplace */
  requestReplace: (kind: PendingReplace["kind"], description: string, run: () => void) => void;
  confirmReplace: () => void;
  cancelReplace: () => void;
};

let seq = 1;
const uid = (prefix: string) => `${prefix}-${seq++}`;

/** Like uid, but skips ids already in use (an imported design may hold any of them). */
function freshId(prefix: string, taken: string[]): string {
  const used = new Set(taken);
  let id = uid(prefix);
  while (used.has(id)) id = uid(prefix);
  return id;
}

function createNode(
  kind: ComponentKind,
  position: { x: number; y: number },
  id = uid(kind),
): SimNode {
  const item = COMPONENT_CATALOG.find((c) => c.kind === kind)!;
  return {
    id,
    type: "designNode",
    position,
    data: {
      label: item.label,
      componentKind: kind,
      purpose: item.description.split(".")[0] ?? item.label,
      config: structuredClone(item.defaultConfig),
    },
  };
}

const demoSeed = (): Pick<
  SimulatorState,
  | "nodes"
  | "edges"
  | "functionalReqs"
  | "features"
  | "nfr"
  | "verification"
  | "verifiedFingerprint"
  | "selectedNodeId"
  | "selectedEdgeId"
  | "pendingProtocol"
> => {
  seq = 1;
  const mobile = createNode("mobile", { x: 20, y: 20 });
  mobile.data.label = "Mobile app";
  const desktop = createNode("desktop", { x: 20, y: 140 });
  desktop.data.label = "Desktop web";
  const iot = createNode("iot", { x: 20, y: 260 });
  iot.data.label = "Campus IoT";
  const cdn = createNode("cdn", { x: 240, y: 40 });
  const staticNode = createNode("static_hosting", { x: 240, y: 160 });
  const lb = createNode("load_balancer", { x: 460, y: 100 });
  const paas = createNode("paas", { x: 680, y: 40 });
  paas.data.label = "Programme API";
  paas.data.purpose = "Search & admin API";
  if (paas.data.config.kind === "paas") {
    paas.data.config.appType = "express";
    paas.data.config.hosting = "digitalocean-apps";
    paas.data.config.capacity = { ...DEFAULT_CAPACITIES.paas };
  }
  const cache = createNode("cache", { x: 920, y: 0 });
  cache.data.label = "Read cache";
  if (cache.data.config.kind === "cache") {
    cache.data.config.engine = "redis";
    cache.data.config.memoryGb = 2;
  }
  const db = createNode("database", { x: 920, y: 160 });
  db.data.label = "Programme Graph DB";
  if (db.data.config.kind === "database") {
    db.data.config.engine = "graph";
    db.data.config.replicas = 2;
    db.data.config.shards = 1;
  }
  const objects = createNode("object_storage", { x: 680, y: 240 });
  objects.data.label = "CSV uploads";
  const queue = createNode("message_queue", { x: 460, y: 280 });
  queue.data.label = "Upload events";
  if (queue.data.config.kind === "message_queue") {
    queue.data.config.mode = "pubsub";
  }

  const browseId = uid("feat");
  const adminId = uid("feat");
  const features: FeatureBlock[] = [
    {
      id: browseId,
      name: "Browse / search programmes",
      description: "High-traffic search client queries",
      resources: { memoryGb: 1.5, vcpus: 1, storageGb: 2 },
      targetRpm: 120,
      computeMsPerRequest: 40,
      placedOnNodeId: paas.id,
    },
    {
      id: adminId,
      name: "Admin CSV upload",
      description: "Upload programmes and manage rollbacks",
      resources: { memoryGb: 1, vcpus: 0.5, storageGb: 4 },
      targetRpm: 10,
      computeMsPerRequest: 80,
      placedOnNodeId: paas.id,
    },
  ];

  return {
    nodes: [mobile, desktop, iot, cdn, staticNode, lb, paas, cache, db, objects, queue],
    edges: [
      createStyledEdge(
        {
          id: "e-mobile-cdn",
          source: mobile.id,
          target: cdn.id,
          sourceHandle: "s-right-0",
          targetHandle: "t-left-0",
        },
        "http",
      ),
      createStyledEdge(
        {
          id: "e-desktop-static",
          source: desktop.id,
          target: staticNode.id,
          sourceHandle: "s-right-1",
          targetHandle: "t-left-1",
        },
        "http",
      ),
      createStyledEdge(
        {
          id: "e-iot-queue",
          source: iot.id,
          target: queue.id,
          sourceHandle: "s-right-2",
          targetHandle: "t-left-0",
        },
        "websocket",
      ),
      createStyledEdge(
        { id: "e-cdn-static", source: cdn.id, target: staticNode.id },
        "http",
      ),
      // Clients reach the API through the load balancer, not through the static site: a
      // static site only serves files, and passing requests on made it a hop (a warning).
      createStyledEdge(
        {
          id: "e-desktop-lb",
          source: desktop.id,
          target: lb.id,
          sourceHandle: "s-right-0",
          targetHandle: "t-left-2",
        },
        "http",
      ),
      createStyledEdge({ id: "e-cdn-lb", source: cdn.id, target: lb.id }, "http"),
      createStyledEdge({ id: "e-lb-paas", source: lb.id, target: paas.id }, "http"),
      createStyledEdge(
        {
          id: "e-paas-db",
          source: paas.id,
          target: db.id,
          sourceHandle: "s-right-2",
          targetHandle: "t-left-2",
        },
        "db",
      ),
      createStyledEdge({ id: "e-paas-cache", source: paas.id, target: cache.id }, "db"),
      createStyledEdge(
        { id: "e-paas-ws", source: paas.id, target: staticNode.id },
        "websocket",
      ),
      createStyledEdge(
        { id: "e-paas-objects", source: paas.id, target: objects.id },
        "http",
      ),
      createStyledEdge(
        { id: "e-paas-queue", source: paas.id, target: queue.id },
        "http",
      ),
    ],
    functionalReqs: [
      {
        id: uid("freq"),
        text: "Browse programmes and search by requirements",
        featureId: browseId,
      },
      {
        id: uid("freq"),
        text: "Admin uploads programmes via CSV and can rollback",
        featureId: adminId,
      },
    ],
    features,
    nfr: {
      maxLatencyMs: 500,
      minThroughputRpm: 100,
      minAvailabilityPct: 99.5,
      maxMonthlyCostUsd: 250,
    },
    verification: null,
    verifiedFingerprint: null,
    selectedNodeId: null,
    selectedEdgeId: null,
    pendingProtocol: "http",
  };
};

/** Five compute replicas writing to one shared database — fan-in demo. */
const fanInSeed = (): ReturnType<typeof demoSeed> => {
  seq = 1;
  const db = createNode("database", { x: 640, y: 200 });
  db.data.label = "Shared primary DB";
  if (db.data.config.kind === "database") {
    db.data.config.engine = "relational";
    db.data.config.replicas = 3;
    db.data.config.shards = 1;
  }

  const vms = [0, 1, 2, 3, 4].map((i) => {
    const n = createNode("vm", { x: 120, y: 40 + i * 100 });
    n.data.label = `API replica ${i + 1}`;
    if (n.data.config.kind === "vm") {
      n.data.config.capacity = { ...DEFAULT_CAPACITIES.vm };
      n.data.config.appType = "express";
    }
    return n;
  });

  const featId = uid("feat");
  return {
    nodes: [...vms, db],
    edges: vms.map((vm, i) =>
      createStyledEdge(
        {
          id: `e-vm${i}-db`,
          source: vm.id,
          target: db.id,
          sourceHandle: `s-right-${i % 5}`,
          targetHandle: `t-left-${i % 5}`,
        },
        "db",
      ),
    ),
    functionalReqs: [
      {
        id: uid("freq"),
        text: "Write path shared across five compute replicas",
        featureId: featId,
      },
    ],
    features: [
      {
        id: featId,
        name: "Shared write API",
        description: "Fan-in writes from replicas to one database",
        resources: { memoryGb: 1, vcpus: 0.5, storageGb: 1 },
        targetRpm: 200,
        computeMsPerRequest: 30,
        placedOnNodeId: vms[0]!.id,
      },
    ],
    nfr: {
      maxLatencyMs: 500,
      minThroughputRpm: 150,
      minAvailabilityPct: 99.5,
      maxMonthlyCostUsd: 400,
    },
    verification: null,
    verifiedFingerprint: null,
    selectedNodeId: null,
    selectedEdgeId: null,
    pendingProtocol: "db",
  };
};

const SEVERITY: Record<CheckStatus, number> = { pass: 0, warn: 1, fail: 2 };

/** A brief's requirements as the store's requirement list. */
function requirementList(brief: Brief): FunctionalRequirement[] {
  return brief.functionalRequirements.map((fr) => ({
    id: `freq-${fr.id}`,
    text: fr.text,
    featureId: fr.id,
  }));
}

/** Fresh canvas for a challenge: the brief's requirements as unplaced features. */
function challengeSeed(brief: Brief) {
  return {
    challenge: brief,
    ruleResults: null,
    hintSteps: {},
    nodes: [],
    edges: [],
    functionalReqs: requirementList(brief),
    features: brief.functionalRequirements.map(
      (fr): FeatureBlock => ({ id: fr.id, ...fr.feature, placedOnNodeId: null }),
    ),
    nfr: { ...brief.nfr },
    verification: null,
    verifiedFingerprint: null,
    selectedNodeId: null,
    selectedEdgeId: null,
  };
}

/** A load's state plus its baseline, so freshly loaded work never counts as unsaved. */
function withBaseline<T extends ReplaceableState>(seed: T): T & { baseline: Fingerprint } {
  return { ...seed, baseline: fingerprint(seed) };
}

/** Features stay placed only on nodes that still exist. */
function unplaceMissing(features: FeatureBlock[], nodes: SimNode[]): FeatureBlock[] {
  const ids = new Set(nodes.map((n) => n.id));
  return features.map((f) =>
    f.placedOnNodeId && !ids.has(f.placedOnNodeId) ? { ...f, placedOnNodeId: null } : f,
  );
}

/** The design every page load starts with, kept to recognise an untouched editor. */
const startSeed = withBaseline(demoSeed());

/** Where each node was before a Tidy layout, and the design's canvas fingerprint after it. */
export type TidyUndo = { before: Record<string, XYPosition>; after: string };

export const useSimulatorStore = create<SimulatorState>((set, get) => ({
  ...startSeed,
  challenge: null,
  ruleResults: null,
  hintSteps: {},
  pendingReplace: null,
  layoutVersion: 0,
  tidyUndo: null,

  tidyLayout: () => {
    const { nodes, edges } = get();
    if (nodes.length === 0) return 0;
    const positions = layoutByRole(nodes, edges);
    const tidied = nodes.map((n) => ({ ...n, position: positions.get(n.id)! }));

// Undo tidy lasts until the design changes: a move, an edit, a connection, a deletion. The
// canvas fingerprint sees all of those and ignores selection and measured sizes, so
// clicking a node keeps the undo. It's only computed while an undo is possible, and the
// first change clears it, so a drag pays for it once.
useSimulatorStore.subscribe((s) => {
  if (s.tidyUndo && fingerprint(s).canvas !== s.tidyUndo.after) useSimulatorStore.setState({ tidyUndo: null });
});
    set({
      nodes: tidied,
      tidyUndo: {
        before: Object.fromEntries(nodes.map((n) => [n.id, n.position])),
        after: fingerprint({ ...get(), nodes: tidied }).canvas,
      },
      layoutVersion: get().layoutVersion + 1,
    });
    return new Set([...positions.values()].map((p) => p.x)).size;
  },

  undoTidy: () => {
    const undo = get().tidyUndo;
    if (!undo || fingerprint(get()).canvas !== undo.after) return set({ tidyUndo: null });
    set({
      nodes: get().nodes.map((n) => ({ ...n, position: undo.before[n.id] ?? n.position })),
      tidyUndo: null,
      layoutVersion: get().layoutVersion + 1,
    });
  },
  viewCentre: null,

  setViewCentre: (centre) => set({ viewCentre: centre }),

  onNodesChange: (changes) => {
    const nodes = applyNodeChanges(changes, get().nodes) as SimNode[];
    set({ nodes, features: unplaceMissing(get().features, nodes) });
  },

  onEdgesChange: (changes) => {
    set({ edges: applyEdgeChanges(changes, get().edges) });
    const selected = get().selectedEdgeId;
    if (selected && !get().edges.some((e) => e.id === selected)) {
      set({ selectedEdgeId: null });
    }
  },

  onConnect: (connection) => {
    const kindOf = (id: string | null) =>
      get().nodes.find((n) => n.id === id)?.data.componentKind;
    const protocol = defaultProtocol(
      kindOf(connection.source),
      kindOf(connection.target),
      get().pendingProtocol,
    );
    const edge = createStyledEdge(
      {
        ...connection,
        source: connection.source!,
        target: connection.target!,
        sourceHandle: connection.sourceHandle ?? undefined,
        targetHandle: connection.targetHandle ?? undefined,
      },
      protocol,
    );
    set({
      edges: [...get().edges, edge],
      selectedEdgeId: edge.id,
      selectedNodeId: null,
    });
  },

  addComponent: (kind, at) => {
    const { nodes, viewCentre } = get();
    const offset = nodes.length * 24;
    const position =
      at ??
      (viewCentre ? freeSpot(viewCentre, nodes) : { x: 120 + offset, y: 100 + (offset % 160) });
    const node = createNode(kind, position, freshId(kind, nodes.map((n) => n.id)));
    set({
      nodes: [...get().nodes, node],
      selectedNodeId: node.id,
      selectedEdgeId: null,
    });
  },

  selectNode: (id) => set({ selectedNodeId: id, selectedEdgeId: id ? null : get().selectedEdgeId }),

  selectEdge: (id) => set({ selectedEdgeId: id, selectedNodeId: id ? null : get().selectedNodeId }),

  setPendingProtocol: (protocol) => set({ pendingProtocol: protocol }),

  updateNodeData: (id, patch) =>
    set({
      nodes: get().nodes.map((n) =>
        n.id === id ? { ...n, data: { ...n.data, ...patch } } : n,
      ),
    }),

  updateNodeConfig: (id, configPatch) =>
    set({
      nodes: get().nodes.map((n) => {
        if (n.id !== id) return n;
        // Numbers are clamped to the shared limits, and NaN or Infinity is dropped so the
        // field keeps its value (SPEC-config-bounds.md). Nested objects (compute capacity)
        // merge field by field, so a dropped field isn't lost.
        const patch = clampPatch(n.data.componentKind, configPatch);
        const config: Record<string, unknown> = { ...n.data.config };
        for (const [key, value] of Object.entries(patch)) {
          const old = config[key];
          config[key] =
            isPlainObject(value) && isPlainObject(old) ? { ...old, ...value } : value;
        }
        return { ...n, data: { ...n.data, config: config as DesignNodeData["config"] } };
      }),
    }),

  updateEdge: (edgeId, patch) =>
    set({
      edges: get().edges.map((e) => {
        if (e.id !== edgeId) return e;
        const next = {
          ...e,
          source: patch.source ?? e.source,
          target: patch.target ?? e.target,
        };
        const protocol = patch.protocol ?? ((e.data as { protocol?: EdgeProtocol })?.protocol ?? "http");
        const label =
          patch.label !== undefined
            ? patch.label
            : ((e.data as { label?: string })?.label ?? undefined);
        return styleEdgeForProtocol(next, protocol, label);
      }),
    }),

  reverseEdge: (edgeId) =>
    set({
      edges: get().edges.map((e) => {
        if (e.id !== edgeId) return e;
        const protocol = ((e.data as { protocol?: EdgeProtocol })?.protocol ?? "http") as EdgeProtocol;
        const label = (e.data as { label?: string })?.label;
        return styleEdgeForProtocol(
          { ...e, source: e.target, target: e.source },
          protocol,
          label,
        );
      }),
    }),

  deleteEdge: (edgeId) =>
    set({
      edges: get().edges.filter((e) => e.id !== edgeId),
      selectedEdgeId: get().selectedEdgeId === edgeId ? null : get().selectedEdgeId,
    }),

  deleteNode: (id) => {
    if (!get().nodes.some((n) => n.id === id)) return;
    const nodes = get().nodes.filter((n) => n.id !== id);
    set({
      nodes,
      edges: get().edges.filter((e) => e.source !== id && e.target !== id),
      features: unplaceMissing(get().features, nodes),
      selectedNodeId: null,
      selectedEdgeId: null,
    });
  },

  addFunctionalRequirement: (text) => {
    if (get().challenge) return; // a challenge's requirements are fixed
    const featureId = freshId("feat", get().features.map((f) => f.id));
    const reqId = freshId("freq", get().functionalReqs.map((r) => r.id));
    const feature: FeatureBlock = {
      id: featureId,
      name: text.slice(0, 48) || "New feature",
      description: text,
      resources: { memoryGb: 1, vcpus: 0.5, storageGb: 1 },
      targetRpm: 50,
      computeMsPerRequest: 50,
      placedOnNodeId: null,
    };
    set({
      functionalReqs: [...get().functionalReqs, { id: reqId, text, featureId }],
      features: [...get().features, feature],
    });
  },

  removeFunctionalRequirement: (id) => {
    if (get().challenge) return;
    const req = get().functionalReqs.find((r) => r.id === id);
    set({
      functionalReqs: get().functionalReqs.filter((r) => r.id !== id),
      features: get().features.filter((f) => f.id !== req?.featureId),
    });
  },

  updateFeature: (id, patch) => {
    if (get().challenge) return; // feature numbers come from the brief
    set({
      features: get().features.map((f) => (f.id === id ? { ...f, ...patch } : f)),
    });
  },

  placeFeature: (featureId, nodeId) => {
    const { features, nodes } = get();
    const feature = features.find((f) => f.id === featureId);
    if (!feature) return { ok: false, reason: "Feature not found" };
    if (nodeId === null) {
      set({
        features: features.map((f) =>
          f.id === featureId ? { ...f, placedOnNodeId: null } : f,
        ),
      });
      return { ok: true };
    }
    const node = nodes.find((n) => n.id === nodeId);
    if (!node) return { ok: false, reason: "Node not found" };
    if (!canPlaceFeature(node, feature, features)) {
      return {
        ok: false,
        reason: "Not enough remaining memory, vCPUs, or storage on that compute instance.",
      };
    }
    set({
      features: features.map((f) =>
        f.id === featureId ? { ...f, placedOnNodeId: nodeId } : f,
      ),
    });
    return { ok: true };
  },

  setNfr: (patch) => {
    if (get().challenge) return; // brief targets are fixed in a challenge
    set({ nfr: { ...get().nfr, ...patch } });
  },

  runVerification: () => {
    const { nodes, edges, features, nfr, challenge } = get();
    const verification = runVerification(nodes, edges, features, nfr);
    if (!challenge) {
      set({
        verification,
        ruleResults: null,
        verifiedFingerprint: fingerprint(get(), { forResults: true }),
      });
      return;
    }
    // In a challenge the brief's rules count too: overall is the worst of both.
    const ruleResults = evaluateRules(challenge, nodes, edges);
    const overall = [verification.overall, ...ruleResults.map((r) => r.status)].reduce(
      (a, b) => (SEVERITY[b] > SEVERITY[a] ? b : a),
    );
    set({
      verification: { ...verification, overall },
      ruleResults,
      verifiedFingerprint: fingerprint(get(), { forResults: true }),
    });
  },

  loadDemo: () =>
    set({
      ...withBaseline(demoSeed()),
      challenge: null,
      ruleResults: null,
      hintSteps: {},
      layoutVersion: get().layoutVersion + 1,
      tidyUndo: null,
    }),

  loadFanInDemo: () =>
    set({
      ...withBaseline(fanInSeed()),
      challenge: null,
      ruleResults: null,
      hintSteps: {},
      layoutVersion: get().layoutVersion + 1,
      tidyUndo: null,
    }),

  clearCanvas: () =>
    set({
      nodes: [],
      edges: [],
      features: unplaceMissing(get().features, []),
      selectedNodeId: null,
      selectedEdgeId: null,
      verification: null,
      verifiedFingerprint: null,
      ruleResults: null,
      tidyUndo: null,
    }),

  startChallenge: (brief) =>
    set({ ...withBaseline(challengeSeed(brief)), layoutVersion: get().layoutVersion + 1, tidyUndo: null }),

  takeTwist: () => {
    const { challenge, features, baseline } = get();
    if (!challenge?.twist || challenge.stage) return;
    const stage2 = applyTwist(challenge);
    const placed = new Map(features.map((f) => [f.id, f.placedOnNodeId]));
    const next = {
      challenge: stage2,
      functionalReqs: requirementList(stage2),
      // Features keep their placements; new ones start unplaced.
      features: stage2.functionalRequirements.map(
        (fr): FeatureBlock => ({ id: fr.id, ...fr.feature, placedOnNodeId: placed.get(fr.id) ?? null }),
      ),
      nfr: { ...stage2.nfr },
      // The old results were for requirements that no longer exist.
      verification: null,
      ruleResults: null,
      verifiedFingerprint: null,
    };
    // The new requirements aren't unsaved work; the student's canvas still is. The canvas
    // fingerprint lists placements, so a saved canvas stays saved with the new features.
    const savedCanvas = fingerprint(get()).canvas === baseline.canvas;
    const after = fingerprint({ ...get(), ...next });
    set({ ...next, baseline: { canvas: savedCanvas ? after.canvas : baseline.canvas, rest: after.rest } });
  },

  leaveChallenge: () =>
    set({
      ...withBaseline(demoSeed()),
      challenge: null,
      ruleResults: null,
      hintSteps: {},
      layoutVersion: get().layoutVersion + 1,
      tidyUndo: null,
    }),

  loadDesign: ({ brief, nodes, edges, features, functionalReqs, nfr }) =>
    set({
      challenge: brief,
      ruleResults: null,
      hintSteps: {},
      ...withBaseline({ nodes, edges, functionalReqs, features, nfr }),
      verification: null,
      verifiedFingerprint: null,
      selectedNodeId: null,
      selectedEdgeId: null,
      layoutVersion: get().layoutVersion + 1,
      tidyUndo: null,
    }),

  revealNextHint: () => {
    const { ruleResults, hintSteps } = get();
    const next = ruleResults && stageRules(ruleResults, hintSteps).nextHiddenId;
    if (next) set({ hintSteps: { ...hintSteps, [next]: 1 } });
  },

  advanceHint: (ruleId) => {
    const step = get().hintSteps[ruleId];
    if (!step || step === 3) return;
    set({ hintSteps: { ...get().hintSteps, [ruleId]: (step + 1) as 2 | 3 } });
  },

  hasUnsavedWork: () => hasUnsavedWork(get(), get().baseline),

  isFreshStart: () =>
    get().layoutVersion === 0 &&
    get().challenge === null &&
    get().verification === null &&
    !hasUnsavedWork(get(), startSeed.baseline),

  resultsAreStale: () => {
    const recorded = get().verifiedFingerprint;
    if (!get().verification || !recorded) return false;
    const now = fingerprint(get(), { forResults: true });
    return now.canvas !== recorded.canvas || now.rest !== recorded.rest;
  },

  markSaved: () => set({ baseline: fingerprint(get()) }),

  requestReplace: (kind, description, run) => {
    if (get().hasUnsavedWork()) set({ pendingReplace: { kind, description, run } });
    else run();
  },

  confirmReplace: () => {
    const pending = get().pendingReplace;
    set({ pendingReplace: null });
    pending?.run();
  },

  cancelReplace: () => set({ pendingReplace: null }),
}));

/**
 * True when the results panel should offer the brief's twist (SPEC-brief-twist.md, C):
 * stage 1 of a brief with a twist, after a run that didn't fail, while its results are
 * current.
 */
export function twistOffered(s: Pick<SimulatorState, "challenge" | "verification" | "resultsAreStale">): boolean {
  return Boolean(
    s.challenge?.twist &&
      !s.challenge.stage &&
      s.verification &&
      s.verification.overall !== "fail" &&
      !s.resultsAreStale(),
  );
}
