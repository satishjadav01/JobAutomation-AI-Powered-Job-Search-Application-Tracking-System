"use client";

import Link from "next/link";
import Image from "next/image";
import {
  ArrowRight,
  BarChart3,
  Bot,
  CheckCircle2,
  Compass,
  FileText,
  Globe2,
  Mail,
  Send,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { useAuth } from "@/components/providers/auth-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const FEATURES = [
  {
    icon: Globe2,
    title: "Global 30-Min Job Sync",
    description:
      "Continuously discovers fresh developer roles across Greenhouse, Lever, Ashby, Adzuna, Remotive, Arbeitnow, USAJOBS, and Jooble.",
  },
  {
    icon: Bot,
    title: "AI Auto-Apply Engine",
    description:
      "Scores every role, tailors your resume summary & cover letter, fills supported portals, and safely pauses on CAPTCHA or MFA.",
  },
  {
    icon: Send,
    title: "Duplicate-Proof Pipeline",
    description:
      "4-layer deduplication and database transaction locks ensure you never apply twice to the same role or company.",
  },
  {
    icon: Mail,
    title: "Gmail Sync & Interview Detection",
    description:
      "Reads recruiter replies every 5 minutes, updates application statuses automatically, and drafts editable responses.",
  },
  {
    icon: FileText,
    title: "Smart Resume Matching",
    description:
      "Extracts skills from PDF/DOCX resumes and computes weighted compatibility across required skills, experience, and salary.",
  },
  {
    icon: BarChart3,
    title: "Real-Time Funnel Analytics",
    description:
      "Live PostgreSQL KPIs and Recharts visualizations track daily discovery, submission velocity, and interview conversion.",
  },
];

const WORKFLOW_STEPS = [
  {
    step: "01",
    title: "Connect Profile, Skills & Resumes",
    description:
      "Upload your PDF/DOCX resume, configure target roles, locations, salary, and connect Gmail OAuth 2.0.",
  },
  {
    step: "02",
    title: "Autonomous 30-Min Discovery & AI Match",
    description:
      "Always-on BullMQ workers pull global openings, deduplicate listings, and score compatibility against your verified profile.",
  },
  {
    step: "03",
    title: "Auto-Submit & Track Recruiter Replies",
    description:
      "Eligible applications submit automatically on supported portals while Gmail sync tracks confirmations, interviews, and offers.",
  },
];

const PREVIEW_ROWS = [
  {
    role: "Full Stack Developer (Next.js / Node)",
    company: "Razorpay",
    location: "Bengaluru · Hybrid",
    match: "96%",
    status: "Auto-Applied",
    badge: "success" as const,
  },
  {
    role: "React.js / TypeScript Engineer",
    company: "Linear",
    location: "Remote · Worldwide",
    match: "94%",
    status: "Interview",
    badge: "info" as const,
  },
  {
    role: "MERN Stack Developer",
    company: "Meesho",
    location: "Bengaluru · Onsite",
    match: "89%",
    status: "Shortlisted",
    badge: "success" as const,
  },
  {
    role: "Frontend Engineer",
    company: "CRED",
    location: "India · Hybrid",
    match: "82%",
    status: "Needs Attention",
    badge: "warning" as const,
  },
];

export function LandingPage() {
  const { user, isLoading } = useAuth();

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Sticky Glassmorphic Navbar */}
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/75 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link
            href="/"
            className="flex items-center gap-2.5 font-semibold tracking-tight"
          >
            <Image
              src="/jobpilot-logo.png"
              alt="JobPilot AI"
              width={36}
              height={36}
              className="h-9 w-9 rounded-full object-cover shadow-sm ring-1 ring-primary/25"
            />
            <span className="text-base font-bold tracking-tight">
              JobPilot <span className="text-primary">AI</span>
            </span>
          </Link>

          <nav className="hidden items-center gap-7 text-sm font-medium text-muted-foreground md:flex">
            <a href="#features" className="transition-colors hover:text-foreground">
              Features
            </a>
            <a href="#workflow" className="transition-colors hover:text-foreground">
              Workflow
            </a>
            <Link href="/jobs" className="transition-colors hover:text-foreground">
              Jobs
            </Link>
            <Link
              href="/dashboard"
              className="transition-colors hover:text-foreground"
            >
              Dashboard
            </Link>
          </nav>

          <div className="flex items-center gap-2.5">
            <ThemeToggle />
            {!isLoading && user ? (
              <Button size="sm" asChild className="shadow-sm shadow-primary/20">
                <Link href="/dashboard">
                  Open Workspace
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            ) : (
              <>
                <Button variant="ghost" size="sm" asChild>
                  <Link href="/login">Sign In</Link>
                </Button>
                <Button size="sm" asChild className="shadow-sm shadow-primary/20">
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

      {/* Hero Section with Mesh & Subtle Grid */}
      <section className="relative overflow-hidden border-b border-border/60 hero-mesh">
        <div className="pointer-events-none absolute inset-0 bg-grid-subtle opacity-45" />
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-12 lg:py-24">
          <div className="space-y-6 lg:col-span-6 animate-fade-up">
            <Badge
              variant="secondary"
              className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-xs font-medium text-primary"
            >
              <Sparkles className="h-3.5 w-3.5 animate-pulse-soft" />
              Autonomous 30-Min Job Sync & AI Auto-Apply
            </Badge>

            <h1 className="text-4xl font-bold tracking-tight text-foreground sm:text-5xl lg:text-[3.25rem] lg:leading-[1.1]">
              Your AI career copilot that{" "}
              <span className="bg-gradient-to-r from-primary via-violet-500 to-sky-500 bg-clip-text text-transparent">
                discovers, matches & applies
              </span>{" "}
              while you sleep.
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              Built for software engineers with React, Next.js, Node.js, and
              PostgreSQL. Always-on BullMQ workers sync global job boards,
              tailor your applications, submit supported portals, and monitor
              Gmail replies automatically.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                size="lg"
                asChild
                className="shadow-md shadow-primary/25 transition-transform hover:-translate-y-0.5"
              >
                <Link href={user ? "/dashboard" : "/register"}>
                  <Zap className="h-4 w-4" />
                  {user ? "Launch Dashboard" : "Start Free Workspace"}
                </Link>
              </Button>
              <Button size="lg" variant="outline" asChild className="bg-card/70 backdrop-blur">
                <Link href="/jobs">Explore Live Jobs</Link>
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                Zero fake job listings
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                Stops safely on CAPTCHA / MFA
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Compass className="h-3.5 w-3.5 text-sky-500" />
                24/7 Render + Redis workers
              </span>
            </div>
          </div>

          {/* Floating Command Center Preview Card */}
          <div className="lg:col-span-6 animate-fade-up-delay-2">
            <Card className="glass-surface animate-float-slow overflow-hidden shadow-2xl shadow-primary/10">
              <CardHeader className="flex flex-row items-center justify-between border-b border-border/60 bg-muted/30 px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse-soft" />
                  <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Live Automation Pipeline
                  </CardTitle>
                </div>
                <Badge variant="outline" className="text-[10px] font-mono">
                  Sync: Every 30m
                </Badge>
              </CardHeader>
              <CardContent className="space-y-4 p-5">
                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-lg border border-border/60 bg-background/70 p-3">
                    <p className="text-[11px] text-muted-foreground">Matched</p>
                    <p className="mt-0.5 text-xl font-bold">94%</p>
                  </div>
                  <div className="rounded-lg border border-border/60 bg-background/70 p-3">
                    <p className="text-[11px] text-muted-foreground">Sources</p>
                    <p className="mt-0.5 text-xl font-bold">9 Active</p>
                  </div>
                  <div className="rounded-lg border border-border/60 bg-background/70 p-3">
                    <p className="text-[11px] text-muted-foreground">Gmail Sync</p>
                    <p className="mt-0.5 text-xl font-bold text-emerald-500">
                      Live
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  {PREVIEW_ROWS.map((row) => (
                    <div
                      key={row.role}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-background/65 px-3.5 py-2.5 transition-colors hover:border-primary/30"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-foreground">
                          {row.role}
                        </p>
                        <p className="truncate text-[11px] text-muted-foreground">
                          {row.company} · {row.location}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="text-xs font-semibold text-primary">
                          {row.match}
                        </span>
                        <Badge variant={row.badge} className="text-[10px]">
                          {row.status}
                        </Badge>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* Features Grid */}
      <section id="features" className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <div className="mx-auto max-w-2xl text-center space-y-3 mb-12 animate-fade-up">
          <Badge variant="outline" className="rounded-full px-3 py-0.5 text-xs">
            Platform Capabilities
          </Badge>
          <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Everything needed for autonomous job hunting
          </h2>
          <p className="text-sm text-muted-foreground sm:text-base">
            Built with Next.js 15, shadcn/ui, Express, Prisma PostgreSQL, and
            BullMQ background workers.
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feat, idx) => {
            const Icon = feat.icon;
            return (
              <Card
                key={feat.title}
                style={{ animationDelay: `${idx * 60}ms` }}
                className="group animate-fade-up hover:-translate-y-1 hover:border-primary/35 hover:shadow-lg hover:shadow-primary/5"
              >
                <CardHeader className="space-y-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-primary/15 to-violet-500/10 text-primary ring-1 ring-primary/20 transition-transform duration-200 group-hover:scale-110">
                    <Icon className="h-5 w-5" />
                  </div>
                  <CardTitle className="text-base">{feat.title}</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {feat.description}
                  </p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      {/* 3-Step Workflow */}
      <section
        id="workflow"
        className="border-y border-border/60 bg-muted/25 py-20"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mx-auto max-w-2xl text-center space-y-3 mb-12">
            <Badge variant="outline" className="rounded-full px-3 py-0.5 text-xs">
              How It Works
            </Badge>
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
              From resume upload to interview tracking
            </h2>
          </div>

          <div className="grid gap-6 md:grid-cols-3">
            {WORKFLOW_STEPS.map((item) => (
              <Card
                key={item.step}
                className="relative overflow-hidden border-border/70 bg-card/90 hover:border-primary/30"
              >
                <CardHeader className="space-y-2">
                  <span className="inline-flex w-fit rounded-md bg-primary/10 px-2.5 py-1 font-mono text-xs font-bold text-primary">
                    STEP {item.step}
                  </span>
                  <CardTitle className="text-lg">{item.title}</CardTitle>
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

      {/* Footer */}
      <footer className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 py-10 text-xs text-muted-foreground sm:flex-row sm:px-6">
        <div className="flex items-center gap-2 font-medium text-foreground">
          <Image
            src="/jobpilot-logo.png"
            alt="JobPilot AI"
            width={20}
            height={20}
            className="h-5 w-5 rounded-full object-cover"
          />
          <span>JobPilot AI</span>
          <span className="text-muted-foreground">· Autonomous Career Ops</span>
        </div>
        <div className="flex items-center gap-5">
          <Link href="/dashboard" className="hover:text-foreground">
            Dashboard
          </Link>
          <Link href="/jobs" className="hover:text-foreground">
            Jobs
          </Link>
          <Link href="/applications" className="hover:text-foreground">
            Applications
          </Link>
          <Link href="/emails" className="hover:text-foreground">
            Emails
          </Link>
        </div>
      </footer>
    </div>
  );
}
