import * as React from "react";
import { Header } from "@/components/layout/header";
import { MobileBottomNav } from "@/components/layout/mobile-bottom-nav";
import { Sidebar } from "@/components/layout/sidebar";

interface AppShellProps {
  children: React.ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  return (
    <div className="flex min-h-screen w-full overflow-x-hidden bg-background">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header />
        <main className="flex-1 bg-gradient-to-b from-primary/[0.02] to-transparent px-3 py-4 pb-20 sm:px-6 sm:py-6 lg:px-8 lg:pb-8">
          <div className="mx-auto w-full max-w-7xl animate-fade-up">
            {children}
          </div>
        </main>
        <MobileBottomNav />
      </div>
    </div>
  );
}
