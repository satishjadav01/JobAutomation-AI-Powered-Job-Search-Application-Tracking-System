import {
  BarChart3,
  Bot,
  Briefcase,
  Building2,
  CalendarCheck2,
  FileText,
  LayoutDashboard,
  Mail,
  Send,
  Settings,
  Sliders,
  Sparkles,
  Users,
} from "lucide-react";
import type { NavGroup, NavItem } from "@/types/navigation";

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Workspace",
    items: [
      {
        title: "Overview",
        href: "/dashboard",
        icon: LayoutDashboard,
        description: "Command center for job discovery, applications, and AI readiness.",
      },
      {
        title: "Find Jobs",
        href: "/jobs",
        icon: Briefcase,
        description: "Discover, filter, and import live worldwide openings.",
      },
      {
        title: "Job Recommendations",
        href: "/recommendations",
        icon: Sparkles,
        description: "AI-ranked matches scored against your resume and preferences.",
      },
      {
        title: "Applications Tracker",
        href: "/applications",
        icon: Send,
        description: "Track submitted applications, approvals, and portal status.",
      },
      {
        title: "Interview Tracker",
        href: "/applications?status=INTERVIEW",
        icon: CalendarCheck2,
        description: "Monitor active interview loops and recruiter scheduling.",
      },
    ],
  },
  {
    label: "Intelligence & AI",
    items: [
      {
        title: "AI Agent",
        href: "/agent",
        icon: Bot,
        description: "Autonomous AI orchestrator for search, matching, and outreach.",
      },
      {
        title: "Company Intelligence",
        href: "/agent?tab=companies",
        icon: Building2,
        description: "Research hiring companies, open roles, and activity.",
      },
      {
        title: "Recruiter Finder",
        href: "/agent?tab=recruiters",
        icon: Users,
        description: "Discover public recruiter contacts and outreach drafts.",
      },
      {
        title: "Recruiter Emails",
        href: "/emails",
        icon: Mail,
        description: "Gmail sync, AI triage, and approved reply drafts.",
      },
    ],
  },
  {
    label: "Profile & System",
    items: [
      {
        title: "Resume Management",
        href: "/resume",
        icon: FileText,
        description: "Upload master resumes, parse skills, and tailor cover letters.",
      },
      {
        title: "Analytics",
        href: "/analytics",
        icon: BarChart3,
        description: "Response rates, source conversion, and pipeline velocity.",
      },
      {
        title: "Automation Settings",
        href: "/settings?tab=automation",
        icon: Sliders,
        description: "Configure auto-discovery, auto-apply rules, and AI budgets.",
      },
      {
        title: "Settings",
        href: "/settings",
        icon: Settings,
        description: "Workspace preferences, theme, and account configuration.",
      },
    ],
  },
];

export const ALL_NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((group) => group.items);
