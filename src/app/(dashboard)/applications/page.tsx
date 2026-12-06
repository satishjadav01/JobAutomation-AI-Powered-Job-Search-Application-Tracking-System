import type { Metadata } from "next";
import { ApplicationsDashboardView } from "@/components/applications/applications-dashboard-view";

export const metadata: Metadata = {
  title: "Applications",
};

export default function ApplicationsPage() {
  return <ApplicationsDashboardView />;
}
