import type { Metadata } from "next";
import { JobDiscoveryView } from "@/components/jobs/job-discovery-view";

export const metadata: Metadata = {
  title: "Jobs",
};

export default function JobsPage() {
  return <JobDiscoveryView />;
}
