import type { Metadata } from "next";
import { EmailsView } from "@/components/emails/emails-view";

export const metadata: Metadata = {
  title: "Emails",
};

export default function EmailsPage() {
  return <EmailsView />;
}
