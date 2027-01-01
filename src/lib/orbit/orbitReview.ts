/**
 * The Orbit's weekly, monthly and yearly reviews: which period is up for review, the
 * numbers in it, and the vault note it exports to.
 *
 * Pure functions of their inputs (and an explicit `now`), so the period
 * boundaries and the stats are unit-tested without a database. Days are local
 * "YYYY-MM-DD" strings throughout, compared as strings.
 */

/** The Orbit's React Query keys start with this; saving a completion or focus run refreshes them. */
export const ORBIT_QUERY_KEY = ["orbit"] as const;

export * from "@/lib/orbit/reviewPeriods";
export * from "@/lib/orbit/reviewStats";
export * from "@/lib/orbit/reviewFormat";
export * from "@/lib/orbit/reviewNote";
