import type { LucideIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface StatCardProps {
  title: string;
  value: string;
  helper: string;
  icon: LucideIcon;
  trend?: string;
  trendTone?: "positive" | "neutral" | "warning";
  onClick?: () => void;
  className?: string;
}

export function StatCard({
  title,
  value,
  helper,
  icon: Icon,
  trend,
  trendTone = "neutral",
  onClick,
  className,
}: StatCardProps) {
  return (
    <Card
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      className={cn(
        "group relative overflow-hidden border-border/80 bg-card/90 transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md",
        onClick && "cursor-pointer",
        className
      )}
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/50 to-transparent opacity-0 transition-opacity duration-200 group-hover:opacity-100" />
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {title}
        </CardTitle>
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary ring-1 ring-primary/20 transition-transform duration-200 group-hover:scale-105">
          <Icon className="h-4 w-4" />
        </div>
      </CardHeader>
      <CardContent>
        <div className="flex items-baseline justify-between gap-2">
          <div className="text-2xl font-bold tracking-tight text-foreground">
            {value}
          </div>
          {trend ? (
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                trendTone === "positive" &&
                  "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
                trendTone === "warning" &&
                  "bg-amber-500/15 text-amber-600 dark:text-amber-400",
                trendTone === "neutral" && "bg-primary/10 text-primary"
              )}
            >
              {trend}
            </span>
          ) : null}
        </div>
        <p className="mt-1.5 text-xs text-muted-foreground">{helper}</p>
      </CardContent>
    </Card>
  );
}
