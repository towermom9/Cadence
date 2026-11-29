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
