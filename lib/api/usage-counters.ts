import "server-only";

import { TOOLS } from "@/lib/tools/registry";

const VALID_TOOL_IDS = new Set(TOOLS.map((tool) => tool.id));

/**
 * Anonymous, process-memory open counters keyed strictly by validated registry
 * tool IDs. Stores zero IP addresses, zero identifiers, zero filenames, and
 * zero user content.
 */
const counters = new Map<string, number>();
let totalOpens = 0;

export function recordAnonymousToolOpen(toolId: string): boolean {
  if (!VALID_TOOL_IDS.has(toolId)) return false;
  counters.set(toolId, (counters.get(toolId) ?? 0) + 1);
  totalOpens += 1;
  return true;
}

export function getAnonymousUsageSnapshot(): {
  totalOpens: number;
  topTools: { id: string; opens: number }[];
} {
  const topTools = [...counters.entries()]
    .map(([id, opens]) => ({ id, opens }))
    .sort((a, b) => b.opens - a.opens)
    .slice(0, 10);

  return { totalOpens, topTools };
}
