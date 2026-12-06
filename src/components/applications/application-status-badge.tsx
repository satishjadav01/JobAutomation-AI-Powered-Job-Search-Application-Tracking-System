import { Badge } from "@/components/ui/badge";

export type BackendApplicationStatus =
  | "SAVED"
  | "READY_TO_APPLY"
  | "PENDING_APPROVAL"
  | "APPLIED"
  | "UNDER_REVIEW"
  | "INTERVIEW"
  | "REJECTED"
  | "SELECTED"
  | "FAILED";

export const APPLICATION_STATUS_META: Record<
  BackendApplicationStatus,
  {
    label: string;
    variant: "outline" | "secondary" | "warning" | "info" | "success" | "destructive";
  }
> = {
  SAVED: { label: "Saved", variant: "outline" },
  READY_TO_APPLY: { label: "Ready to Apply", variant: "info" },
  PENDING_APPROVAL: { label: "Pending Approval", variant: "warning" },
  APPLIED: { label: "Applied", variant: "success" },
  UNDER_REVIEW: { label: "Under Review", variant: "secondary" },
  INTERVIEW: { label: "Interview", variant: "info" },
  REJECTED: { label: "Rejected", variant: "destructive" },
  SELECTED: { label: "Selected", variant: "success" },
  FAILED: { label: "Failed", variant: "destructive" },
};

export const ALL_APPLICATION_STATUSES: BackendApplicationStatus[] = [
  "SAVED",
  "READY_TO_APPLY",
  "PENDING_APPROVAL",
  "APPLIED",
  "UNDER_REVIEW",
  "INTERVIEW",
  "REJECTED",
  "SELECTED",
  "FAILED",
];

export function ApplicationStatusBadge({
  status,
}: {
  status: BackendApplicationStatus;
}) {
  const meta = APPLICATION_STATUS_META[status] ?? {
    label: status,
    variant: "secondary" as const,
  };
  return <Badge variant={meta.variant}>{meta.label}</Badge>;
}
