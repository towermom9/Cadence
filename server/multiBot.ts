import type { CadenceDatabase } from "./db";

export interface WorkerBotLike {
  start(): Promise<void>;
  destroy?(): Promise<void>;
  stop?(): Promise<void>;
  isReady?(): boolean;
  getUsername?(): string | null;
  getGuildCount?(): number;
  client?: {
    isReady(): boolean;
    user?: { username?: string | null } | null;
    guilds?: { cache?: { size: number } };
  };
}

export interface WorkerBotSummary {
  index: number;
  ready: boolean;
  username: string | null;
  guildCount: number;
}

export interface MultiBotCoordinatorOptions<TWorker extends WorkerBotLike = WorkerBotLike> {
  primaryBot: unknown;
  db: CadenceDatabase;
  tokens: string[];
  createWorkerBot: (opts: {
    token: string;
    workerIndex: number;
    db: CadenceDatabase;
  }) => TWorker;
}

interface WorkerEntry<TWorker extends WorkerBotLike> {
  index: number;
  bot: TWorker;
}

export class MultiBotCoordinator<TWorker extends WorkerBotLike = WorkerBotLike> {
  private readonly tokens: string[];
  private readonly db: CadenceDatabase;
  private readonly createWorkerBot: MultiBotCoordinatorOptions<TWorker>["createWorkerBot"];
  private workers: WorkerEntry<TWorker>[] = [];
  private started = false;

  constructor(opts: MultiBotCoordinatorOptions<TWorker>) {
    this.db = opts.db;
    this.createWorkerBot = opts.createWorkerBot;

    const seen = new Set<string>();
    this.tokens = [];
    for (const raw of opts.tokens ?? []) {
      const token = raw.trim();
      if (!token || seen.has(token)) continue;
      seen.add(token);
      this.tokens.push(token);
    }
  }

  async startAll(): Promise<void> {
    if (this.started || this.tokens.length === 0) return;
    this.started = true;

    for (let i = 0; i < this.tokens.length; i++) {
      const workerIndex = i + 1;
      const token = this.tokens[i];
      let bot: TWorker | null = null;
      try {
        bot = this.createWorkerBot({
          token,
          workerIndex,
          db: this.db,
        });
        await bot.start();
        this.workers.push({ index: workerIndex, bot });
        const name = this.readUsername(bot) || `worker-${workerIndex}`;
        console.log(`[MultiBot] Worker #${workerIndex} started (${name}).`);
      } catch (error) {
        console.error(`[MultiBot] Failed to start worker #${workerIndex}:`, error);
        if (bot) {
          await this.shutdownWorker(bot);
        }
      }
    }
  }

  async stopAll(): Promise<void> {
    const entries = [...this.workers];
    this.workers = [];
    this.started = false;
    for (const entry of entries) {
      await this.shutdownWorker(entry.bot);
    }
  }

  getWorkerCount(): number {
    return this.workers.length;
  }

  getWorkerSummaries(): WorkerBotSummary[] {
    return this.workers.map(({ index, bot }) => ({
      index,
      ready: this.readReady(bot),
      username: this.readUsername(bot),
      guildCount: this.readGuildCount(bot),
    }));
  }

  private async shutdownWorker(bot: TWorker): Promise<void> {
    try {
      if (typeof bot.destroy === "function") {
        await bot.destroy();
      } else if (typeof bot.stop === "function") {
        await bot.stop();
      }
    } catch {
      // Ignore cleanup errors during shutdown
    }
  }

  private readReady(bot: TWorker): boolean {
    if (typeof bot.isReady === "function") return Boolean(bot.isReady());
    if (typeof bot.client?.isReady === "function") return Boolean(bot.client.isReady());
    return false;
  }

  private readUsername(bot: TWorker): string | null {
    if (typeof bot.getUsername === "function") return bot.getUsername();
    return bot.client?.user?.username ?? null;
  }

  private readGuildCount(bot: TWorker): number {
    if (typeof bot.getGuildCount === "function") return bot.getGuildCount();
    return bot.client?.guilds?.cache?.size ?? 0;
  }
}
