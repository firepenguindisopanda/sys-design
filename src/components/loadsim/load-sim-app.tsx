"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Brief } from "@/lib/challenges/types";
import { loadHandoff } from "@/lib/loadsim/handoff";
import { missingForLoad } from "@/lib/loadsim/readiness";
import { simulateLoad } from "@/lib/loadsim/model";
import { toggleOutage, type Outage } from "@/lib/loadsim/outages";
import { defaultScenario, featureLoads } from "@/lib/loadsim/scenario";
import { pickSurprise, surpriseCandidates } from "@/lib/loadsim/surprise";
import type { Scenario } from "@/lib/loadsim/types";
import { LoadSimView, type LoadSimState, type SimDesign } from "./load-sim-view";
import { NodeStatsTable } from "./node-stats-table";
import { OutageList, outageAnnouncement } from "./outage-list";
import { PlaybackContext, createPlaybackStore, usePlaybackLoop } from "./playback";
import { PlaybackBar } from "./playback-bar";
import { RunSummary, announcementFor } from "./run-summary";
import { ScenarioControls } from "./scenario-controls";
import { SimCanvas } from "./sim-canvas";
import {
  SurprisePanel,
  concealing,
  isSurprise,
  markSurprise,
  questionsAnnouncement,
  type SurpriseChoice,
  type SurpriseState,
} from "./surprise-panel";

const NO_CHOICE: SurpriseChoice = { nodeId: null, outcome: null };

/**
 * The /simulate page. The design comes from the editor through session storage, which
 * only the browser has, so the first render (and the prerendered page) says "Loading".
 */
export function LoadSimApp({ briefs }: { briefs: Brief[] }) {
  const [state, setState] = useState<LoadSimState>({ status: "loading" });

  useEffect(() => {
    let next: LoadSimState;
    try {
      const result = loadHandoff(window.sessionStorage, briefs);
      next =
        "loaded" in result
          ? { status: "ready", design: result.loaded }
          : "empty" in result
            ? { status: "empty" }
            : { status: "error", message: result.error };
    } catch {
      next = { status: "error", message: "Your browser blocked session storage, so the design can't be read." };
    }
    setState(next);
  }, [briefs]);

  // A design that isn't ready (including one with too many routes, which would freeze the
  // tab) never reaches the model; the view says what's missing (SPEC-loadsim-route-scale.md).
  const ready = useMemo(
    () =>
      state.status === "ready" &&
      missingForLoad(state.design.nodes, state.design.edges, state.design.features).length === 0,
    [state],
  );

  if (state.status !== "ready" || !ready) return <LoadSimView state={state} />;
  return <ReadyPage key={state.design.brief?.id ?? "sandbox"} state={state} design={state.design} />;
}

/** A design to simulate: runs the model for the scenario and plays it back. */
function ReadyPage({ state, design }: { state: LoadSimState; design: SimDesign }) {
  const defaults = useMemo(() => defaultScenario(design.brief), [design.brief]);
  const [scenario, setScenario] = useState<Scenario>(defaults);
  // Components the student switched off (SPEC-loadsim-failures.md); a new scenario clears them.
  const [outages, setOutages] = useState<Outage[]>([]);
  // A surprise outage (SPEC-surprise-outages.md): hidden until the student answers.
  const [surprise, setSurprise] = useState<SurpriseState | null>(null);
  const [choice, setChoice] = useState<SurpriseChoice>(NO_CHOICE);
  const hidden = concealing(surprise);
  const changed = useRef<"scenario" | "outages">("scenario");
  const onScenario = useCallback((next: Scenario) => {
    changed.current = "scenario";
    setScenario(next);
    setOutages([]);
    setSurprise(null);
  }, []);
  // The run without outages is kept, so a switch-off runs the model once, not twice.
  const plain = useMemo(
    () =>
      simulateLoad({
        nodes: design.nodes,
        edges: design.edges,
        features: design.features,
        scenario,
        loads: featureLoads(design.features, design.brief),
      }),
    [design, scenario],
  );
  const run = useMemo(
    () =>
      outages.length === 0
        ? plain
        : simulateLoad({
            nodes: design.nodes,
            edges: design.edges,
            features: design.features,
            scenario,
            loads: featureLoads(design.features, design.brief),
            outages,
            baseline: plain,
          }),
    [design, scenario, outages, plain],
  );

  const [playback] = useState(createPlaybackStore);
  usePlaybackLoop(playback);

  // Tell screen readers when playback reaches the first saturation, and when it ends.
  // Subscribed before the reset below, so a saturation at 0:00 is announced too.
  const [announcement, setAnnouncement] = useState("");
  useEffect(
    () =>
      playback.subscribe((now, before) => {
        // Going back (a new run, Restart or seeking earlier) starts the story again.
        // A changed outage carries on from the same moment, so its story carries on too.
        const restarted = now.frameCount !== before.frameCount && changed.current !== "outages";
        const previous = now.step < before.step || restarted ? -1 : before.step;
        const message = announcementFor(previous, now.step, run);
        // While a surprise is hidden, the end of playback opens the questions instead of
        // reading out what was served.
        if (message && !(hidden && message.startsWith("Playback finished"))) setAnnouncement(message);
      }),
    [playback, run, hidden],
  );
  // The questions open when playback reaches the end.
  const watching = surprise?.phase === "watching";
  useEffect(() => {
    if (!watching) return;
    return playback.subscribe((now, before) => {
      const last = now.frameCount - 1;
      if (now.frameCount > 1 && now.step >= last && before.step < last) {
        setSurprise((s) => (s?.phase === "watching" ? { phase: "asking", outage: s.outage } : s));
        setAnnouncement(questionsAnnouncement(true));
      }
    });
  }, [playback, watching]);
  // A new scenario plays from the start; a changed outage carries on from where it is.
  useEffect(() => {
    if (changed.current === "outages") playback.getState().resize(run.frames.length);
    else playback.getState().reset(run.frames.length);
  }, [playback, run]);

  const label = useCallback(
    (id: string) => design.nodes.find((n) => n.id === id)?.data.label ?? id,
    [design.nodes],
  );
  const changeOutages = useCallback((next: Outage[]) => {
    changed.current = "outages";
    setOutages(next);
    // Removing an answered surprise's outage puts the section back to its start.
    setSurprise((s) => (s && !next.some((o) => isSurprise(s, o)) ? null : s));
  }, []);

  const candidates = useMemo(() => surpriseCandidates(design.nodes), [design.nodes]);
  const startSurprise = useCallback(() => {
    const outage = pickSurprise(design.nodes, plain, Math.random);
    if (!outage) return;
    // Like a new scenario, it plays from the start.
    changed.current = "scenario";
    setOutages([outage]);
    setSurprise({ phase: "watching", outage });
    setChoice(NO_CHOICE);
    setAnnouncement("Surprise outage started. Playing from 0:00.");
  }, [design.nodes, plain]);
  const answer = useCallback(
    (given: SurpriseChoice | null) => {
      if (!surprise) return;
      changed.current = "outages";
      setSurprise({ phase: "answered", outage: surprise.outage, result: markSurprise(run, design.nodes, surprise.outage, given) });
      setAnnouncement(`It was ${label(surprise.outage.nodeId)}.`);
    },
    [surprise, run, design.nodes, label],
  );
  const onToggle = useCallback(
    (nodeId: string) => {
      const t = playback.getState().step * run.dtSeconds;
      const next = toggleOutage(outages, nodeId, t);
      const nowOff = next.some((o) => o.nodeId === nodeId && o.offAt <= t && (o.onAt === null || t < o.onAt));
      changeOutages(next);
      setAnnouncement(outageAnnouncement(label(nodeId), nowOff, t));
    },
    [playback, run.dtSeconds, outages, changeOutages, label],
  );

  return (
    <PlaybackContext.Provider value={playback}>
      <LoadSimView
        state={state}
        canvas={<SimCanvas design={design} run={run} onToggle={hidden ? undefined : onToggle} concealOff={hidden} />}
        table={hidden ? undefined : <NodeStatsTable run={run} nodes={design.nodes} />}
        panel={
          <div className="space-y-5 p-4">
            <ScenarioControls scenario={scenario} defaults={defaults} onChange={onScenario} sandbox={!design.brief} />
            <PlaybackBar dtSeconds={run.dtSeconds} windowSteps={run.windowSteps} />
            <SurprisePanel
              surprise={surprise}
              candidates={candidates}
              run={run}
              choice={choice}
              label={label}
              onChoice={setChoice}
              onStart={startSurprise}
              onAnswerNow={() => {
                setSurprise((s) => (s?.phase === "watching" ? { phase: "asking", outage: s.outage } : s));
                setAnnouncement(questionsAnnouncement(false));
              }}
              onCheck={() => answer(choice)}
              onShowMe={() => answer(null)}
              onWatchAgain={() => playback.getState().reset(run.frames.length)}
            />
            {hidden ? (
              <p className="text-sm text-slate-500">The summary appears once you&apos;ve said what went down.</p>
            ) : (
              <>
                <OutageList
                  outages={outages}
                  label={label}
                  onRemove={(o) => changeOutages(outages.filter((x) => x !== o))}
                  onClear={() => changeOutages([])}
                  isSurprise={(o) => isSurprise(surprise, o)}
                />
                <RunSummary run={run} />
              </>
            )}
            <p aria-live="polite" className="sr-only">
              {announcement}
            </p>
          </div>
        }
      />
    </PlaybackContext.Provider>
  );
}
