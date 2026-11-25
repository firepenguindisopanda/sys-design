import type { Brief, BriefLoad } from "./types";

// A brief's twist and its stage 2 (SPEC-brief-twist.md, B). Stage 2 is an ordinary Brief,
// so the engine, rules, hints, design files and the load page need no special cases.

/** The brief's load block with the twist's merged over it, by feature. */
function mergeLoad(load: BriefLoad | undefined, change: BriefLoad | undefined): BriefLoad | undefined {
  if (!change) return load;
  const { features: changedFeatures, ...scenario } = change;
  const merged: BriefLoad = { ...load, ...scenario };
  if (load?.features || changedFeatures) {
    merged.features = { ...load?.features };
    for (const [id, entry] of Object.entries(changedFeatures ?? {})) {
      merged.features[id] = { ...load?.features?.[id], ...entry };
    }
  }
  return merged;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The stage-2 brief for a brief with a twist. Throws for a brief without one. */
export function applyTwist(brief: Brief): Brief {
  const twist = brief.twist;
  if (!twist) throw new Error(`Brief "${brief.id}" has no twist`);

  const functionalRequirements = brief.functionalRequirements.map((fr) => {
    const change = twist.features?.[fr.id];
    return change ? { ...fr, feature: { ...fr.feature, ...change } } : fr;
  });
  const load = mergeLoad(brief.load, twist.load);
  const changedRequirementIds = brief.functionalRequirements
    .filter(
      (fr, i) =>
        !same(fr.feature, functionalRequirements[i].feature) ||
        !same(brief.load?.features?.[fr.id], load?.features?.[fr.id]),
    )
    .map((fr) => fr.id);
  const added = twist.functionalRequirements ?? [];

  const stage2: Brief = {
    ...brief,
    outOfScope: twist.outOfScope ?? brief.outOfScope,
    functionalRequirements: [...functionalRequirements, ...added],
    nfr: { ...brief.nfr, ...twist.nfr },
    rules: [...brief.rules, ...(twist.rules ?? [])],
    reflection: [...brief.reflection, ...(twist.reflection ?? [])],
    stage: {
      title: twist.title,
      summary: twist.summary,
      newRequirementIds: added.map((fr) => fr.id),
      changedRequirementIds,
      base: brief,
    },
  };
  if (load) stage2.load = load;
  delete stage2.twist;
  return stage2;
}

/** The stage-1 brief, whichever stage `brief` is. */
export function baseBrief(brief: Brief): Brief {
  return brief.stage?.base ?? brief;
}

/** The brief a fixture is for: stage 2 for a twist fixture (SPEC-brief-twist.md, G). */
export function fixtureBrief(brief: Brief, fixture: { stage?: "twist" }): Brief {
  return fixture.stage === "twist" && !brief.stage ? applyTwist(brief) : brief;
}
