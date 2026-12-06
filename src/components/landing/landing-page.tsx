"use client";

import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Briefcase,
  CheckCircle2,
  Compass,
  FileText,
  Layers,
  Lock,
  Mail,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { useAuth } from "@/components/providers/auth-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const FEATURES = [
  {
    icon: Briefcase,
    title: "Job Discovery & Match Scoring",
    description:
      "Index openings across Greenhouse, Lever, LinkedIn, and Wellfound with compatibility scores against your skills.",
  },
  {
    icon: Send,
    title: "Application Pipeline Tracking",
    description:
      "Track every submission from draft through interview and offer with automatic audit logs on every stage shift.",
  },
  {
    icon: BarChart3,
    title: "Real-Time Funnel Analytics",
    description:
      "Visualize daily application cadence, weekly job discovery, and response-rate breakdowns with interactive charts.",
  },
  {
    icon: FileText,
    title: "Resume & Skill Versioning",
    description:
      "Maintain tailored PDF resume versions and map your core stack to specific engineering and product roles.",
  },
  {
    icon: Mail,
    title: "Recruiter Correspondence Hub",
    description:
      "Keep inbound interview invites and outbound follow-ups linked directly to the exact application record.",
  },
  {
    icon: ShieldCheck,
    title: "PostgreSQL & JWT Security",
    description:
      "Protected by bcryptjs hashing, httpOnly JWT cookies, Zod schema validation, and zero client-exposed secrets.",
  },
];

const WORKFLOW_STEPS = [
  {
    step: "01",
    title: "Create your workspace & profile",
    description:
      "Sign up, set your target role, compensation range, preferred work mode, and core technical skills.",
  },
  {
    step: "02",
    title: "Curate roles & attach resumes",
    description:
      "Save high-match openings, score compatibility, and pair each submission with the right tailored resume.",
  },
  {
    step: "03",
    title: "Track responses & optimize",
    description:
      "Monitor employer replies, interview conversion, and timeline activity from one unified command center.",
  },
];

const PREVIEW_ROWS = [
  {
    role: "Senior Frontend Engineer",
    company: "Linear",
    mode: "Remote",
    match: "96%",
    status: "Interview",
    badge: "info" as const,
  },
  {
    role: "Staff Full-Stack Engineer",
    company: "Vercel",
    mode: "Remote",
    match: "94%",
    status: "Pending",
    badge: "warning" as const,
  },
  {
    role: "Product Engineer, AI",
    company: "Anthropic",
    mode: "Hybrid",
    match: "95%",
    status: "Successful",
    badge: "success" as const,
  },
  {
    role: "Platform UI Engineer",
    company: "Stripe",
    mode: "Hybrid",
    match: "89%",
    status: "Pending",
    badge: "warning" as const,
  },
];

export function LandingPage() {
  const { user, isLoading } = useAuth();

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Top Navbar */}
      <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link
            href="/"
            className="flex items-center gap-2.5 font-semibold tracking-tight"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
              <Compass className="h-4 w-4" />
            </div>
            <span>JobPilot</span>
            <Badge
              variant="secondary"
              className="px-1.5 py-0 text-[10px] font-semibold uppercase tracking-wide"
            >
              AI
            </Badge>
          </Link>

          <nav
            aria-label="Landing navigation"
            className="hidden items-center gap-6 text-sm text-muted-foreground md:flex"
          >
            <a href="#features" className="transition-colors hover:text-foreground">
              Features
            </a>
            <a href="#workflow" className="transition-colors hover:text-foreground">
              Workflow
            </a>
            <a href="#security" className="transition-colors hover:text-foreground">
              Architecture
            </a>
            <Link
              href="/dashboard"
              className="transition-colors hover:text-foreground"
            >
              Dashboard
            </Link>
          </nav>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            {!isLoading && user ? (
              <Button size="sm" asChild>
                <Link href="/dashboard">
                  Open Dashboard
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            ) : (
              <>
                <Button variant="ghost" size="sm" asChild>
                  <Link href="/login">Sign In</Link>
                </Button>
                <Button size="sm" asChild>
                  <Link href="/register">
                    Get Started
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              </>
            )}
          </div>
        </div>
      </header>

      <main>
        {/* Hero Section */}
        <section className="relative overflow-hidden border-b">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 -top-40 mx-auto h-96 max-w-4xl rounded-full bg-primary/15 blur-3xl"
          />
          <div className="relative mx-auto max-w-7xl px-4 pb-20 pt-16 sm:px-6 sm:pt-24 lg:px-8">
            <div className="mx-auto max-w-3xl text-center">
              <Badge variant="outline" className="mb-5 gap-1.5 px-3 py-1 text-xs">
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                Career Operations Workspace · Next.js 15 + PostgreSQL
              </Badge>

              <h1 className="text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
                Your entire job search,{" "}
                <span className="text-primary">orchestrated</span> in one
                workspace.
              </h1>

              <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                Discover high-fit roles, track every application stage, manage
                tailored resumes, and measure employer response velocity with a
                secure SaaS command center.
              </p>

              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                <Button size="lg" asChild>
                  <Link href={user ? "/dashboard" : "/register"}>
                    {user ? "Go to Dashboard" : "Create Free Workspace"}
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
                <Button size="lg" variant="outline" asChild>
                  <Link href="/dashboard">Preview Live Dashboard</Link>
                </Button>
              </div>
            </div>

            {/* Product Preview Frame */}
            <div className="mx-auto mt-14 max-w-5xl">
              <div className="rounded-2xl border bg-card/80 p-3 shadow-2xl backdrop-blur-sm sm:p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b pb-3">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-500/80" />
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-500/80" />
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-500/80" />
                    <span className="ml-2 font-mono text-xs text-muted-foreground">
                      jobpilot.ai/dashboard
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">342 Jobs Found</Badge>
                    <Badge variant="info">19 Interviews</Badge>
                    <Badge variant="success">51.2% Response Rate</Badge>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {[
                    { label: "Total Jobs Found", value: "342", note: "+18.4% vs prev 30d" },
                    { label: "Total Applications", value: "84", note: "41 pending review" },
                    { label: "Active Interviews", value: "19", note: "22.6% conversion" },
                    { label: "Employer Responses", value: "43", note: "51.2% reply rate" },
                  ].map((kpi) => (
                    <div
                      key={kpi.label}
                      className="rounded-xl border bg-background/70 p-3.5"
                    >
                      <p className="text-[11px] font-medium text-muted-foreground">
                        {kpi.label}
                      </p>
                      <p className="mt-1 text-xl font-semibold tracking-tight">
                        {kpi.value}
                      </p>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {kpi.note}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="mt-3 overflow-hidden rounded-xl border bg-background/60">
                  <div className="grid grid-cols-4 border-b bg-muted/30 px-4 py-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    <span>Role</span>
                    <span>Company</span>
                    <span>Match</span>
                    <span className="text-right">Status</span>
                  </div>
                  <div className="divide-y divide-border">
                    {PREVIEW_ROWS.map((row) => (
                      <div
                        key={row.role}
                        className="grid grid-cols-4 items-center px-4 py-2.5 text-xs"
                      >
                        <span className="truncate font-medium text-foreground">
                          {row.role}
                        </span>
                        <span className="text-muted-foreground">
                          {row.company} · {row.mode}
                        </span>
                        <span className="font-mono text-foreground">
                          {row.match}
                        </span>
                        <div className="text-right">
                          <Badge variant={row.badge}>{row.status}</Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Architecture & Stack Highlights */}
        <section className="border-b bg-muted/20">
          <div className="mx-auto grid max-w-7xl grid-cols-2 gap-6 px-4 py-10 sm:px-6 lg:grid-cols-4 lg:px-8">
            {[
              { value: "12", label: "PostgreSQL Prisma models" },
              { value: "JWT", label: "httpOnly cookie & Bearer auth" },
              { value: "Zod", label: "Strict request validation" },
              { value: "100%", label: "Server-proxied API security" },
            ].map((item) => (
              <div key={item.label} className="text-center">
                <p className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                  {item.value}
                </p>
                <p className="mt-1 text-xs text-muted-foreground sm:text-sm">
                  {item.label}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Features Grid */}
        <section id="features" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <Badge variant="secondary" className="mb-3">
              Capabilities
            </Badge>
            <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">
              Everything required to run a structured search
            </h2>
            <p className="mt-3 text-sm text-muted-foreground sm:text-base">
              Built with clean Next.js App Router views, interactive Recharts
              analytics, and a dedicated Express + PostgreSQL API.
            </p>
          </div>

          <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <Card
                  key={feature.title}
                  className="transition-colors hover:border-primary/40"
                >
                  <CardHeader className="space-y-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <Icon className="h-5 w-5" />
                    </div>
                    <CardTitle className="text-base">{feature.title}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      {feature.description}
                    </p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>

        {/* 3-Step Workflow */}
        <section id="workflow" className="border-y bg-muted/20">
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <Badge variant="outline" className="mb-3">
                Workflow
              </Badge>
              <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">
                From discovery to offer in three steps
              </h2>
            </div>

            <div className="mt-12 grid gap-6 md:grid-cols-3">
              {WORKFLOW_STEPS.map((item) => (
                <Card key={item.step}>
                  <CardHeader>
                    <span className="font-mono text-xs font-semibold text-primary">
                      STEP {item.step}
                    </span>
                    <CardTitle className="pt-1 text-lg">{item.title}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      {item.description}
                    </p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </section>

        {/* Security & Architecture Section */}
        <section id="security" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
          <Card className="overflow-hidden border-primary/25 bg-gradient-to-br from-card via-card to-primary/5">
            <CardContent className="grid gap-8 p-8 lg:grid-cols-2 lg:items-center lg:p-12">
              <div className="space-y-4">
                <Badge variant="success" className="gap-1.5">
                  <Lock className="h-3 w-3" />
                  Zero Client Secret Exposure
                </Badge>
                <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                  Built on a clean server-proxied Express & PostgreSQL stack
                </h2>
                <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
                  Browser requests talk exclusively to same-origin Next.js API
                  proxy routes. Database credentials and JWT signing keys never
                  leave the backend environment.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  "bcryptjs 12-round password hashing",
                  "tokenVersion revocation on logout",
                  "12 normalized Prisma PostgreSQL tables",
                  "Strict Zod input & query validation",
                ].map((point) => (
                  <div
                    key={point}
                    className="flex items-start gap-2.5 rounded-xl border bg-background/70 p-3.5 text-xs font-medium text-foreground"
                  >
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                    <span>{point}</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </section>

        {/* Bottom CTA */}
        <section className="border-t bg-muted/20">
          <div className="mx-auto flex max-w-5xl flex-col items-center px-4 py-16 text-center sm:px-6 lg:px-8">
            <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Layers className="h-5 w-5" />
            </div>
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              Ready to launch your JobPilot AI workspace?
            </h2>
            <p className="mt-2 max-w-xl text-sm text-muted-foreground">
              Explore the interactive dashboard preview right away or create an
              account backed by PostgreSQL.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <Button size="lg" asChild>
                <Link href="/register">
                  Create Account
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
              <Button size="lg" variant="outline" asChild>
                <Link href="/dashboard">Open Dashboard</Link>
              </Button>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t py-8">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-4 text-xs text-muted-foreground sm:flex-row sm:px-6 lg:px-8">
          <div className="flex items-center gap-2 font-medium text-foreground">
            <Compass className="h-4 w-4 text-primary" />
            <span>JobPilot AI</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <Link href="/dashboard" className="hover:text-foreground">
              Dashboard
            </Link>
            <Link href="/jobs" className="hover:text-foreground">
              Jobs
            </Link>
            <Link href="/applications" className="hover:text-foreground">
              Applications
            </Link>
            <Link href="/login" className="hover:text-foreground">
              Sign In
            </Link>
            <Link href="/register" className="hover:text-foreground">
              Register
            </Link>
          </div>
          <p>Next.js 15 · Express · PostgreSQL · Prisma</p>
        </div>
      </footer>
    </div>
  );
}
