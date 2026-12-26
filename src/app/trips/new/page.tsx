import type { Metadata } from "next";
import { NewTripView } from "./new-trip-view";

export const metadata: Metadata = { title: "Start a trip" };

export default function NewTripPage() {
  return <NewTripView />;
}
