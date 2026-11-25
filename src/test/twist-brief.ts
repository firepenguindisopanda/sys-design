import type { Brief, BriefTwist } from "@/lib/challenges/types";

/**
 * A twist for the link shortener, for tests only (SPEC-brief-twist.md). The real pilot
 * twist lives in its brief.yaml; this one stays fixed so the mechanism's tests don't move
 * when the pilot is calibrated.
 */
export const TEST_TWIST: BriefTwist = {
  title: "Click counts after all",
  summary: "Creators now want to see how many times each of their links was opened.",
  outOfScope: ["custom domains", "click analytics beyond a count per link"],
  features: { redirect: { backgroundWorkMs: 40 } },
  functionalRequirements: [
    {
      id: "view-clicks",
      text: "A staff member sees how many times each of their links was opened.",
      feature: {
        name: "View clicks",
        description: "Read the click counts for the staff member's links.",
        resources: { memoryGb: 0.5, vcpus: 0.5, storageGb: 0.5 },
        targetRpm: 30,
        computeMsPerRequest: 10,
      },
    },
  ],
  nfr: { maxMonthlyCostUsd: 320 },
  rules: [
    {
      id: "click-queue",
      title: "Clicks recorded off the redirect",
      type: "edge",
      mode: "required",
      from: ["compute"],
      to: ["message_queue"],
      protocols: null,
      severity: "fail",
      why: "Recording a click shouldn't make the redirect wait.",
    },
  ],
  load: { features: { redirect: { writeShare: 1 }, "view-clicks": { writeShare: 0, dbMs: 4 } } },
  reflection: ["What happens to the click counts if the worker is down for an hour?"],
};

/** The brief with the test twist added (stage 1). */
export function withTestTwist(brief: Brief): Brief {
  return { ...brief, twist: TEST_TWIST };
}

/** TEST_TWIST as it would be written in brief.yaml, before validation. */
export function rawTestTwist(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(TEST_TWIST, (k, v) => (k === "protocols" ? undefined : v)));
}

/** The brief with no twist at all, for the cases that need a brief without one. */
export function withoutTwist(brief: Brief): Brief {
  const copy = { ...brief };
  delete copy.twist;
  return copy;
}
