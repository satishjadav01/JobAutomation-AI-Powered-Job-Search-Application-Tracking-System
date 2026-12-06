import type { Metadata } from "next";
import { Inbox, Mail, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";

export const metadata: Metadata = {
  title: "Emails",
};

export default function EmailsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Emails"
        description="Centralize recruiter replies, interview confirmations, and follow-up threads."
        actions={
          <Button variant="outline" size="sm" disabled>
            <Mail className="h-4 w-4" />
            Inbox Not Connected
          </Button>
        }
      />

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <CardTitle className="text-base">Correspondence</CardTitle>
            <Badge variant="secondary">Placeholder</Badge>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              placeholder="Search recruiter threads..."
              aria-label="Search emails"
              className="pl-8"
            />
          </div>
        </CardHeader>
        <CardContent>
          <EmptyState
            icon={Inbox}
            title="No email account connected"
            description="Email integration will appear here once an inbox provider is configured. No automated polling or sending is active."
          />
        </CardContent>
      </Card>
    </div>
  );
}
