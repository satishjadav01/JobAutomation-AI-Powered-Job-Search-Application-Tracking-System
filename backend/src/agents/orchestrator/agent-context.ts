import { prisma } from "../../lib/prisma";
import { DEFAULT_USER_PREFERENCES } from "../../services/discovery/matcher";
import type { AgentUserContext } from "./agent-types";

/**
 * Loads sanitized, user-isolated context for the Central AI Agent.
 * Never exposes passwords, OAuth tokens, or API keys.
 */
export async function buildAgentUserContext(
  userId: string
): Promise<AgentUserContext> {
  const [user, profile, skills, primaryResume, settings, memories] =
    await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: { fullName: true, email: true },
      }),
      prisma.userProfile.findUnique({ where: { userId } }),
      prisma.skill.findMany({ where: { userId }, select: { name: true } }),
      prisma.resume.findFirst({
        where: { userId },
        orderBy: [{ isPrimary: "desc" }, { createdAt: "desc" }],
        select: { extractedSkills: true, experienceYears: true },
      }),
      prisma.automationSetting.findUnique({ where: { userId } }),
      prisma.agentMemory.findMany({
        where: { userId },
        orderBy: { updatedAt: "desc" },
        take: 25,
        select: { key: true, category: true, value: true },
      }),
    ]);

  const mergedSkills = Array.from(
    new Set([
      ...skills.map((s) => s.name),
      ...(primaryResume?.extractedSkills ?? []),
      ...DEFAULT_USER_PREFERENCES.skills,
    ])
  );

  return {
    userId,
    fullName: user?.fullName ?? "Candidate",
    email: user?.email ?? "",
    headline: profile?.headline ?? null,
    location: profile?.location ?? null,
    targetRole: profile?.targetRole ?? null,
    experienceYears:
      primaryResume?.experienceYears ?? profile?.experienceYears ?? 1.5,
    skills: mergedSkills,
    preferredRoles:
      settings?.preferredRoles && settings.preferredRoles.length > 0
        ? settings.preferredRoles
        : DEFAULT_USER_PREFERENCES.roles,
    preferredLocations:
      settings?.preferredLocations && settings.preferredLocations.length > 0
        ? settings.preferredLocations
        : DEFAULT_USER_PREFERENCES.locations,
    preferredCountries: settings?.preferredCountries ?? ["India", "Worldwide"],
    minMatchScore: settings?.minMatchScore ?? 75,
    autoDiscoverJobs: settings?.autoDiscoverJobs ?? false,
    autoApplyEnabled: settings?.autoApplyEnabled ?? false,
    agentAutoExecuteExternal: settings?.agentAutoExecuteExternal ?? false,
    agentMaxSteps: Math.min(8, Math.max(1, settings?.agentMaxSteps ?? 6)),
    memories,
  };
}
