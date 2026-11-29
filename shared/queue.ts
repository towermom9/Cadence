import type { TrackDTO } from "./types";

export interface QueueTimelineSlice {
  previous: TrackDTO[];
  current: TrackDTO | null;
  queue: TrackDTO[];
}

/**
 * Collects the full manual queue timeline in chronological playback order
 * (played history oldest -> newest, current track, then upcoming manual tracks),
 * excluding Autoplay recommendations and live streams.
 */
export function collectSaveableQueueTracks({
  previous,
  current,
  queue,
}: QueueTimelineSlice): TrackDTO[] {
  const items: TrackDTO[] = [];

  // player.queue.previous stores index 0 as most-recently-played; reverse for chronological order
  for (let i = previous.length - 1; i >= 0; i--) {
    const track = previous[i];
    if (track && !track.isStream && !track.isAutoplay) {
      items.push(track);
    }
  }

  if (current && !current.isStream) {
    items.push(current);
  }

  for (const track of queue) {
    if (track && !track.isStream && !track.isAutoplay) {
      items.push(track);
    }
  }

  return items;
}

export interface FairQueueTrackLike {
  requester?: { id?: string } | null;
  isAutoplay?: boolean;
}

/**
 * Interleaves manual queue tracks round-robin by requester ID so no single user
 * monopolizes the upcoming queue, while preserving each user's relative track order
 * and leaving Autoplay tracks untouched at the tail.
 */
export function interleaveFairQueue<T extends FairQueueTrackLike>(
  tracks: T[],
  getRequesterId?: (track: T) => string,
  isAutoplayTrack?: (track: T) => boolean
): T[] {
  const manual: T[] = [];
  const autoplay: T[] = [];

  for (const track of tracks) {
    const isAuto = isAutoplayTrack ? isAutoplayTrack(track) : Boolean(track.isAutoplay);
    if (isAuto) {
      autoplay.push(track);
    } else {
      manual.push(track);
    }
  }

  if (manual.length <= 2) {
    return [...manual, ...autoplay];
  }

  const order: string[] = [];
  const buckets = new Map<string, T[]>();

  for (let i = 0; i < manual.length; i++) {
    const track = manual[i];
    const reqId = (getRequesterId ? getRequesterId(track) : track.requester?.id)?.trim() || `__anon_${i}`;
    let bucket = buckets.get(reqId);
    if (!bucket) {
      bucket = [];
      buckets.set(reqId, bucket);
      order.push(reqId);
    }
    bucket.push(track);
  }

  if (order.length <= 1) {
    return [...manual, ...autoplay];
  }

  const interleaved: T[] = [];
  let remaining = manual.length;
  let round = 0;

  while (remaining > 0) {
    for (const key of order) {
      const bucket = buckets.get(key)!;
      if (round < bucket.length) {
        interleaved.push(bucket[round]);
        remaining -= 1;
      }
    }
    round += 1;
  }

  return [...interleaved, ...autoplay];
}
