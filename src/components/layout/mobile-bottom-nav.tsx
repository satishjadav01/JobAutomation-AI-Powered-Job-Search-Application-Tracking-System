"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bot, Briefcase, LayoutDashboard, Send, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

const MOBILE_TABS = [
  { label: "Home", href: "/dashboard", icon: LayoutDashboard },
  { label: "Jobs", href: "/jobs", icon: Briefcase },
  { label: "Agent", href: "/agent", icon: Bot },
  { label: "Matches", href: "/recommendations", icon: Sparkles },
  { label: "Apps", href: "/applications", icon: Send },
];

export function MobileBottomNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Mobile quick navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border/80 bg-background/95 backdrop-blur-xl lg:hidden"
    >
      <div className="grid grid-cols-5">
        {MOBILE_TABS.map((item) => {
          const Icon = item.icon;
          const isActive =
            pathname === item.href || pathname.startsWith(`${item.href}/`);

          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-medium transition-colors",
                isActive
                  ? "text-primary"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Icon className={cn("h-4 w-4", isActive && "text-primary")} />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
