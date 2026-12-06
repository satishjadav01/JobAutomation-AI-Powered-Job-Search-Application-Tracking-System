"use client";

import * as React from "react";
import Link from "next/link";
import { Inbox, LogIn, Mail, Search } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { apiRequest } from "@/lib/api-client";

interface EmailRecord {
  id: string;
  sender: string;
  recipient: string;
  subject: string;
  bodyPreview: string;
  direction: "INBOUND" | "OUTBOUND";
  receivedAt: string;
}

export default function EmailsPage() {
  const { user, isLoading: authLoading } = useAuth();
  const [emails, setEmails] = React.useState<EmailRecord[]>([]);
  const [search, setSearch] = React.useState("");

  React.useEffect(() => {
    if (!user) return;
    apiRequest<EmailRecord[]>("/emails")
      .then(setEmails)
      .catch(() => undefined);
  }, [user]);

  const filtered = emails.filter((e) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return `${e.sender} ${e.subject} ${e.bodyPreview}`
      .toLowerCase()
      .includes(q);
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Emails"
        description="Centralize recruiter replies, interview confirmations, and follow-up threads."
        actions={
          !authLoading && !user ? (
            <Button size="sm" asChild>
              <Link href="/login">
                <LogIn className="h-4 w-4" />
                Sign In
              </Link>
            </Button>
          ) : (
            <Badge variant="outline" className="gap-1.5">
              <Mail className="h-3.5 w-3.5" />
              {emails.length} messages
            </Badge>
          )
        }
      />

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <CardTitle className="text-base">Correspondence</CardTitle>
            <Badge variant="secondary">{filtered.length}</Badge>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search recruiter threads..."
              aria-label="Search emails"
              className="pl-8"
            />
          </div>
        </CardHeader>
        <CardContent>
          {!user ? (
            <EmptyState
              icon={Inbox}
              title="Sign in to view correspondence"
              description="Recruiter email messages associated with your applications appear here once signed in."
              action={
                <Button size="sm" asChild>
                  <Link href="/login">Sign In</Link>
                </Button>
              }
            />
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title="No email messages recorded"
              description="No correspondence matches your search."
            />
          ) : (
            <div className="divide-y divide-border rounded-lg border">
              {filtered.map((item) => (
                <div key={item.id} className="space-y-1.5 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium text-foreground">
                      {item.subject}
                    </p>
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary">{item.direction}</Badge>
                      <span className="font-mono text-xs text-muted-foreground">
                        {new Date(item.receivedAt).toLocaleDateString()}
                      </span>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    From: {item.sender} → {item.recipient}
                  </p>
                  <p className="text-xs leading-relaxed text-foreground/85">
                    {item.bodyPreview}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
