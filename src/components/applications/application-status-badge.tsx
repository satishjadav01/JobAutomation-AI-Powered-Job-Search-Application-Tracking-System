import { Badge } from "@/components/ui/badge";

export type BackendApplicationStatus =
  | "DISCOVERED"
  | "MATCHED"
  | "SAVED"
  | "READY_TO_APPLY"
  | "PENDING_APPROVAL"
  | "APPLYING"
  | "APPLIED"
  | "NEEDS_ATTENTION"
  | "UNDER_REVIEW"
  | "SHORTLISTED"
  | "INTERVIEW"
  | "REJECTED"
  | "OFFER"
  | "SELECTED"
  | "FAILED";

export const APPLICATION_STATUS_META: Record<
  BackendApplicationStatus,
  {
    label: string;
    variant: "outline" | "secondary" | "warning" | "info" | "success" | "destructive";
  }
> = {
  DISCOVERED: { label: "Discovered", variant: "outline" },
  MATCHED: { label: "Matched", variant: "secondary" },
  SAVED: { label: "Saved", variant: "outline" },
  READY_TO_APPLY: { label: "Ready to Apply", variant: "info" },
  PENDING_APPROVAL: { label: "Pending Approval", variant: "warning" },
  APPLYING: { label: "Applying", variant: "info" },
  APPLIED: { label: "Applied", variant: "success" },
  NEEDS_ATTENTION: { label: "Needs Attention", variant: "warning" },
  UNDER_REVIEW: { label: "Under Review", variant: "secondary" },
  SHORTLISTED: { label: "Shortlisted", variant: "success" },
  INTERVIEW: { label: "Interview", variant: "info" },
  REJECTED: { label: "Rejected", variant: "destructive" },
  OFFER: { label: "Offer", variant: "success" },
  SELECTED: { label: "Selected", variant: "success" },
  FAILED: { label: "Failed", variant: "destructive" },
};

export const ALL_APPLICATION_STATUSES: BackendApplicationStatus[] = [
  "DISCOVERED",
  "MATCHED",
  "SAVED",
  "READY_TO_APPLY",
  "PENDING_APPROVAL",
  "APPLYING",
  "APPLIED",
  "NEEDS_ATTENTION",
  "UNDER_REVIEW",
  "SHORTLISTED",
  "INTERVIEW",
  "REJECTED",
  "OFFER",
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
