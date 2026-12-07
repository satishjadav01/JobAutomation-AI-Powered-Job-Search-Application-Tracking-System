"use client";

import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useSearchParams } from "next/navigation";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NAV_GROUPS } from "@/config/navigation";
import { cn } from "@/lib/utils";

interface SidebarNavProps {
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onNavigate?: () => void;
}

function SidebarNavInner({
  collapsed = false,
  onToggleCollapse,
  onNavigate,
}: SidebarNavProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const unreadEmails = user?._count?.emailMessages ?? 0;

  const isNavItemActive = (href: string) => {
    const [basePath, queryString] = href.split("?");
    if (queryString) {
      if (pathname !== basePath) return false;
      const targetParams = new URLSearchParams(queryString);
      for (const [k, v] of targetParams.entries()) {
        if (searchParams.get(k) !== v) return false;
      }
      return true;
    }

    if (basePath === "/agent" && searchParams.get("tab")) return false;
    if (basePath === "/applications" && searchParams.get("status") === "INTERVIEW")
      return false;
    if (basePath === "/settings" && searchParams.get("tab") === "automation")
      return false;

    return pathname === basePath || pathname.startsWith(`${basePath}/`);
  };

  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      {/* Brand header */}
      <div
        className={cn(
          "flex h-16 shrink-0 items-center border-b border-sidebar-border px-4",
          collapsed ? "justify-center" : "justify-between"
        )}
      >
        <Link
          href="/"
          onClick={onNavigate}
          className="flex items-center gap-2.5 font-semibold tracking-tight text-foreground"
        >
          <Image
            src="/jobpilot-logo.png"
            alt="JobPilot AI"
            width={32}
            height={32}
            className="h-8 w-8 shrink-0 rounded-full object-cover shadow-sm ring-1 ring-primary/30"
          />
          {!collapsed ? (
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-semibold">JobPilot</span>
              <Badge
                variant="secondary"
                className="bg-primary/15 px-1.5 py-0 text-[10px] font-semibold uppercase tracking-wide text-primary"
              >
                AI
              </Badge>
            </div>
          ) : null}
        </Link>

        {onToggleCollapse && !collapsed ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onToggleCollapse}
            className="hidden h-7 w-7 text-muted-foreground hover:text-foreground lg:inline-flex"
            title="Collapse sidebar"
            aria-label="Collapse sidebar"
          >
            <PanelLeftClose className="h-4 w-4" />
          </Button>
        ) : null}
      </div>

      {onToggleCollapse && collapsed ? (
        <div className="hidden justify-center border-b border-sidebar-border py-2 lg:flex">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onToggleCollapse}
            className="h-7 w-7 text-muted-foreground hover:text-foreground"
            title="Expand sidebar"
            aria-label="Expand sidebar"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </Button>
        </div>
      ) : null}

      {/* Navigation groups */}
      <nav
        aria-label="Primary navigation"
        className={cn(
          "flex-1 space-y-5 overflow-y-auto py-4",
          collapsed ? "px-2" : "px-3"
        )}
      >
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="space-y-1">
            {!collapsed ? (
              <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/75">
                {group.label}
              </p>
            ) : null}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const isActive = isNavItemActive(item.href);
                const Icon = item.icon;

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onNavigate}
                    title={collapsed ? item.title : undefined}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "group relative flex items-center rounded-lg text-[13px] font-medium transition-all duration-150",
                      collapsed
                        ? "justify-center px-2 py-2.5"
                        : "gap-2.5 px-3 py-2",
                      isActive
                        ? "bg-primary/12 text-foreground shadow-sm ring-1 ring-primary/25"
                        : "text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-foreground"
                    )}
                  >
                    {isActive ? (
                      <span className="absolute left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-primary" />
                    ) : null}
                    <Icon
                      className={cn(
                        "h-4 w-4 shrink-0 transition-colors",
                        isActive
                          ? "text-primary"
                          : "text-muted-foreground group-hover:text-foreground"
                      )}
                    />
                    {!collapsed ? (
                      <span className="flex-1 truncate">{item.title}</span>
                    ) : null}
                    {!collapsed && item.href === "/emails" && unreadEmails > 0 ? (
                      <Badge
                        variant="default"
                        className="ml-auto px-1.5 py-0 text-[10px]"
                      >
                        {unreadEmails}
                      </Badge>
                    ) : null}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Workspace status footer */}
      <div className="border-t border-sidebar-border p-3">
        {collapsed ? (
          <div
            className="flex justify-center py-1"
            title={user ? "Workspace Connected" : "Workspace Ready"}
          >
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 ring-4 ring-emerald-500/20" />
          </div>
        ) : (
          <div className="rounded-xl border border-sidebar-border bg-card/70 p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-foreground">
                {user ? "Workspace Live" : "Demo Preview"}
              </span>
              <span className="h-2 w-2 rounded-full bg-emerald-500 ring-4 ring-emerald-500/15" />
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              {user
                ? "PostgreSQL · Autonomous AI & 30m sync active."
                : "Sign in to sync live jobs & AI agent tasks."}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

export function SidebarNav(props: SidebarNavProps) {
  return (
    <React.Suspense fallback={<div className="h-full bg-sidebar" />}>
      <SidebarNavInner {...props} />
    </React.Suspense>
  );
}

export function Sidebar() {
  const [collapsed, setCollapsed] = React.useState(false);

  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem("jobpilot_sidebar_collapsed");
      if (saved === "true") setCollapsed(true);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const toggleCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("jobpilot_sidebar_collapsed", String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  return (
    <aside
      className={cn(
        "hidden shrink-0 border-r border-sidebar-border transition-[width] duration-200 lg:block",
        collapsed ? "w-[72px]" : "w-64"
      )}
    >
      <div className="sticky top-0 h-screen">
        <SidebarNav collapsed={collapsed} onToggleCollapse={toggleCollapse} />
      </div>
    </aside>
  );
}
