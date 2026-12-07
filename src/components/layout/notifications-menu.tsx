"use client";

import * as React from "react";
import Link from "next/link";
import {
  Bell,
  CheckCheck,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { useToast } from "@/components/providers/toast-provider";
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
import {
  getNotificationTonePreset,
  isNotificationSoundEnabled,
  NOTIFICATION_TONES,
  playNotificationTone,
  primeNotificationAudio,
  setNotificationSoundEnabled,
  setNotificationTonePreset,
  type NotificationTonePreset,
} from "@/lib/notification-sound";
import { cn } from "@/lib/utils";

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
  const { toast } = useToast();
  const [notifications, setNotifications] = React.useState<NotificationItem[]>(
    FALLBACK_NOTIFICATIONS
  );
  const [soundEnabled, setSoundEnabled] = React.useState(true);
  const [tonePreset, setTonePreset] =
    React.useState<NotificationTonePreset>("chime");
  const seenIdsRef = React.useRef<Set<string> | null>(null);

  React.useEffect(() => {
    primeNotificationAudio();
    setSoundEnabled(isNotificationSoundEnabled());
    setTonePreset(getNotificationTonePreset());
  }, []);

  React.useEffect(() => {
    if (!user) {
      seenIdsRef.current = null;
      setNotifications(FALLBACK_NOTIFICATIONS);
      return;
    }

    let cancelled = false;

    const fetchNotifications = async () => {
      try {
        const items = await apiRequest<NotificationItem[]>("/notifications", {
          cache: "no-store",
        });
        if (cancelled) return;

        if (seenIdsRef.current === null) {
          seenIdsRef.current = new Set(items.map((i) => i.id));
        } else {
          const newlyArrived = items.filter(
            (i) => !i.isRead && !seenIdsRef.current!.has(i.id)
          );
          for (const item of items) {
            seenIdsRef.current.add(item.id);
          }
          if (newlyArrived.length > 0) {
            void playNotificationTone();
            const latest = newlyArrived[0];
            toast({
              title: latest.title,
              description: latest.description,
              variant: "info",
              silent: true,
            });
          }
        }

        setNotifications(items);
      } catch {
        // Keep existing state if request fails
      }
    };

    void fetchNotifications();
    const intervalId = window.setInterval(() => {
      void fetchNotifications();
    }, 20_000);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [user, toast]);

  const unreadCount = notifications.filter((item) => !item.isRead).length;

  const toggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setNotificationSoundEnabled(next);
    if (next) {
      void playNotificationTone(true, tonePreset);
    }
  };

  const selectTone = (preset: NotificationTonePreset) => {
    setTonePreset(preset);
    setNotificationTonePreset(preset);
    if (!soundEnabled) {
      setSoundEnabled(true);
      setNotificationSoundEnabled(true);
    }
    void playNotificationTone(true, preset);
  };

  const sendTestNotification = async () => {
    await playNotificationTone(true, tonePreset);
    if (user) {
      try {
        const created = await apiRequest<NotificationItem>(
          "/notifications/test",
          { method: "POST" }
        );
        seenIdsRef.current?.add(created.id);
        setNotifications((prev) => [created, ...prev]);
        toast({
          title: created.title,
          description: created.description,
          variant: "success",
          silent: true,
        });
        return;
      } catch {
        // Fallback to local toast if request fails
      }
    }
    toast({
      title: "Test Notification Alert",
      description: "Notification ringing tone and toast popup are working.",
      variant: "success",
      silent: true,
    });
  };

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
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleSound}
              title={
                soundEnabled
                  ? "Mute notification ringing tone"
                  : "Enable notification ringing tone"
              }
              aria-label={
                soundEnabled
                  ? "Mute notification ringing tone"
                  : "Enable notification ringing tone"
              }
              className="inline-flex items-center gap-1 rounded-md border border-border/80 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              {soundEnabled ? (
                <Volume2 className="h-3 w-3 text-primary" />
              ) : (
                <VolumeX className="h-3 w-3" />
              )}
              {soundEnabled ? "Tone On" : "Muted"}
            </button>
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
        </div>

        {/* Selectable ringing tone presets */}
        <div className="border-t border-border/60 bg-muted/20 px-3.5 py-2">
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Ringing Tone
          </p>
          <div className="grid grid-cols-2 gap-1">
            {NOTIFICATION_TONES.map((tone) => (
              <button
                key={tone.id}
                type="button"
                onClick={() => selectTone(tone.id)}
                className={cn(
                  "rounded-md border px-2 py-1 text-left text-[11px] font-medium transition-colors",
                  tonePreset === tone.id
                    ? "border-primary/40 bg-primary/15 text-foreground"
                    : "border-border/70 bg-background/60 text-muted-foreground hover:text-foreground"
                )}
              >
                {tone.label}
              </button>
            ))}
          </div>
        </div>

        <DropdownMenuSeparator className="my-0" />
        <div className="max-h-64 divide-y divide-border overflow-y-auto">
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
        <div className="flex items-center justify-between p-1.5">
          <button
            type="button"
            onClick={() => void sendTestNotification()}
            className="rounded px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10"
          >
            Test notification
          </button>
          <DropdownMenuItem asChild className="text-xs font-medium">
            <Link href="/settings">Notification settings</Link>
          </DropdownMenuItem>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
