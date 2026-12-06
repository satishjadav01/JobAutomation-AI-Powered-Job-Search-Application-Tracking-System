import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { SettingsPanels } from "@/components/settings/settings-panels";

export const metadata: Metadata = {
  title: "Settings",
};

export default function SettingsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Manage your workspace appearance, profile defaults, and notification preferences."
      />
      <SettingsPanels />
    </div>
  );
}
