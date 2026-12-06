"use client";

import * as React from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

const THEME_OPTIONS = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
] as const;

export function SettingsPanels() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);
  const [compactDensity, setCompactDensity] = React.useState(false);
  const [desktopAlerts, setDesktopAlerts] = React.useState(true);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle className="text-base">Profile & Workspace</CardTitle>
          <CardDescription>
            Placeholder account fields ready to connect to your backend profile.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="full-name">Full Name</Label>
              <Input id="full-name" defaultValue="Alex Morgan" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="email">Email Address</Label>
              <Input
                id="email"
                type="email"
                defaultValue="alex@jobpilot.ai"
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="target-role">Target Role</Label>
            <Input
              id="target-role"
              placeholder="e.g. Senior Full-Stack Engineer"
            />
          </div>

          <Separator />

          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <Label htmlFor="compact-mode">Compact table density</Label>
                <p className="text-xs text-muted-foreground">
                  Show tighter row padding across Jobs and Applications tables.
                </p>
              </div>
              <Switch
                id="compact-mode"
                checked={compactDensity}
                onCheckedChange={setCompactDensity}
              />
            </div>

            <div className="flex items-center justify-between gap-4">
              <div className="space-y-0.5">
                <Label htmlFor="workspace-alerts">Workspace notifications</Label>
                <p className="text-xs text-muted-foreground">
                  Display status indicators in the header notification center.
                </p>
              </div>
              <Switch
                id="workspace-alerts"
                checked={desktopAlerts}
                onCheckedChange={setDesktopAlerts}
              />
            </div>
          </div>
        </CardContent>
        <CardFooter className="justify-between border-t pt-4">
          <p className="text-xs text-muted-foreground">
            Persistence will be wired when API storage is added.
          </p>
          <Button size="sm" type="button" variant="secondary">
            Save Preferences
          </Button>
        </CardFooter>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="text-base">Appearance</CardTitle>
            <Badge variant="outline">Theme</Badge>
          </div>
          <CardDescription>
            Switch between dark, light, or system-matched surfaces.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {THEME_OPTIONS.map((option) => {
            const Icon = option.icon;
            const active = mounted && theme === option.value;

            return (
              <button
                key={option.value}
                type="button"
                onClick={() => setTheme(option.value)}
                className={cn(
                  "flex w-full items-center justify-between rounded-lg border px-3.5 py-2.5 text-sm font-medium transition-colors",
                  active
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border bg-muted/20 text-muted-foreground hover:bg-accent hover:text-foreground"
                )}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" />
                  {option.label}
                </span>
                {active ? (
                  <Badge variant="default" className="text-[10px]">
                    Active
                  </Badge>
                ) : null}
              </button>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
