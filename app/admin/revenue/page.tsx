import type { Metadata } from "next";
import { AdminRevenueClient } from "@/components/admin/AdminRevenueClient";

export const metadata: Metadata = {
  title: "Revenue & Usage",
};

export const dynamic = "force-dynamic";

export default function AdminRevenuePage() {
  return <AdminRevenueClient />;
}
