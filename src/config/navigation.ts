import {
  BarChart3,
  Bot,
  Briefcase,
  FileText,
  LayoutDashboard,
  Mail,
  Send,
  Settings,
  Sparkles,
} from "lucide-react";
import type { NavGroup, NavItem } from "@/types/navigation";

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Workspace",
    items: [
      {
        title: "Dashboard",
        href: "/dashboard",
        icon: LayoutDashboard,
        description: "Overview of your job search workspace and readiness.",
      },
      {
        title: "AI Agent",
        href: "/agent",
        icon: Bot,
        description: "Central autonomous AI agent orchestrating jobs, resumes, applications, and Gmail.",
      },
      {
        title: "Jobs",
        href: "/jobs",
        icon: Briefcase,
        description: "Discover, organize, and track target roles.",
      },
      {
        title: "Recommendations",
        href: "/recommendations",
        icon: Sparkles,
        description: "AI-ranked job recommendations tailored to your resume & activity.",
      },
      {
        title: "Applications",
        href: "/applications",
        icon: Send,
        description: "Monitor submitted applications and interview stages.",
      },
      {
        title: "Emails",
        href: "/emails",
        icon: Mail,
        description: "Recruiter correspondence, follow-ups, and thread tracking.",
      },
    ],
  },
  {
    label: "Profile & Insights",
    items: [
      {
        title: "Resume",
        href: "/resume",
        icon: FileText,
        description: "Manage master resumes, tailored versions, and skills.",
      },
      {
        title: "Analytics",
        href: "/analytics",
        icon: BarChart3,
        description: "Response rates, pipeline velocity, and funnel metrics.",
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
