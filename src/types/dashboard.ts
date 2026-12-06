export type DateRangeKey = "7d" | "30d" | "90d" | "all";

export type WorkMode = "Remote" | "Hybrid" | "Onsite";

export type JobOpeningStatus = "New" | "Shortlisted" | "Applied";

export type ApplicationStatus =
  | "Successful"   
  | "Pending"
  | "Interview"
  | "Rejected";   

export type TimelineCategory =  
  | "Discovery"
  | "Application"
  | "Response"
  | "Resume";

export interface DashboardMetrics {
  totalJobsFound: number;
  jobsDelta: string;
  totalApplications: number;
  applicationsDelta: string;
  successfulApplications: number;
  successfulDelta: string;
  pendingApplications: number;
  pendingDelta: string;
  interviews: number;
  interviewsDelta: string;
  rejections: number;
  rejectionsDelta: string;
  employerResponses: number;
  responsesDelta: string;
}

export interface DailyActivityPoint {
  date: string;
  applications: number;
  responses: number;
  interviews: number;
}

export interface WeeklySearchPoint {
  week: string;
  jobsFound: number;
  shortlisted: number;
  applied: number;
}

export interface JobOpening {
  id: string;
  title: string;
  company: string;
  location: string;
  workMode: WorkMode;
  salary: string;
  matchScore: number;
  source: string;
  status: JobOpeningStatus;
  postedAt: string;
  daysAgo: number;
}

export interface RecentApplication {
  id: string;
  role: string;
  company: string;
  resumeVersion: string;
  status: ApplicationStatus;
  employerResponse: string;
  appliedAt: string;
  daysAgo: number;
}

export interface AutomationEvent {
  id: string;
  title: string;
  description: string;
  category: TimelineCategory;
  status: "completed" | "active" | "attention";
  timestamp: string;
  daysAgo: number;
}
