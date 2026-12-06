"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { MobileSidebar } from "@/components/layout/mobile-sidebar";
import { NotificationsMenu } from "@/components/layout/notifications-menu";
import { ProfileMenu } from "@/components/layout/profile-menu";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { ALL_NAV_ITEMS } from "@/config/navigation";

export function Header() {
  const pathname = usePathname();
  const router = useRouter();
  const [query, setQuery] = React.useState("");

  const currentRoute =
    ALL_NAV_ITEMS.find((item) =>
      item.href === "/"
        ? pathname === "/"
        : pathname === item.href || pathname.startsWith(`${item.href}/`)
    ) ?? ALL_NAV_ITEMS[0];

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed) {
      router.push(`/?q=${encodeURIComponent(trimmed)}`);
    } else {
      router.push("/");
    }
  };

  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-4 border-b bg-background/85 px-4 backdrop-blur-md sm:px-6 lg:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <MobileSidebar />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-foreground">
            {currentRoute.title}
          </p>
          <p className="hidden truncate text-xs text-muted-foreground sm:block">
            {currentRoute.description}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-3">
        <form
          onSubmit={handleSearchSubmit}
          className="relative hidden w-56 md:block lg:w-64"
        >
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search jobs & apps (Enter)..."
            aria-label="Search workspace"
            className="h-8 bg-muted/40 pl-8 text-xs placeholder:text-muted-foreground/80"
          />
        </form>

        <ThemeToggle />
        <NotificationsMenu />
        <div className="hidden h-5 w-px bg-border sm:block" />
        <ProfileMenu />
      </div>
    </header>
  );
}
