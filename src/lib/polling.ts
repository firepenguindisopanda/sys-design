import type { Edge, Node } from "@xyflow/react";
import { isClientKind } from "./catalog";
import { getEdgeData } from "./edges";
import type { DesignNodeData, FeatureBlock } from "./types";

// Which features clients have to poll (SPEC-sync-and-polling.md). One rule, shared by the
// engine's throughput check and the load page (SPEC-loadsim-polling.md), so the two can't
// disagree. It lives apart from simulation.ts so the load page doesn't load the engine.

type SimNode = Node<DesignNodeData>;

/**
 * True when the node pushes to a client: SSE or Web Push to it, or a WebSocket with it,
 * directly or through a load balancer.
 */
export function pushesToClients(nodeId: string, edges: Edge[], byId: Map<string, SimNode>): boolean {
  const kind = (id: string) => byId.get(id)?.data.componentKind ?? "";
  const socketPeers = (id: string) =>
    edges
      .filter((e) => getEdgeData(e).protocol === "websocket" && (e.source === id || e.target === id))
      .map((e) => (e.source === id ? e.target : e.source));
  const pushes = edges.some((e) => {
    const { protocol } = getEdgeData(e);
    return (
      (protocol === "sse" || protocol === "web_push") &&
      e.source === nodeId &&
      isClientKind(kind(e.target))
    );
  });
  return (
    pushes ||
    socketPeers(nodeId).some(
      (peer) =>
        isClientKind(kind(peer)) ||
        (kind(peer) === "load_balancer" && socketPeers(peer).some((c) => isClientKind(kind(c)))),
    )
  );
}

/** The placed features with `pollingRpm` whose compute doesn't push to clients, in order. */
export function polledFeatures(nodes: SimNode[], edges: Edge[], features: FeatureBlock[]): FeatureBlock[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return features.filter(
    (f) => f.placedOnNodeId && f.pollingRpm && !pushesToClients(f.placedOnNodeId, edges, byId),
  );
}
