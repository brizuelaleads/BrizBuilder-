// Reading one figure out of Meta Insights `actions` / `action_values`.
// Dependency-free so it can be tested directly.

type MetaActionStat = { action_type?: unknown; value?: unknown };

function actionList(value: unknown): MetaActionStat[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is MetaActionStat => Boolean(entry) && typeof entry === "object")
    : [];
}

/**
 * One action's figure out of Meta's `actions` / `action_values` list.
 *
 * Meta reports a Schedule conversion under several overlapping types at once
 * (`schedule_total` is the roll-up of the website, app and offline variants),
 * so the roll-up is preferred and the variants are never added together: the
 * largest single variant is the safe floor when no roll-up came back.
 */
export function readMetaAction(
  list: unknown,
  exact: string,
  family: RegExp | null,
  parse: (value: unknown) => number,
): number {
  const entries = actionList(list);
  const direct = entries.find((entry) => entry.action_type === exact);
  if (direct) return parse(direct.value);
  if (!family) return 0;
  return entries.reduce((best, entry) => {
    const type = typeof entry.action_type === "string" ? entry.action_type : "";
    return family.test(type) ? Math.max(best, parse(entry.value)) : best;
  }, 0);
}

export const SCHEDULE_FAMILY = /(^|[._])schedule($|[._])/i;
