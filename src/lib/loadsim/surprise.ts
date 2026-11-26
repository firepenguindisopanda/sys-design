import { isComputeKind } from "@/lib/catalog";
import { canSwitchOff, type Outage } from "./outages";
import type { LoadRun, OutageSummary, SimNode } from "./types";

/**
 * Surprise outages (SPEC-surprise-outages.md): the page switches off one component at a
 * random moment, and the student says what went down and what that did. Once picked, a
 * surprise is an ordinary outage, so only the pick is random.
 */

/** What the answers to "what did that do?" depend on. */
export type SurpriseKind = "pool" | "lone" | "database" | "cache" | "worker";

/** The two answers for each kind, in the order they're offered; `trueAnswer` picks one. */
export const SURPRISE_ANSWERS: Record<SurpriseKind, readonly [string, string]> = {
  pool: [
    "The rest of the pool took its share and coped.",
    "The rest of the pool took its share, but couldn't cope, and requests timed out.",
  ],
  lone: ["Its requests failed until the end.", "Another instance took its requests."],
  database: [
    "Reads carried on; writes failed until a replica took over.",
    "Everything that needed the database failed.",
  ],
  cache: [
    "Every read went to the database, which coped.",
    "Every read went to the database, which couldn't cope, and requests timed out.",
  ],
  worker: ["Jobs waited on the queue; none were lost.", "The jobs on its queue were lost."],
};

/** Every component a surprise can switch off, by label. */
export function surpriseCandidates(nodes: SimNode[]): SimNode[] {
  return nodes
    .filter((n) => canSwitchOff(n.data.componentKind))
    .sort((a, b) => a.data.label.localeCompare(b.data.label) || a.id.localeCompare(b.id));
}

/** Instances of every compute kind count as one kind, so the choice is between roles. */
const role = (kind: string) => (isComputeKind(kind) ? "instance" : kind);

/**
 * One surprise: a kind chosen evenly from the kinds in the design that can be switched
 * off, then a node of that kind, off from a step between 10% and 60% of the window for
 * the rest of the run. Null when nothing can be switched off.
 */
export function pickSurprise(
  nodes: SimNode[],
  run: Pick<LoadRun, "windowSteps" | "dtSeconds">,
  random: () => number,
): Outage | null {
  const candidates = surpriseCandidates(nodes);
  if (candidates.length === 0) return null;
  const roles = [...new Set(candidates.map((n) => role(n.data.componentKind)))].sort();
  const chosenRole = roles[Math.floor(random() * roles.length)];
  const ofRole = candidates.filter((n) => role(n.data.componentKind) === chosenRole);
  const node = ofRole[Math.floor(random() * ofRole.length)];
  const first = Math.ceil(0.1 * run.windowSteps);
  const last = Math.max(first, Math.floor(0.6 * run.windowSteps));
  const step = first + Math.floor(random() * (last - first + 1));
  return { nodeId: node.id, offAt: step * run.dtSeconds, onAt: null };
}

/** Which pair of answers fits a component: a compute instance is in a pool when it shares a load balancer. */
export function surpriseKind(node: SimNode, run: Pick<LoadRun, "graph">): SurpriseKind {
  const kind = node.data.componentKind;
  if (kind === "database") return "database";
  if (kind === "cache") return "cache";
  if (kind === "task_worker") return "worker";
  const pool = run.graph.pools.find((p) => p.includes(node.id)) ?? [];
  return pool.length >= 2 ? "pool" : "lone";
}

/**
 * Which of `SURPRISE_ANSWERS[surpriseKind(node, run)]` is true for this run, from the same
 * numbers as the outage's note.
 */
export function trueAnswer(outage: OutageSummary, node: SimNode, run: Pick<LoadRun, "graph">): 0 | 1 {
  const config = node.data.config;
  switch (surpriseKind(node, run)) {
    case "database":
      return config.kind === "database" && config.replicas >= 2 ? 0 : 1;
    case "pool":
    case "cache":
      return outage.failedElsewhere >= 0.5 ? 1 : 0;
    case "lone":
    case "worker":
      return 0;
  }
}
