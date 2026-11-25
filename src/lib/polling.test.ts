import { describe, expect, it } from "vitest";
import { design, requirement } from "@/test/loadsim-designs";
import { polledFeatures } from "./polling";

// SPEC-loadsim-polling.md, A: one rule for "polled", shared by the engine and the load page.

const watch = requirement("watch", { targetRpm: 100, computeMsPerRequest: 5, pollingRpm: 400 });
const browse = requirement("browse", { targetRpm: 100, computeMsPerRequest: 5 });

function polledIds(edges: string[], placements: Record<string, string> = { watch: "api", browse: "api" }) {
  const d = design(
    [watch, browse],
    [
      ["phone", "mobile"],
      ["lb", "load_balancer"],
      ["api", "paas"],
    ],
    edges,
    placements,
  );
  return polledFeatures(d.nodes, d.edges, d.features).map((f) => f.id);
}

describe("polledFeatures", () => {
  it("counts a feature with pollingRpm whose compute doesn't push", () => {
    expect(polledIds(["phone -> api : http"])).toEqual(["watch"]);
  });

  it("is quiet for SSE or Web Push from the compute to a client", () => {
    expect(polledIds(["phone -> api : http", "api -> phone : sse"])).toEqual([]);
    expect(polledIds(["phone -> api : http", "api -> phone : web_push"])).toEqual([]);
  });

  it("still polls when the SSE arrow is drawn from the client", () => {
    expect(polledIds(["phone -> lb : http", "lb -> api : http", "phone -> api : sse"])).toEqual(["watch"]);
  });

  it("is quiet for a WebSocket with a client, directly or through a load balancer", () => {
    expect(polledIds(["phone -> api : websocket"])).toEqual([]);
    expect(polledIds(["phone -> lb : websocket", "lb -> api : websocket"])).toEqual([]);
  });

  it("leaves out an unplaced feature", () => {
    expect(polledIds(["phone -> api : http"], { browse: "api" })).toEqual([]);
  });
});
