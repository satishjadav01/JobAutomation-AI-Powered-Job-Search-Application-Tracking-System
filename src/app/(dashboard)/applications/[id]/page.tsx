import type { Metadata } from "next";
import { ApplicationDetailView } from "@/components/applications/application-detail-view";

export const metadata: Metadata = {
  title: "Application Details",
};

export default async function ApplicationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ApplicationDetailView id={id} />;
}
