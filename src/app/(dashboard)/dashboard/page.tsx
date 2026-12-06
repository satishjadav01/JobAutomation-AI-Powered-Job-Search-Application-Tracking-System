import * as React from "react";
import type { Metadata } from "next";
import { DashboardView } from "@/components/dashboard/dashboard-view";

export const metadata: Metadata = {
  title: "Dashboard",
};

export default function DashboardPage() {
  return (
    <React.Suspense
      fallback={
        <div className="space-y-4 py-6 text-sm text-muted-foreground">
          Loading dashboard...
        </div>
      }
    >
      <DashboardView />
    </React.Suspense>
  );
}
