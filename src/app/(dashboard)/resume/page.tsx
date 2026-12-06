import type { Metadata } from "next";
import { ResumeAnalyzerView } from "@/components/resume/resume-analyzer-view";

export const metadata: Metadata = {
  title: "Resume Analyzer",
};

export default function ResumePage() {
  return <ResumeAnalyzerView />;
}
