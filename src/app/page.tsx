import type { Metadata } from "next";
import { LandingPage } from "@/components/landing/landing-page";

export const metadata: Metadata = {
  title: "JobPilot AI — Career Operations Workspace",
  description:
    "Organize job discovery, track applications, tailor resumes, and monitor employer responses in one modern workspace.",
};

export default function HomePage() {
  return <LandingPage />;
}
