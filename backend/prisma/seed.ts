import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const email = "alex@jobpilot.ai";
  const passwordHash = await bcrypt.hash("DemoPass123!", 12);

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    await prisma.user.update({
      where: { id: existing.id },
      data: { passwordHash },
    });
    console.log("Seed user password refreshed:", email);
    return;
  }

  const user = await prisma.user.create({
    data: {
      email,
      passwordHash,
      fullName: "Alex Morgan",
      profile: {
        create: {
          headline: "Senior Full-Stack & Frontend Systems Engineer",
          location: "San Francisco, CA",
          targetRole: "Staff Frontend / Full-Stack Engineer",
          targetSalaryMin: 180000,
          targetSalaryMax: 240000,
          preferredWorkMode: "REMOTE",
          bio: "Building high-craft SaaS developer tools with React, Next.js, TypeScript, and PostgreSQL.",
        },
      },
      automationSettings: {
        create: {
          autoDiscoverJobs: false,
          autoTailorResume: false,
          requireApprovalBeforeApply: true,
          dailyApplicationLimit: 10,
          minMatchScore: 80,
          emailNotifications: true,
          compactDensity: false,
        },
      },
      skills: {
        create: [
          {
            name: "TypeScript",
            category: "Language",
            proficiency: 95,
            yearsExp: 6,
          },
          {
            name: "Next.js",
            category: "Framework",
            proficiency: 92,
            yearsExp: 4,
          },
          {
            name: "PostgreSQL",
            category: "Database",
            proficiency: 85,
            yearsExp: 5,
          },
          {
            name: "Node.js",
            category: "Runtime",
            proficiency: 90,
            yearsExp: 6,
          },
        ],
      },
      resumes: {
        create: [
          {
            title: "Full-Stack AI Systems",
            fileName: "Fullstack_AI_v4.pdf",
            summary:
              "Focused on TypeScript, Next.js, Express, and PostgreSQL architecture.",
            isPrimary: true,
          },
          {
            title: "Frontend Design Systems",
            fileName: "Frontend_Systems_v3.pdf",
            summary:
              "Design systems, accessibility, and React performance optimization.",
            isPrimary: false,
          },
        ],
      },
      notifications: {
        create: [
          {
            title: "PostgreSQL workspace seeded",
            description:
              "Sample roles, applications, and timeline logs are ready.",
            href: "/",
            isRead: false,
          },
        ],
      },
    },
    include: {
      resumes: true,
    },
  });

  const primaryResume = user.resumes[0];

  const companies = await Promise.all([
    prisma.company.upsert({
      where: { name: "Linear" },
      update: {},
      create: {
        name: "Linear",
        industry: "Developer Tools",
        location: "San Francisco, CA",
      },
    }),
    prisma.company.upsert({
      where: { name: "Vercel" },
      update: {},
      create: {
        name: "Vercel",
        industry: "Cloud Platform",
        location: "New York, NY",
      },
    }),
    prisma.company.upsert({
      where: { name: "Stripe" },
      update: {},
      create: { name: "Stripe", industry: "Fintech", location: "Seattle, WA" },
    }),
    prisma.company.upsert({
      where: { name: "Supabase" },
      update: {},
      create: { name: "Supabase", industry: "Database", location: "Remote" },
    }),
  ]);

  const now = Date.now();
  const daysAgo = (d: number) => new Date(now - d * 24 * 60 * 60 * 1000);

  const job1 = await prisma.job.create({
    data: {
      userId: user.id,
      companyId: companies[0].id,
      title: "Senior Frontend Engineer",
      location: "San Francisco, CA",
      workMode: "REMOTE",
      salaryMin: 185000,
      salaryMax: 220000,
      salaryDisplay: "$185k – $220k",
      source: "Greenhouse",
      status: "SHORTLISTED",
      isSaved: true,
      postedAt: daysAgo(1),
      jobMatches: {
        create: {
          userId: user.id,
          resumeId: primaryResume?.id,
          matchScore: 96,
          matchedSkills: ["TypeScript", "Next.js", "React"],
          missingSkills: [],
        },
      },
    },
  });

  const job2 = await prisma.job.create({
    data: {
      userId: user.id,
      companyId: companies[1].id,
      title: "Staff Full-Stack Engineer",
      location: "New York, NY",
      workMode: "REMOTE",
      salaryMin: 200000,
      salaryMax: 245000,
      salaryDisplay: "$200k – $245k",
      source: "LinkedIn",
      status: "APPLIED",
      isSaved: true,
      postedAt: daysAgo(2),
      jobMatches: {
        create: {
          userId: user.id,
          resumeId: primaryResume?.id,
          matchScore: 94,
          matchedSkills: ["Next.js", "TypeScript", "Node.js"],
          missingSkills: [],
        },
      },
    },
  });

  const job3 = await prisma.job.create({
    data: {
      userId: user.id,
      companyId: companies[2].id,
      title: "Platform UI Engineer",
      location: "Seattle, WA",
      workMode: "HYBRID",
      salaryMin: 190000,
      salaryMax: 230000,
      salaryDisplay: "$190k – $230k",
      source: "Wellfound",
      status: "APPLIED",
      isSaved: false,
      postedAt: daysAgo(5),
      jobMatches: {
        create: {
          userId: user.id,
          resumeId: primaryResume?.id,
          matchScore: 89,
          matchedSkills: ["TypeScript", "PostgreSQL"],
          missingSkills: ["Ruby"],
        },
      },
    },
  });

  await prisma.job.create({
    data: {
      userId: user.id,
      companyId: companies[3].id,
      title: "TypeScript SDK Engineer",
      location: "Global",
      workMode: "REMOTE",
      salaryMin: 165000,
      salaryMax: 195000,
      salaryDisplay: "$165k – $195k",
      source: "Greenhouse",
      status: "NEW",
      isSaved: true,
      postedAt: daysAgo(0),
      jobMatches: {
        create: {
          userId: user.id,
          resumeId: primaryResume?.id,
          matchScore: 92,
          matchedSkills: ["TypeScript", "PostgreSQL", "Node.js"],
          missingSkills: [],
        },
      },
    },
  });

  const app1 = await prisma.application.create({
    data: {
      userId: user.id,
      jobId: job2.id,
      resumeId: primaryResume?.id,
      companyName: "Vercel",
      jobTitle: "Staff Full-Stack Engineer",
      status: "INTERVIEW",
      submissionConfirmed: true,
      submissionConfirmedAt: daysAgo(2),
      approvedByUser: true,
      approvedAt: daysAgo(2),
      employerResponse: "Technical loop scheduled",
      appliedAt: daysAgo(2),
    },
  });

  const app2 = await prisma.application.create({
    data: {
      userId: user.id,
      jobId: job3.id,
      resumeId: primaryResume?.id,
      companyName: "Stripe",
      jobTitle: "Platform UI Engineer",
      status: "PENDING_APPROVAL",
      employerResponse: "Awaiting manual approval",
      appliedAt: daysAgo(4),
    },
  });

  await prisma.application.create({
    data: {
      userId: user.id,
      jobId: job1.id,
      resumeId: primaryResume?.id,
      companyName: "Linear",
      jobTitle: "Senior Frontend Engineer",
      status: "SELECTED",
      submissionConfirmed: true,
      submissionConfirmedAt: daysAgo(6),
      approvedByUser: true,
      approvedAt: daysAgo(6),
      employerResponse: "Offer extended",
      appliedAt: daysAgo(6),
    },
  });

  await prisma.applicationLog.createMany({
    data: [
      {
        userId: user.id,
        applicationId: app1.id,
        category: "RESPONSE",
        title: "Employer response detected from Vercel",
        description: "Technical loop  scheduled for Staff Full-Stack Engineer.",
        status: "ATTENTION",
        createdAt: daysAgo(0),
      },
      {
        userId: user.id,
        applicationId: app2.id,
        category: "APPLICATION",
        title: "Submitted application to Stripe",
        description:
          "Platform UI Engineer application submitted with Fullstack_AI_v4.pdf.",
        status: "COMPLETED",
        createdAt: daysAgo(4),
      },
    ],
  });

  await prisma.emailMessage.create({
    data: {
      userId: user.id,
      applicationId: app1.id,
      sender: "recruiting@vercel.com",
      recipient: email,
      subject: "Next steps: Staff Full-Stack Engineer at Vercel",
      bodyPreview:
        "Hi Alex, thanks for applying! We would love to schedule your technical architecture loop this week.",
      direction: "INBOUND",
      isRead: false,
      receivedAt: daysAgo(0),
    },
  });

  console.log("Seeded JobPilot AI PostgreSQL database for:", email);
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
