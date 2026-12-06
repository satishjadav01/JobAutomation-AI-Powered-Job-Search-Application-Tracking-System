"use client";

import * as React from "react";
import Link from "next/link";
import { Bell, CheckCheck, Sparkles, SlidersHorizontal } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { apiRequest } from "@/lib/api-client";

interface NotificationItem {
  id: string;
  title: string;
  description: string;
  href: string;
  isRead: boolean;
}

const FALLBACK_NOTIFICATIONS: NotificationItem[] = [
  {
    id: "workspace-ready",
    title: "Sign in to sync notifications",
    description: "Connect your account to view live PostgreSQL workspace alerts.",
    href: "/login",
    isRead: false,
  },
];

export function NotificationsMenu() {
  const { user } = useAuth();
  const [notifications, setNotifications] = React.useState<NotificationItem[]>(
    FALLBACK_NOTIFICATIONS
  );

  React.useEffect(() => {
    if (!user) {
      setNotifications(FALLBACK_NOTIFICATIONS);
      return;
    }

    let cancelled = false;
    apiRequest<NotificationItem[]>("/notifications")
      .then((items) => {
        if (!cancelled) setNotifications(items);
      })
      .catch(() => {
        // Keep existing state if request fails
      });

    return () => {
      cancelled = true;
    };
  }, [user]);

  const unreadCount = notifications.filter((item) => !item.isRead).length;

  const markAllRead = async () => {
    setNotifications((prev) => prev.map((item) => ({ ...item, isRead: true })));
    if (user) {
      await apiRequest("/notifications/read-all", { method: "POST" }).catch(
        () => undefined
      );
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Open notifications"
          className="relative h-9 w-9 rounded-lg text-muted-foreground hover:text-foreground"
        >
          <Bell className="h-4 w-4" />
          {unreadCount > 0 ? (
            <span
              aria-hidden="true"
              className="absolute right-2 top-2 h-2 w-2 rounded-full bg-primary ring-2 ring-background"
            />
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <DropdownMenuLabel className="p-0 text-sm font-semibold text-foreground">
              Notifications
            </DropdownMenuLabel>
            {unreadCount > 0 ? (
              <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                {unreadCount} new
              </Badge>
            ) : null}
          </div>
          {unreadCount > 0 ? (
            <button
              type="button"
              onClick={() => void markAllRead()}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Mark read
            </button>
          ) : null}
        </div>
        <DropdownMenuSeparator className="my-0" />
        <div className="max-h-72 divide-y divide-border overflow-y-auto">
          {notifications.length === 0 ? (
            <div className="px-3.5 py-6 text-center text-xs text-muted-foreground">
              You are all caught up.
            </div>
          ) : (
            notifications.map((item) => (
              <DropdownMenuItem
                key={item.id}
                asChild
                className="flex cursor-pointer items-start gap-3 rounded-none px-3.5 py-3"
              >
                <Link href={item.href}>
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                    {item.href === "/" ? (
                      <Sparkles className="h-3.5 w-3.5" />
                    ) : (
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                    )}
                  </div>
                  <div className="flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-medium text-foreground">
                        {item.title}
                      </p>
                      {!item.isRead ? (
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                      ) : null}
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {item.description}
                    </p>
                  </div>
                </Link>
              </DropdownMenuItem>
            ))
          )}
        </div>
        <DropdownMenuSeparator className="my-0" />
        <div className="p-1.5">
          <DropdownMenuItem asChild className="justify-center text-xs font-medium">
            <Link href="/settings">Notification settings</Link>
          </DropdownMenuItem>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
