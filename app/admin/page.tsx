import type { Metadata } from "next";
import { CATEGORIES, TOOLS, PLATFORM_STATS, validateRegistry } from "@/lib/tools/registry";
import { resolveToolStatus, getEnvRequirements } from "@/lib/tools/runtime";
import { describeStore } from "@/lib/storage";
import { getAiPublicStatus } from "@/lib/ai/config";
import { getAdminMode } from "@/lib/admin/auth";
import { AdminOverviewClient } from "@/components/admin/AdminOverviewClient";
import { Stat } from "@/components/ui/form";
import { Notice } from "@/components/tools/states";
import { formatNumber } from "@/lib/utils/format";

export const metadata: Metadata = { title: "Overview" };
export const dynamic = "force-dynamic";

export default function AdminOverviewPage() {
  const problems = validateRegistry();
  const statusCounts: Record<"stable" | "beta" | "setup-required", number> = {
    stable: 0,
    beta: 0,
    "setup-required": 0,
  };
  for (const tool of TOOLS) {
    const status = resolveToolStatus(tool);
    if (status === "stable") statusCounts.stable += 1;
    else if (status === "beta") statusCounts.beta += 1;
    else statusCounts["setup-required"] += 1;
  }

  const ai = getAiPublicStatus();
  const store = describeStore();
  const env = getEnvRequirements();
  const configuredCount = env.filter((r) => r.configured).length;

  return (
    <div className="flex flex-col gap-10">
      <AdminOverviewClient />

      <section className="border-t border-[var(--surface-line)] pt-8">
        <h2 className="text-sm font-semibold text-[var(--text-ink)]">Platform Catalog &amp; Readiness</h2>
        <p className="mt-1 text-[13px] text-[var(--text-muted)]">
          Computed live from the tool registry and server environment presence.
        </p>

        <dl className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Total tools" value={formatNumber(TOOLS.length)} />
          <Stat label="Categories" value={formatNumber(CATEGORIES.length)} />
          <Stat label="Browser based" value={formatNumber(PLATFORM_STATS.browserBased)} tone="success" />
          <Stat
            label="Env variables set"
            value={`${configuredCount}/${env.length}`}
            tone={configuredCount > 0 ? "success" : "default"}
          />
        </dl>

        <div className="mt-4 grid gap-2 md:grid-cols-3">
          <ServiceRow
            label="AI provider"
            value={ai.configured ? `${ai.provider} · ${ai.model}` : "Not configured"}
            ok={ai.configured}
          />
          <ServiceRow
            label="Submission store"
            value={store.persistent ? "Persistent" : "In-memory / Firestore"}
            ok={store.persistent}
          />
          <ServiceRow
            label="Password admin"
            value={getAdminMode() === "disabled" ? "Google Admin only" : `Enabled (${getAdminMode()})`}
            ok
          />
        </div>

        <div className="mt-4">
          {problems.length > 0 ? (
            <Notice tone="warning" title={`${problems.length} registry problem(s) found`}>
              <ul className="mt-1 grid gap-0.5">
                {problems.slice(0, 10).map((problem, index) => (
                  <li key={index} className="font-mono text-[12px]">
                    {problem.kind}: {problem.detail}
                  </li>
                ))}
              </ul>
            </Notice>
          ) : (
            <Notice tone="success">
              {statusCounts.stable} stable · {statusCounts.beta} beta · {statusCounts["setup-required"]} setup required — zero duplicate ids, routes, or slugs.
            </Notice>
          )}
        </div>
      </section>
    </div>
  );
}

function ServiceRow({ label, value, ok }: { label: string; value: string; ok: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--surface-line)] bg-[var(--surface-card)] px-4 py-3 text-[13px]">
      <span className="font-medium text-[var(--text-ink)]">{label}</span>
      <span className={`truncate text-xs ${ok ? "text-emerald-500" : "text-amber-500"}`}>
        {value}
      </span>
    </div>
  );
}
