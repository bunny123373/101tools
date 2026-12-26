import type { Metadata } from "next";
import { TOOLS, validateRegistry } from "@/lib/tools/registry";
import { resolveToolStatus } from "@/lib/tools/runtime";
import { WORKSPACES } from "@/components/tools/workspaces/registry";
import { AdminToolsClient, type AdminToolRowInput } from "@/components/admin/AdminToolsClient";
import { Notice } from "@/components/tools/states";

export const metadata: Metadata = { title: "Tools" };
export const dynamic = "force-static";

export default function AdminToolsPage() {
  const problems = validateRegistry();
  const missingWorkspaces = TOOLS.filter((tool) => !(tool.id in WORKSPACES));

  const rows: AdminToolRowInput[] = TOOLS.map((tool) => ({
    id: tool.id,
    name: tool.name,
    category: tool.category,
    route: tool.route,
    icon: tool.icon,
    processing: tool.processing,
    status: resolveToolStatus(tool),
    addedOn: tool.addedOn,
    popular: Boolean(tool.popular),
    wired: tool.id in WORKSPACES,
  }));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-base font-semibold tracking-[-0.01em] text-[var(--text-ink)]">
          Interactive Tool Catalog
        </h2>
        <p className="mt-0.5 text-[13px] text-[var(--text-muted)]">
          Search across {TOOLS.length} registered tools and manage live featured, beta, hidden, and
          paused overrides stored in Firestore.
        </p>
      </div>

      {missingWorkspaces.length > 0 ? (
        <Notice tone="warning" title={`${missingWorkspaces.length} tool(s) missing workspace wiring`}>
          {missingWorkspaces.slice(0, 6).map((t) => t.id).join(", ")}
          {missingWorkspaces.length > 6 ? "…" : ""}
        </Notice>
      ) : null}

      {problems.length > 0 ? (
        <Notice tone="warning" title={`${problems.length} registry issue(s)`}>
          {problems.slice(0, 5).map((p) => `${p.kind}: ${p.detail}`).join(" · ")}
        </Notice>
      ) : null}

      <AdminToolsClient tools={rows} />
    </div>
  );
}
