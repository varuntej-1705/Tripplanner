import type { Metadata } from "next";
import { FriendsView } from "./friends-view";

export const metadata: Metadata = { title: "My friends" };

export default function FriendsPage() {
  return <FriendsView />;
}
