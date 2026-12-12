/**
 * Provider hibernation policy.
 *
 * A hidden provider's WebContentsView can be destroyed to free the memory
 * its website was using. The provider's persistent session partition is
 * left untouched, so sign-ins survive and the site simply reloads when
 * the provider is selected again.
 */

/** Minutes of being hidden before a provider hibernates. 0 means never. */
export const hibernateOptions = [0, 1, 5, 10, 30, 60] as const;
export type HibernateMinutes = (typeof hibernateOptions)[number];

export const defaultHibernateMinutes: HibernateMinutes = 10;

export function normalizeHibernateMinutes(value: unknown): HibernateMinutes {
  return (hibernateOptions as readonly unknown[]).includes(value)
    ? (value as HibernateMinutes)
    : defaultHibernateMinutes;
}

export type HibernateCandidate = {
  isActive: boolean;
  hasView: boolean;
  /** Epoch ms when the provider was last visible (or loaded). */
  lastUsedAt: number;
};

export function hibernateDueAt(
  candidate: HibernateCandidate,
  timeoutMinutes: HibernateMinutes
): number | null {
  if (timeoutMinutes === 0 || candidate.isActive || !candidate.hasView) return null;
  return candidate.lastUsedAt + timeoutMinutes * 60_000;
}

export function isHibernateDue(
  candidate: HibernateCandidate,
  timeoutMinutes: HibernateMinutes,
  now: number
): boolean {
  const dueAt = hibernateDueAt(candidate, timeoutMinutes);
  return dueAt !== null && now >= dueAt;
}

/** Milliseconds from `now` until hibernation is due, or null if it never is. */
export function msUntilHibernate(
  candidate: HibernateCandidate,
  timeoutMinutes: HibernateMinutes,
  now: number
): number | null {
  const dueAt = hibernateDueAt(candidate, timeoutMinutes);
  return dueAt === null ? null : Math.max(0, dueAt - now);
}
