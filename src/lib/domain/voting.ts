/** Group decision rules. A proposal passes only with a strict majority at the trip's threshold. */

export function requiredApprovals(threshold: number, eligibleCount: number): number {
  if (eligibleCount <= 0) return 1;
  // +epsilon guards against 0.6 × 5 = 2.9999999999999996 style floating-point drift
  return Math.floor(threshold * eligibleCount + 1e-9) + 1;
}

/** Rejections needed to make approval mathematically impossible. */
export function blockingRejections(threshold: number, eligibleCount: number): number {
  const required = requiredApprovals(threshold, eligibleCount);
  return Math.max(1, eligibleCount - required + 1);
}

export type TallyStatus = "open" | "approved" | "rejected";

export interface TallyResult {
  approvals: number;
  rejections: number;
  pending: number;
  eligible: number;
  required: number;
  blocking: number;
  status: TallyStatus;
}

export function tallyVotes(
  eligibleCount: number,
  threshold: number,
  votes: Array<{ userId: string; vote: "approve" | "reject" }>,
  eligibleUserIds?: string[],
): TallyResult {
  const eligible = Math.max(1, eligibleCount);
  const required = requiredApprovals(threshold, eligible);
  const blocking = blockingRejections(threshold, eligible);
  const seen = new Set<string>();
  let approvals = 0;
  let rejections = 0;
  for (const v of votes) {
    if (seen.has(v.userId)) continue;
    if (eligibleUserIds && !eligibleUserIds.includes(v.userId)) continue;
    seen.add(v.userId);
    if (v.vote === "approve") approvals++;
    else rejections++;
  }
  let status: TallyStatus = "open";
  if (approvals >= required) status = "approved";
  else if (rejections >= blocking) status = "rejected";
  return {
    approvals,
    rejections,
    pending: Math.max(0, eligible - approvals - rejections),
    eligible,
    required,
    blocking,
    status,
  };
}

/** "3 of 5 needed" — human explanation of the rule. */
export function describeQuorum(required: number, eligible: number, threshold: number): string {
  const pct = Math.round(threshold * 100);
  return `${required} of ${eligible} needed (more than ${pct}%)`;
}
