import type { Booking, Expense, Role, TripMember } from "@/lib/data/types";

export function roleOf(members: TripMember[], userId: string | null | undefined, tripId?: string): Role | null {
  if (!userId) return null;
  const m = members.find((x) => x.userId === userId && (!tripId || x.tripId === tripId));
  return m?.role ?? null;
}

/** Owner and planner can edit the itinerary, days and shared plan. */
export function canManage(role: Role | null | undefined): boolean {
  return role === "owner" || role === "planner";
}

export function isOwner(role: Role | null | undefined): boolean {
  return role === "owner";
}

/** Private bookings are visible only to their creator — even to owners. */
export function canViewBooking(booking: Pick<Booking, "visibility" | "createdBy">, userId: string | null | undefined): boolean {
  if (!userId) return false;
  return booking.visibility === "group" || booking.createdBy === userId;
}

export function canEditBooking(booking: Pick<Booking, "visibility" | "createdBy">, userId: string | null | undefined, role: Role | null | undefined): boolean {
  if (!userId) return false;
  if (booking.createdBy === userId) return true;
  return canManage(role) && booking.visibility === "group";
}

/** Creator or owner/planner can edit or delete an expense. */
export function canEditExpense(expense: Pick<Expense, "createdBy">, userId: string | null | undefined, role: Role | null | undefined): boolean {
  if (!userId) return false;
  return expense.createdBy === userId || canManage(role);
}

export function canPropose(role: Role | null | undefined): boolean {
  return role !== null && role !== undefined;
}
