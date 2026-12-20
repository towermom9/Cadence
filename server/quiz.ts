import { splitArtists } from "@shared/artists";
import type { TrackDTO } from "@shared/types";
import type { MusicService, RequesterInfo } from "./music";

export type QuizSource =
  | "history"
  | "playlist"
  | "pop"
  | "rock"
  | "electronic"
  | "anime"
  | "hiphop"
  | "kpop"
  | "2000s"
  | "2010s";

export interface QuizChoice {
  index: number;
  label: string;
  title: string;
  author: string;
}

export interface QuizRoundView {
  round: number;
  totalRounds: number;
  choices: QuizChoice[];
  endsAt: number;
  track: TrackDTO;
}

export interface QuizScoreEntry {
  userId: string;
  username: string;
  score: number;
}

export interface QuizSessionStatus {
  guildId: string;
  hostId: string;
  voiceChannelId: string;
  textChannelId: string;
  source: QuizSource;
  round: number;
  totalRounds: number;
  active: boolean;
  roundActive: boolean;
  endsAt: number | null;
  scores: QuizScoreEntry[];
  currentTitle?: string;
  currentAuthor?: string;
}

export interface QuizRoundWinner {
  userId: string;
  username: string;
  points: number;
  via: "button" | "title" | "artist";
}

export interface QuizRoundEndResult {
  round: number;
  totalRounds: number;
  track: TrackDTO;
  winner: QuizRoundWinner | null;
  reason: "guessed" | "timeout" | "stopped";
  scores: QuizScoreEntry[];
}

export interface QuizEndResult {
  guildId: string;
  source: QuizSource;
  totalRounds: number;
  reason: "completed" | "stopped" | "error";
  scores: QuizScoreEntry[];
}

export interface QuizCallbacks {
  onRoundStart?: (
    guildId: string,
    textChannelId: string,
    view: QuizRoundView
  ) => void | Promise<void>;
  onRoundEnd?: (
    guildId: string,
    textChannelId: string,
    result: QuizRoundEndResult
  ) => void | Promise<void>;
  onQuizEnd?: (
    guildId: string,
    textChannelId: string,
    result: QuizEndResult
  ) => void | Promise<void>;
  onCorrectGuess?: (
    guildId: string,
    textChannelId: string,
    guess: QuizRoundWinner & { round: number }
  ) => void | Promise<void>;
}

export interface StartQuizOptions {
  guildId: string;
  voiceChannelId: string;
  textChannelId: string;
  hostId: string;
  rounds?: number;
  source: QuizSource;
  playlistTracks?: TrackDTO[];
  historyTracks?: TrackDTO[];
}

export interface ButtonGuessResult {
  accepted: boolean;
  correct: boolean;
  points: number;
  alreadyAnswered: boolean;
  message: string;
}

export interface ChatGuessResult {
  matched: boolean;
  via: "title" | "artist" | null;
  points: number;
}

const ROUND_DURATION_MS = 30_000;
const INTERMISSION_MS = 2_500;
const MIN_POOL_SIZE = 4;
const DEFAULT_ROUNDS = 5;
const MIN_ROUNDS = 3;
const MAX_ROUNDS = 15;

const GENRE_QUERIES: Record<Exclude<QuizSource, "history" | "playlist">, string[]> = {
  pop: ["top pop hits", "biggest pop songs"],
  rock: ["classic rock anthems", "alternative rock hits"],
  electronic: ["electronic dance hits", "edm classics"],
  anime: ["popular anime openings", "best anime theme songs"],
  hiphop: ["classic hip hop hits", "top rap songs"],
  kpop: ["top kpop hits", "biggest kpop songs"],
  "2000s": ["2000s pop rock hits", "throwback 2000s songs"],
  "2010s": ["2010s billboard hits", "best songs of 2010s"],
};

const QUIZ_BOT_REQUESTER: RequesterInfo = {
  id: "cadence-quiz",
  username: "Music Quiz",
  avatarUrl: null,
};

export function normalizeGuessText(raw: string): string {
  return (raw || "")
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/\b(?:feat|ft|featuring)\b\.?.*$/i, " ")
    .replace(/\s*-\s*topic\s*$/i, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function trackDedupeKey(track: TrackDTO): string {
  const id = (track.identifier || "").trim().toLowerCase();
  const titleNorm = normalizeGuessText(track.title);
  const authorNorm = normalizeGuessText(track.author);
  if (titleNorm) return `ta:${titleNorm}::${authorNorm}`;
  if (id) return `id:${id}`;
  return "";
}

function shuffleArray<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function formatChoiceLabel(title: string, author: string): string {
  const cleanTitle = title.trim() || "Unknown Track";
  const cleanAuthor = author.replace(/\s*-\s*topic$/i, "").trim();
  const full = cleanAuthor ? `${cleanTitle} - ${cleanAuthor}` : cleanTitle;
  return full.length > 80 ? `${full.slice(0, 77).trimEnd()}...` : full;
}

interface InternalQuizSession {
  guildId: string;
  hostId: string;
  voiceChannelId: string;
  textChannelId: string;
  source: QuizSource;
  pool: TrackDTO[];
  targets: TrackDTO[];
  totalRounds: number;
  round: number;
  roundActive: boolean;
  currentTrack: TrackDTO | null;
  currentChoices: QuizChoice[];
  correctIndex: number;
  endsAt: number | null;
  scores: Map<string, { username: string; score: number }>;
  wrongButtonUsers: Set<string>;
  artistBonusUsers: Set<string>;
  roundTimer?: ReturnType<typeof setTimeout>;
  nextRoundTimer?: ReturnType<typeof setTimeout>;
}

export class MusicQuizManager {
  private sessions = new Map<string, InternalQuizSession>();

  constructor(
    private music: MusicService,
    private callbacks: QuizCallbacks = {}
  ) {}

  hasActiveQuiz(guildId: string): boolean {
    return this.sessions.has(guildId);
  }

  getStatus(guildId: string): QuizSessionStatus | null {
    const session = this.sessions.get(guildId);
    if (!session) return null;
    return {
      guildId: session.guildId,
      hostId: session.hostId,
      voiceChannelId: session.voiceChannelId,
      textChannelId: session.textChannelId,
      source: session.source,
      round: session.round,
      totalRounds: session.totalRounds,
      active: true,
      roundActive: session.roundActive,
      endsAt: session.endsAt,
      scores: this.getSortedScores(session),
      currentTitle: session.currentTrack?.title,
      currentAuthor: session.currentTrack?.author,
    };
  }

  private getSortedScores(session: InternalQuizSession): QuizScoreEntry[] {
    return [...session.scores.entries()]
      .map(([userId, entry]) => ({ userId, username: entry.username, score: entry.score }))
      .toSorted((a, b) => b.score - a.score || a.username.localeCompare(b.username));
  }

  private addScore(
    session: InternalQuizSession,
    userId: string,
    username: string,
    points: number
  ): void {
    const prev = session.scores.get(userId);
    if (prev) {
      prev.username = username || prev.username;
      prev.score += points;
    } else {
      session.scores.set(userId, { username: username || "Listener", score: points });
    }
  }

  private clearTimers(session: InternalQuizSession): void {
    if (session.roundTimer) {
      clearTimeout(session.roundTimer);
      session.roundTimer = undefined;
    }
    if (session.nextRoundTimer) {
      clearTimeout(session.nextRoundTimer);
      session.nextRoundTimer = undefined;
    }
  }

  private dedupePlayableTracks(tracks: readonly TrackDTO[]): TrackDTO[] {
    const seen = new Set<string>();
    const out: TrackDTO[] = [];
    for (const track of tracks) {
      if (!track || track.isStream) continue;
      if (!track.title?.trim() || !track.author?.trim()) continue;
      const key = trackDedupeKey(track);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(track);
    }
    return out;
  }

  private async buildTrackPool(opts: StartQuizOptions): Promise<TrackDTO[]> {
    let initial: TrackDTO[] = [];
    if (opts.source === "playlist") {
      initial = this.dedupePlayableTracks(opts.playlistTracks ?? []);
    } else if (opts.source === "history") {
      initial = this.dedupePlayableTracks(opts.historyTracks ?? []);
    }

    if (initial.length >= MIN_POOL_SIZE) {
      return initial;
    }

    const queries =
      opts.source === "history" || opts.source === "playlist"
        ? GENRE_QUERIES.pop
        : GENRE_QUERIES[opts.source] ?? GENRE_QUERIES.pop;

    const combined: TrackDTO[] = [...initial];
    for (const query of queries) {
      try {
        const res = await this.music.search(query, "ytmsearch", QUIZ_BOT_REQUESTER, opts.guildId);
        if (res?.tracks?.length) {
          combined.push(...res.tracks);
        }
      } catch {
        // Continue trying remaining fallback queries
      }
      if (this.dedupePlayableTracks(combined).length >= MAX_ROUNDS + 5) {
        break;
      }
    }

    return this.dedupePlayableTracks(combined);
  }

  async startQuiz(opts: StartQuizOptions): Promise<QuizSessionStatus> {
    if (this.sessions.has(opts.guildId)) {
      throw new Error("A music quiz is already running in this server.");
    }

    const rawRounds =
      typeof opts.rounds === "number" && Number.isFinite(opts.rounds)
        ? Math.round(opts.rounds)
        : DEFAULT_ROUNDS;
    const requestedRounds = Math.max(MIN_ROUNDS, Math.min(MAX_ROUNDS, rawRounds));

    const pool = await this.buildTrackPool(opts);
    if (pool.length < MIN_POOL_SIZE) {
      throw new Error("Need at least 4 unique tracks to start a music quiz.");
    }

    const shuffled = shuffleArray(pool);
    const totalRounds = Math.min(requestedRounds, shuffled.length);
    const targets = shuffled.slice(0, totalRounds);

    const session: InternalQuizSession = {
      guildId: opts.guildId,
      hostId: opts.hostId,
      voiceChannelId: opts.voiceChannelId,
      textChannelId: opts.textChannelId,
      source: opts.source,
      pool: shuffled,
      targets,
      totalRounds,
      round: 0,
      roundActive: false,
      currentTrack: null,
      currentChoices: [],
      correctIndex: 0,
      endsAt: null,
      scores: new Map(),
      wrongButtonUsers: new Set(),
      artistBonusUsers: new Set(),
    };

    this.sessions.set(opts.guildId, session);
    try {
      await this.startNextRound(session);
    } catch (error) {
      this.clearTimers(session);
      this.sessions.delete(opts.guildId);
      throw error;
    }

    return this.getStatus(opts.guildId)!;
  }

  private async startNextRound(session: InternalQuizSession): Promise<void> {
    if (this.sessions.get(session.guildId) !== session) return;

    const nextIdx = session.round;
    if (nextIdx >= session.totalRounds) {
      this.endQuiz(session, "completed");
      return;
    }

    const target = session.targets[nextIdx];
    const targetKey = trackDedupeKey(target);
    const distractors = shuffleArray(
      session.pool.filter((t) => trackDedupeKey(t) !== targetKey)
    ).slice(0, 3);

    const options = shuffleArray([target, ...distractors]);
    const correctIndex = options.findIndex((t) => trackDedupeKey(t) === targetKey);
    const choices: QuizChoice[] = options.map((t, index) => ({
      index,
      label: formatChoiceLabel(t.title, t.author),
      title: t.title,
      author: t.author,
    }));

    session.round = nextIdx + 1;
    session.currentTrack = target;
    session.currentChoices = choices;
    session.correctIndex = correctIndex >= 0 ? correctIndex : 0;
    session.wrongButtonUsers.clear();
    session.artistBonusUsers.clear();

    await this.music.enqueue(
      session.guildId,
      session.voiceChannelId,
      [target],
      "replace",
      QUIZ_BOT_REQUESTER,
      session.textChannelId,
      {
        skipAutoplayPopulate: true,
        queueName: "Music Quiz",
      }
    );

    if (this.sessions.get(session.guildId) !== session) {
      return;
    }

    if (target.duration >= 60_000) {
      const seekPos = Math.round(target.duration * 0.25);
      await this.music.seek(session.guildId, seekPos).catch(() => {});
    }

    const endsAt = Date.now() + ROUND_DURATION_MS;
    session.roundActive = true;
    session.endsAt = endsAt;

    session.roundTimer = setTimeout(() => {
      this.finishRound(session, "timeout", null);
    }, ROUND_DURATION_MS);

    await Promise.resolve(
      this.callbacks.onRoundStart?.(session.guildId, session.textChannelId, {
        round: session.round,
        totalRounds: session.totalRounds,
        choices,
        endsAt,
        track: target,
      })
    ).catch(() => {});
  }

  private finishRound(
    session: InternalQuizSession,
    reason: "guessed" | "timeout" | "stopped",
    winner: QuizRoundWinner | null
  ): void {
    if (this.sessions.get(session.guildId) !== session) return;
    if (!session.roundActive) return;
    session.roundActive = false;
    session.endsAt = null;
    if (session.roundTimer) {
      clearTimeout(session.roundTimer);
      session.roundTimer = undefined;
    }

    const track = session.currentTrack;
    if (track) {
      void Promise.resolve(
        this.callbacks.onRoundEnd?.(session.guildId, session.textChannelId, {
          round: session.round,
          totalRounds: session.totalRounds,
          track,
          winner,
          reason,
          scores: this.getSortedScores(session),
        })
      ).catch(() => {});
    }

    if (reason === "stopped") {
      return;
    }

    if (session.round >= session.totalRounds) {
      this.endQuiz(session, "completed");
      return;
    }

    session.nextRoundTimer = setTimeout(() => {
      session.nextRoundTimer = undefined;
      void this.startNextRound(session).catch(() => {
        this.endQuiz(session, "error");
      });
    }, INTERMISSION_MS);
  }

  private endQuiz(
    session: InternalQuizSession,
    reason: "completed" | "stopped" | "error",
    stopPlayback = true
  ): QuizEndResult | null {
    if (this.sessions.get(session.guildId) !== session) return null;
    this.clearTimers(session);
    session.roundActive = false;
    session.endsAt = null;
    this.sessions.delete(session.guildId);

    const result: QuizEndResult = {
      guildId: session.guildId,
      source: session.source,
      totalRounds: session.totalRounds,
      reason,
      scores: this.getSortedScores(session),
    };

    if (stopPlayback) {
      void this.music.dismissQueue(session.guildId).catch(() => {});
    }

    void Promise.resolve(
      this.callbacks.onQuizEnd?.(session.guildId, session.textChannelId, result)
    ).catch(() => {});

    return result;
  }

  submitButtonGuess(
    guildId: string,
    userId: string,
    username: string,
    round: number,
    choiceIdx: number
  ): ButtonGuessResult {
    const session = this.sessions.get(guildId);
    if (!session || !session.roundActive || session.round !== round) {
      return {
        accepted: false,
        correct: false,
        points: 0,
        alreadyAnswered: false,
        message: "This quiz round has already ended.",
      };
    }

    if (session.wrongButtonUsers.has(userId)) {
      return {
        accepted: false,
        correct: false,
        points: 0,
        alreadyAnswered: true,
        message: "You already guessed incorrectly on this round.",
      };
    }

    if (choiceIdx === session.correctIndex) {
      this.addScore(session, userId, username, 1);
      const winner: QuizRoundWinner = {
        userId,
        username,
        points: 1,
        via: "button",
      };
      void Promise.resolve(
        this.callbacks.onCorrectGuess?.(guildId, session.textChannelId, {
          ...winner,
          round: session.round,
        })
      ).catch(() => {});
      this.finishRound(session, "guessed", winner);
      return {
        accepted: true,
        correct: true,
        points: 1,
        alreadyAnswered: false,
        message: "Correct! +1 point.",
      };
    }

    session.wrongButtonUsers.add(userId);
    return {
      accepted: true,
      correct: false,
      points: 0,
      alreadyAnswered: false,
      message: "Not quite - wait for the next round or type the song title in chat.",
    };
  }

  handleChatGuess(
    guildId: string,
    userId: string,
    username: string,
    messageText: string
  ): ChatGuessResult {
    const session = this.sessions.get(guildId);
    if (!session || !session.roundActive || !session.currentTrack) {
      return { matched: false, via: null, points: 0 };
    }

    const guessNorm = normalizeGuessText(messageText);
    if (guessNorm.length < 2) {
      return { matched: false, via: null, points: 0 };
    }

    const titleNorm = normalizeGuessText(session.currentTrack.title);
    if (
      titleNorm &&
      (guessNorm === titleNorm || (titleNorm.length >= 4 && guessNorm.includes(titleNorm)))
    ) {
      this.addScore(session, userId, username, 2);
      const winner: QuizRoundWinner = {
        userId,
        username,
        points: 2,
        via: "title",
      };
      void Promise.resolve(
        this.callbacks.onCorrectGuess?.(guildId, session.textChannelId, {
          ...winner,
          round: session.round,
        })
      ).catch(() => {});
      this.finishRound(session, "guessed", winner);
      return { matched: true, via: "title", points: 2 };
    }

    if (!session.artistBonusUsers.has(userId)) {
      const artists = splitArtists(session.currentTrack.author)
        .map((a) => normalizeGuessText(a))
        .filter((a) => a.length >= 3);
      const fallbackAuthor = normalizeGuessText(session.currentTrack.author);
      if (artists.length === 0 && fallbackAuthor.length >= 3) {
        artists.push(fallbackAuthor);
      }

      const matchedArtist = artists.some(
        (artist) => guessNorm === artist || guessNorm.includes(artist)
      );
      if (matchedArtist) {
        session.artistBonusUsers.add(userId);
        this.addScore(session, userId, username, 1);
        void Promise.resolve(
          this.callbacks.onCorrectGuess?.(guildId, session.textChannelId, {
            userId,
            username,
            points: 1,
            via: "artist",
            round: session.round,
          })
        ).catch(() => {});
        return { matched: true, via: "artist", points: 1 };
      }
    }

    return { matched: false, via: null, points: 0 };
  }

  stopQuiz(guildId: string, opts?: { stopPlayback?: boolean }): QuizEndResult | null {
    const session = this.sessions.get(guildId);
    if (!session) return null;
    if (session.roundActive) {
      this.finishRound(session, "stopped", null);
    }
    return this.endQuiz(session, "stopped", opts?.stopPlayback !== false);
  }

  destroy(): void {
    for (const guildId of [...this.sessions.keys()]) {
      this.stopQuiz(guildId, { stopPlayback: false });
    }
  }
}
