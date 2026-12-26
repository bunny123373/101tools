import type { Metadata } from "next";
import { getAdminMode, requireAdmin } from "@/lib/admin/auth";
import { AdminAccessGate } from "@/components/admin/AdminAccessGate";

export const metadata: Metadata = {
  title: { default: "Admin", template: "%s | Admin | Balu Tools" },
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * Dual-access gate for every /admin page.
 *
 * Accepts either:
 *   1. A verified Google Admin account (enforced in client + Firestore security rules)
 *   2. An environment password/secret session (ADMIN_PASSWORD / AUTH_SECRET / ADMIN_SECRET)
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const mode = getAdminMode();
  const passwordModeEnabled = mode !== "disabled";
  const guard = passwordModeEnabled ? await requireAdmin() : { ok: false as const };

  return (
    <AdminAccessGate
      passwordModeEnabled={passwordModeEnabled}
      passwordAuthenticated={guard.ok}
    >
      {children}
    </AdminAccessGate>
  );
}
