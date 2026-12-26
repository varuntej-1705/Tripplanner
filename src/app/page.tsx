import type { Metadata } from "next";
import { Landing } from "@/components/landing";

export const metadata: Metadata = {
  title: "Quorum — Plan together. Split fairly. Bend, don't break.",
  description:
    "A group trip planner with a shared itinerary, idea voting, fair expense splitting, private budgets, a Plan B engine the group approves, and an offline guide to today.",
};

export default function LandingPage() {
  return <Landing />;
}
