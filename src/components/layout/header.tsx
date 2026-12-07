"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bot, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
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
  const [mobileSearchOpen, setMobileSearchOpen] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const currentRoute =
    ALL_NAV_ITEMS.find((item) => {
      const base = item.href.split("?")[0];
      return pathname === base || pathname.startsWith(`${base}/`);
    }) ?? ALL_NAV_ITEMS[0];

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed) {
      router.push(`/dashboard?q=${encodeURIComponent(trimmed)}`);
    } else {
      router.push("/dashboard");
    }
    setMobileSearchOpen(false);
  };

  return (
    <header className="sticky top-0 z-30 border-b border-border/80 bg-background/85 backdrop-blur-xl">
      <div className="flex h-14 items-center justify-between gap-2 px-3 sm:h-16 sm:gap-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <MobileSidebar />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold tracking-tight text-foreground">
              {currentRoute.title}
            </p>
            <p className="hidden truncate text-xs text-muted-foreground sm:block">
              {currentRoute.description}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setMobileSearchOpen((prev) => !prev)}
            aria-label={mobileSearchOpen ? "Close search" : "Open search"}
            className="h-8 w-8 rounded-lg text-muted-foreground hover:text-foreground md:hidden"
          >
            {mobileSearchOpen ? (
              <X className="h-4 w-4" />
            ) : (
              <Search className="h-4 w-4" />
            )}
          </Button>

          <form
            onSubmit={handleSearchSubmit}
            className="relative hidden w-60 md:block lg:w-72"
          >
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Global search jobs & apps..."
              aria-label="Global search workspace"
              className="h-8 rounded-lg border-border/80 bg-muted/40 pl-8 pr-12 text-xs placeholder:text-muted-foreground/80 focus-visible:ring-primary/40"
            />
            <kbd className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground lg:inline-block">
              ⌘K
            </kbd>
          </form>

          <Button
            asChild
            variant="outline"
            size="sm"
            className="hidden h-8 gap-1.5 rounded-lg border-primary/25 bg-primary/5 text-xs font-medium text-primary hover:bg-primary/10 sm:inline-flex"
          >
            <Link href="/agent">
              <Bot className="h-3.5 w-3.5" />
              AI Agent
            </Link>
          </Button>

          <ThemeToggle />
          <NotificationsMenu />
          <div className="hidden h-5 w-px bg-border sm:block" />
          <ProfileMenu />
        </div>
      </div>

      {mobileSearchOpen ? (
        <form
          onSubmit={handleSearchSubmit}
          className="border-t border-border/60 bg-background/95 px-3 py-2 md:hidden"
        >
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search jobs, companies, apps..."
              aria-label="Mobile search workspace"
              className="h-9 rounded-lg border-border/80 bg-muted/40 pl-8 text-xs"
            />
          </div>
        </form>
      ) : null}
    </header>
  );
}
