import type { Metadata } from "next";
import { FileText, Plus, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";

export const metadata: Metadata = {
  title: "Resume",
};

export default function ResumePage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Resume"
        description="Organize your master resume, role-specific versions, and structured profile data."
        actions={
          <>
            <Button variant="outline" size="sm">
              <Upload className="h-4 w-4" />
              Import PDF
            </Button>
            <Button size="sm">
              <Plus className="h-4 w-4" />
              New Version
            </Button>
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <div className="space-y-1">
              <CardTitle className="text-base">Resume Versions</CardTitle>
              <CardDescription>
                Store tailored resumes mapped to specific target roles.
              </CardDescription>
            </div>
            <Badge variant="secondary">0 versions</Badge>
          </CardHeader>
          <CardContent>
            <EmptyState
              icon={FileText}
              title="No resumes uploaded yet"
              description="This placeholder workspace is ready for resume storage, parsing, and version management."
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Profile Checklist</CardTitle>
            <CardDescription>
              Recommended sections before launching applications.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {[
              "Master Resume Document",
              "Target Role Titles",
              "Core Skills & Stack",
              "Portfolio & GitHub Links",
            ].map((item) => (
              <div
                key={item}
                className="flex items-center justify-between rounded-lg border bg-muted/25 px-3 py-2.5"
              >
                <span className="text-foreground">{item}</span>
                <Badge variant="outline">Pending</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
