import type { Metadata } from "next";
import { JoinByCodeView } from "./join-by-code-view";

export const metadata: Metadata = { title: "Join with code" };

export default function JoinByCodePage() {
  return <JoinByCodeView />;
}
