import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "JobPilot AI",
    short_name: "JobPilot AI",
    description:
      "Autonomous AI job discovery, resume matching, auto-apply, and recruiter tracking.",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#090d16",
    theme_color: "#6366f1",
    orientation: "portrait",
    icons: [
      {
        src: "/jobpilot-logo.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/jobpilot-logo.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  };
}
