/** Test-only: logs with the events of plan-kind's worked examples (ark-package/4.8). */
import type { EventEnvelope } from "@nikovirtala/ledger";
import { IDS, issueEvent, issueFiles, openedData } from "./events.js";

const { A, B, C, D } = IDS;

/** A plan and a phase of it, as the plan kind will write them (design "A task"). */
export const PLAN = "plan:7hq2nx4c";
export const PHASE = "w7ax";
export const OTHER_PHASE = "k9d2";

/** A description with the sections of the task template, so template lint has nothing to say. */
export const taskBody = (title: string) =>
  `# ${title}\n\n## Goal\nDo the thing.\n\n## Done when\nThe thing is done.\n`;

const at = (n: number) => `2026-11-0${n}T10:00:00Z`;

/** `opened` of a task: `parent` is the plan, and `phase` is kept in the same event. */
export const openedInPlan = (id: string, title: string, phase: string, to = PLAN) =>
  issueEvent(id, "opened", {
    data: { ...openedData(title, to), phase },
    at: "2026-11-01T09:00:00Z",
  });

/** A `linked` event with `data` as the plan kind will write it. */
export const linked = (id: string, data: Record<string, unknown>, n: number): EventEnvelope =>
  issueEvent(id, "linked", { data, at: at(n) });

export const plain = (id: string, title: string) =>
  issueEvent(id, "opened", { data: openedData(title), at: "2026-11-01T09:00:00Z" });

/**
 * The events of the worked examples:
 *  - A: opened with `parent: plan:…` and a `phase`;
 *  - B: linked `part-of` the plan with a phase, then again with another phase;
 *  - C: linked `relates-to` the plan;
 *  - D: linked `part-of` the plan with a field no version of this one knows.
 */
export function planLinkFiles(): Record<string, string> {
  return issueFiles([
    {
      id: A,
      body: taskBody("Opened in a plan"),
      events: [openedInPlan(A, "Opened in a plan", PHASE)],
    },
    {
      id: B,
      body: taskBody("Moved between phases"),
      events: [
        plain(B, "Moved between phases"),
        linked(B, { to: PLAN, rel: "part-of", phase: PHASE }, 2),
        linked(B, { to: PLAN, rel: "part-of", phase: OTHER_PHASE }, 3),
      ],
    },
    {
      id: C,
      body: taskBody("Found on the way"),
      events: [plain(C, "Found on the way"), linked(C, { to: PLAN, rel: "relates-to" }, 2)],
    },
    {
      id: D,
      body: taskBody("Keeps what 0.1 doesn't know"),
      events: [
        plain(D, "Keeps what 0.1 doesn't know"),
        linked(D, { to: PLAN, rel: "part-of", phase: PHASE, milestone: "m1", weight: 3 }, 2),
      ],
    },
  ]);
}
