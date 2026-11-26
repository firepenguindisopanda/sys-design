import { Check, Shuffle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SECTION_LABEL } from "@/components/simulator/styles";
import type { Outage } from "@/lib/loadsim/outages";
import { SURPRISE_ANSWERS, surpriseKind, trueAnswer, type SurpriseKind } from "@/lib/loadsim/surprise";
import type { LoadRun, SimNode } from "@/lib/loadsim/types";

/**
 * Surprise outages on the load page (SPEC-surprise-outages.md): start one, watch, then say
 * what went down and what that did. The page holds the state; this section only shows it.
 */

export type SurpriseResult = {
  /** The component the student named; null after Show me */
  guessed: string | null;
  /** Whether they named the right component; null after Show me */
  nodeRight: boolean | null;
  /** Whether their "what did that do?" was right; null after Show me or a wrong component */
  outcomeRight: boolean | null;
  /** What really happened, in the words of the answers */
  trueOutcome: string;
  /** The outage's note from the summary */
  note: string;
};

export type SurpriseState =
  | { phase: "watching"; outage: Outage }
  | { phase: "asking"; outage: Outage }
  | { phase: "answered"; outage: Outage; result: SurpriseResult };

/** The student's answers so far. */
export type SurpriseChoice = { nodeId: string | null; outcome: 0 | 1 | null };

/** True while a surprise hasn't been answered: the page hides everything that would name it. */
export const concealing = (s: SurpriseState | null) => s !== null && s.phase !== "answered";

/** Whether a surprise outage is this one, by component and start (a later bring-back changes its end). */
export const isSurprise = (s: SurpriseState | null, o: Outage) =>
  s !== null && s.outage.nodeId === o.nodeId && s.outage.offAt === o.offAt;

/**
 * Marks the student's answers against the run with the surprise in it. `choice` null is
 * Show me: the outage is revealed without marking. The second answer only counts when the
 * first is right, since the answers on offer belong to the component they named.
 */
export function markSurprise(run: LoadRun, nodes: SimNode[], outage: Outage, choice: SurpriseChoice | null): SurpriseResult {
  const summary = run.summary.outages.find((o) => o.nodeId === outage.nodeId && o.offAt === outage.offAt);
  const node = nodes.find((n) => n.id === outage.nodeId);
  if (!summary || !node) throw new Error(`no surprise outage on ${outage.nodeId} in this run`);
  const truth = trueAnswer(summary, node, run);
  const trueOutcome = SURPRISE_ANSWERS[surpriseKind(node, run)][truth];
  if (!choice || choice.nodeId === null) {
    return { guessed: null, nodeRight: null, outcomeRight: null, trueOutcome, note: summary.note };
  }
  const nodeRight = choice.nodeId === outage.nodeId;
  return {
    guessed: choice.nodeId,
    nodeRight,
    outcomeRight: nodeRight && choice.outcome !== null ? choice.outcome === truth : null,
    trueOutcome,
    note: summary.note,
  };
}

/** Why a surprise can't start, or null when it can. */
export function cantStartReason(candidates: number): string | null {
  return candidates === 0
    ? "Nothing in this design can be switched off: only compute instances, databases, caches and workers can."
    : null;
}

const INTRO = "Something will go down at a random moment. Watch, then say what it was.";

function Mark({ right }: { right: boolean }) {
  return right ? (
    <Check aria-label="Right" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
  ) : (
    <X aria-label="Wrong" className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
  );
}

const radioRow = "flex items-start gap-2 rounded-md px-1 py-0.5 hover:bg-slate-50";
const legendClass = "mb-1 text-xs font-medium text-slate-800";

export function SurprisePanel({
  surprise,
  candidates,
  run,
  choice,
  label,
  onChoice,
  onStart,
  onAnswerNow,
  onCheck,
  onShowMe,
  onWatchAgain,
}: {
  surprise: SurpriseState | null;
  /** Every component a surprise can switch off, by label */
  candidates: SimNode[];
  run: LoadRun;
  choice: SurpriseChoice;
  label: (nodeId: string) => string;
  onChoice: (next: SurpriseChoice) => void;
  onStart: () => void;
  onAnswerNow: () => void;
  onCheck: () => void;
  onShowMe: () => void;
  onWatchAgain: () => void;
}) {
  const reason = cantStartReason(candidates.length);
  const chosen = candidates.find((n) => n.id === choice.nodeId) ?? null;
  const kind: SurpriseKind | null = chosen ? surpriseKind(chosen, run) : null;

  return (
    <section aria-labelledby="surprise-heading" className="space-y-2 text-sm text-slate-700">
      <h2 id="surprise-heading" className={SECTION_LABEL}>
        Surprise outage
      </h2>

      {surprise === null ? (
        <>
          <p id="surprise-intro">{reason ?? INTRO}</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 gap-1.5 text-xs"
            disabled={reason !== null}
            aria-describedby="surprise-intro"
            onClick={onStart}
          >
            <Shuffle className="h-3.5 w-3.5" aria-hidden />
            Start a surprise outage
          </Button>
        </>
      ) : surprise.phase === "watching" ? (
        <>
          <p>Something will go down at a random moment, or already has. Watch the gauges, then say what it was.</p>
          <p className="text-xs text-slate-500">The questions open when playback ends.</p>
          <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={onAnswerNow}>
            Answer now
          </Button>
        </>
      ) : surprise.phase === "asking" ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            onCheck();
          }}
        >
          <fieldset>
            <legend className={legendClass}>What went down?</legend>
            <div className="max-h-48 space-y-0.5 overflow-y-auto">
              {candidates.map((n) => (
                <label key={n.id} className={radioRow}>
                  <input
                    type="radio"
                    name="surprise-node"
                    value={n.id}
                    checked={choice.nodeId === n.id}
                    onChange={() => onChoice({ nodeId: n.id, outcome: null })}
                    className="mt-1 accent-teal-700"
                  />
                  <span>{n.data.label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {kind ? (
            <fieldset>
              <legend className={legendClass}>What did that do?</legend>
              <div className="space-y-0.5">
                {SURPRISE_ANSWERS[kind].map((text, i) => (
                  <label key={text} className={radioRow}>
                    <input
                      type="radio"
                      name="surprise-outcome"
                      value={i}
                      checked={choice.outcome === i}
                      onChange={() => onChoice({ ...choice, outcome: i as 0 | 1 })}
                      className="mt-1 accent-teal-700"
                    />
                    <span>{text}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}
          <div className="flex items-center gap-2">
            <Button
              type="submit"
              size="sm"
              className="h-7 text-xs"
              disabled={choice.nodeId === null || choice.outcome === null}
            >
              Check
            </Button>
            <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={onShowMe}>
              Show me
            </Button>
          </div>
        </form>
      ) : (
        <SurpriseResultCard
          result={surprise.result}
          actual={label(surprise.outage.nodeId)}
          label={label}
          onWatchAgain={onWatchAgain}
          onStart={onStart}
        />
      )}
    </section>
  );
}

function SurpriseResultCard({
  result,
  actual,
  label,
  onWatchAgain,
  onStart,
}: {
  result: SurpriseResult;
  actual: string;
  label: (nodeId: string) => string;
  onWatchAgain: () => void;
  onStart: () => void;
}) {
  return (
    <div className="space-y-2">
      <div className="space-y-1.5 rounded-md bg-slate-50 p-2 text-slate-800">
        {result.guessed === null ? (
          <p>It was {actual}.</p>
        ) : (
          <p className="flex gap-1.5">
            <Mark right={result.nodeRight!} />
            <span>
              You said {label(result.guessed)}. {result.nodeRight ? "Right." : `It was ${actual}.`}
            </span>
          </p>
        )}
        {result.outcomeRight === null ? (
          <p>What it did: {result.trueOutcome}</p>
        ) : (
          <p className="flex gap-1.5">
            <Mark right={result.outcomeRight} />
            <span>
              {result.outcomeRight ? "Right: " : "Not quite: "}
              {result.trueOutcome}
            </span>
          </p>
        )}
        <p className="text-slate-600">{result.note}</p>
      </div>
      <div className="flex items-center gap-2">
        <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={onWatchAgain}>
          Watch again
        </Button>
        <Button type="button" size="sm" variant="outline" className="h-7 gap-1.5 text-xs" onClick={onStart}>
          <Shuffle className="h-3.5 w-3.5" aria-hidden />
          Another surprise
        </Button>
      </div>
    </div>
  );
}

/** What a screen reader hears when the questions open. */
export function questionsAnnouncement(atEnd: boolean): string {
  return atEnd ? "Playback finished. What went down?" : "What went down?";
}
