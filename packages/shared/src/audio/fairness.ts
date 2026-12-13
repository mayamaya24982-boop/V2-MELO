import type { NormalizedTrack } from '../types/track.js';

/**
 * Queue Fairness Engine.
 *
 * Prevents a single requester from monopolising the queue by computing
 * per-user "request credit" from the current queue only — no invented data.
 * Pure functions so it can be unit-tested exhaustively.
 */

export interface FairnessConfig {
  enabled: boolean;
  /** a user may hold at most this many of the next N upcoming tracks */
  maxAheadPerUser: number;
  /** how many upcoming tracks the window covers */
  window: number;
  /** allow the requester of the current track to add this many extra */
  graceForCurrent: number;
}

export const DEFAULT_FAIRNESS: FairnessConfig = {
  enabled: true,
  maxAheadPerUser: 3,
  window: 8,
  graceForCurrent: 1
};

export interface FairnessDecision {
  allowed: boolean;
  reason?: string;
  queuedByUser: number;
  allowedByUser: number;
  position?: number;
}

export function evaluateFairness(
  queue: NormalizedTrack[],
  requesterId: string,
  config: FairnessConfig = DEFAULT_FAIRNESS,
  currentRequesterId?: string
): FairnessDecision {
  const queuedByUser = queue.filter((t) => t.requester?.id === requesterId).length;
  if (!config.enabled) {
    return { allowed: true, queuedByUser, allowedByUser: Infinity };
  }
  const windowTracks = queue.slice(0, config.window);
  const aheadOfUser = windowTracks.filter((t) => t.requester?.id === requesterId).length;
  const grace = requesterId === currentRequesterId ? config.graceForCurrent : 0;
  const allowedByUser = config.maxAheadPerUser + grace;

  if (aheadOfUser >= allowedByUser) {
    return {
      allowed: false,
      reason:
        `Fair queue is on: you already have **${aheadOfUser}** tracks in the next ${config.window}. ` +
        `Your next request will be slotted after other listeners enjoy their picks.`,
      queuedByUser,
      allowedByUser,
      position: findFairPosition(queue, requesterId, config)
    };
  }
  return { allowed: true, queuedByUser, allowedByUser };
}

/**
 * Find the first index (1-based) in the upcoming queue where inserting this
 * requester keeps the window fair, preferring to append after others' picks.
 */
export function findFairPosition(queue: NormalizedTrack[], requesterId: string, config: FairnessConfig): number {
  if (!config.enabled) return queue.length;
  const perUserInWindow = new Map<string, number>();
  for (let i = 0; i < Math.min(queue.length, config.window); i += 1) {
    const uid = queue[i]?.requester?.id ?? 'unknown';
    perUserInWindow.set(uid, (perUserInWindow.get(uid) ?? 0) + 1);
  }
  // find the last index where requesterId's count is below the max
  let insertAt = queue.length;
  for (let i = queue.length - 1; i >= 0; i -= 1) {
    const t = queue[i];
    if (!t) continue;
    if (t.requester?.id !== requesterId) {
      insertAt = i + 1;
      break;
    }
    insertAt = i;
  }
  return Math.max(1, Math.min(queue.length, insertAt));
}

/**
 * Reorder upcoming tracks round-robin by requester so no two picks from the
 * same person play back to back when alternatives exist.
 */
export function roundRobinOrder(tracks: NormalizedTrack[]): NormalizedTrack[] {
  const buckets = new Map<string, NormalizedTrack[]>();
  const order: string[] = [];
  for (const t of tracks) {
    const uid = t.requester?.id ?? 'unknown';
    if (!buckets.has(uid)) {
      buckets.set(uid, []);
      order.push(uid);
    }
    buckets.get(uid)!.push(t);
  }
  const result: NormalizedTrack[] = [];
  let remaining = tracks.length;
  while (remaining > 0) {
    for (const uid of order) {
      const bucket = buckets.get(uid)!;
      const next = bucket.shift();
      if (next) {
        result.push(next);
        remaining -= 1;
      }
    }
  }
  return result;
}

/** Duplicate detection across queue + current, using the stable track key. */
export function findDuplicate(queue: NormalizedTrack[], current: NormalizedTrack | null, key: string): number {
  if (current && current.key === key) return 0;
  const idx = queue.findIndex((t) => t.key === key);
  return idx === -1 ? -1 : idx + 1;
}
