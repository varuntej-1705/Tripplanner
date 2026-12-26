import type { ItineraryItem, Suggestion } from "@/lib/data/types";

/**
 * Fairness meter. Every confirmed itinerary item is credited to the member whose
 * idea it was (`sourceUserId`, falling back to `createdBy`). Members with no credited
 * pick yet but with open ideas are "boosted".
 */

export type FairnessLabel = "empty" | "balanced" | "uneven" | "lopsided";

export interface MemberFairness {
  userId: string;
  credited: number;
  openIdeas: number;
  boosted: boolean;
  share: number;
  targetShare: number;
}

export interface FairnessReport {
  totalCredited: number;
  memberCount: number;
  index: number | null;
  label: FairnessLabel;
  members: MemberFairness[];
  boostedIds: string[];
}

export function creditOf(item: Pick<ItineraryItem, "sourceUserId" | "createdBy">): string {
  return item.sourceUserId ?? item.createdBy;
}

export function computeFairness(memberIds: string[], items: ItineraryItem[], suggestions: Suggestion[]): FairnessReport {
  const memberSet = new Set(memberIds);
  const n = memberIds.length;
  const credited = new Map<string, number>();
  const openIdeas = new Map<string, number>();
  for (const id of memberIds) {
    credited.set(id, 0);
    openIdeas.set(id, 0);
  }
  let totalCredited = 0;
  for (const item of items) {
    if (item.status !== "confirmed") continue;
    const who = creditOf(item);
    if (!memberSet.has(who)) continue;
    credited.set(who, (credited.get(who) ?? 0) + 1);
    totalCredited++;
  }
  for (const s of suggestions) {
    if (s.status !== "open") continue;
    if (!memberSet.has(s.proposedBy)) continue;
    openIdeas.set(s.proposedBy, (openIdeas.get(s.proposedBy) ?? 0) + 1);
  }
  const targetShare = n > 0 ? 1 / n : 0;
  let index: number | null = null;
  let label: FairnessLabel = "empty";
  if (totalCredited > 0 && n > 0) {
    let deviation = 0;
    for (const id of memberIds) {
      deviation += Math.abs((credited.get(id) ?? 0) / totalCredited - targetShare);
    }
    index = Math.max(0, Math.min(1, 1 - deviation / 2));
    label = index >= 0.75 ? "balanced" : index >= 0.5 ? "uneven" : "lopsided";
  }
  const members: MemberFairness[] = memberIds.map((userId) => {
    const c = credited.get(userId) ?? 0;
    const open = openIdeas.get(userId) ?? 0;
    return {
      userId,
      credited: c,
      openIdeas: open,
      boosted: totalCredited > 0 && c === 0 && open > 0,
      share: totalCredited > 0 ? c / totalCredited : 0,
      targetShare,
    };
  });
  return {
    totalCredited,
    memberCount: n,
    index,
    label,
    members,
    boostedIds: members.filter((m) => m.boosted).map((m) => m.userId),
  };
}

export const FAIRNESS_LABELS: Record<FairnessLabel, string> = {
  empty: "Nothing scheduled yet",
  balanced: "Balanced",
  uneven: "Uneven",
  lopsided: "Lopsided",
};

export function fairnessSummary(report: FairnessReport): string {
  if (report.index === null) return "Nothing scheduled yet";
  return `${FAIRNESS_LABELS[report.label]} · ${Math.round(report.index * 100)}%`;
}

export interface RankedSuggestionInput {
  suggestion: Suggestion;
  score: number;
}

/**
 * Voting board order: boosted ideas first, then raw score (never altered),
 * then the proposer with fewer credited picks, then oldest.
 */
export function sortSuggestions(input: RankedSuggestionInput[], report: FairnessReport): RankedSuggestionInput[] {
  const byUser = new Map(report.members.map((m) => [m.userId, m]));
  return [...input].sort((a, b) => {
    const fa = byUser.get(a.suggestion.proposedBy);
    const fb = byUser.get(b.suggestion.proposedBy);
    const ba = fa?.boosted ? 1 : 0;
    const bb = fb?.boosted ? 1 : 0;
    if (ba !== bb) return bb - ba;
    if (a.score !== b.score) return b.score - a.score;
    const ca = fa?.credited ?? 0;
    const cb = fb?.credited ?? 0;
    if (ca !== cb) return ca - cb;
    return a.suggestion.createdAt.localeCompare(b.suggestion.createdAt) || a.suggestion.id.localeCompare(b.suggestion.id);
  });
}

/** Plan B ranking bonus: boosted ideas effectively get +2 positions. */
export function boostBonus(userId: string, report: FairnessReport): number {
  return report.boostedIds.includes(userId) ? 2 : 0;
}

/** Recompute suggestion scores from votes. */
export function scoreVotes(votes: Array<{ suggestionId: string; value: 1 | -1 }>): Map<string, { score: number; up: number; down: number }> {
  const map = new Map<string, { score: number; up: number; down: number }>();
  for (const v of votes) {
    const entry = map.get(v.suggestionId) ?? { score: 0, up: 0, down: 0 };
    entry.score += v.value;
    if (v.value === 1) entry.up++;
    else entry.down++;
    map.set(v.suggestionId, entry);
  }
  return map;
}
