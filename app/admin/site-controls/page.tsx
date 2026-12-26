import type { Metadata } from "next";
import { AdminSiteControlsClient } from "@/components/admin/AdminSiteControlsClient";

export const metadata: Metadata = { title: "Site Controls" };
export const dynamic = "force-dynamic";

export default function AdminSiteControlsPage() {
  return <AdminSiteControlsClient />;
}
