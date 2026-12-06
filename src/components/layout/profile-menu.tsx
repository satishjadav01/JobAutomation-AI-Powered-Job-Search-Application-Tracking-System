"use client";

import Link from "next/link";
import {
  FileText,
  LogOut,
  Settings,
  User,
  BarChart3,
} from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function ProfileMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="h-9 gap-2 rounded-lg px-2 hover:bg-accent"
          aria-label="Open profile menu"
        >
          <Avatar className="h-7 w-7 border border-border">
            <AvatarFallback>JP</AvatarFallback>
          </Avatar>
          <div className="hidden flex-col items-start text-left md:flex">
            <span className="text-xs font-medium leading-none text-foreground">
              Alex Morgan
            </span>
            <span className="mt-0.5 text-[11px] leading-none text-muted-foreground">
              Pro Workspace
            </span>
          </div>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="font-normal">
          <div className="flex flex-col space-y-1 py-0.5">
            <p className="text-sm font-medium leading-none text-foreground">
              Alex Morgan
            </p>
            <p className="text-xs leading-none text-muted-foreground">
              alex@jobpilot.ai
            </p>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem asChild>
            <Link href="/resume">
              <FileText className="h-4 w-4 text-muted-foreground" />
              <span>Resume & Profile</span>
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href="/analytics">
              <BarChart3 className="h-4 w-4 text-muted-foreground" />
              <span>Analytics</span>
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href="/settings">
              <Settings className="h-4 w-4 text-muted-foreground" />
              <span>Workspace Settings</span>
            </Link>
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/settings">
            <User className="h-4 w-4 text-muted-foreground" />
            <span>Account Preferences</span>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled
          className="text-muted-foreground"
        >
          <LogOut className="h-4 w-4" />
          <span>Sign out (Auth not connected)</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
