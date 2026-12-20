import { installDebugLogger } from "./logger";

installDebugLogger();

import { CadenceBot } from "./bot";
import { applyStoredConfig, config } from "./config";
import { CadenceDatabase } from "./db";
import { MultiBotCoordinator, type WorkerBotLike } from "./multiBot";
import { createWebApp } from "./web";
import { CadenceWsHub } from "./ws";

async function main() {
  const db = new CadenceDatabase(config.dataDir);
  db.pruneExpiredSessions();
  applyStoredConfig(db.getAppConfig());

  const bot = new CadenceBot(db);
  const wsHub = new CadenceWsHub(bot, db);

  bot.setStateChangeHandler((guildId) => {
    wsHub.broadcastGuild(guildId);
  });

  bot.setPositionSyncHandler((guildId, position, playing, paused) => {
    wsHub.broadcastPosition(guildId, position, playing, paused);
  });

  bot.setToastHandler((guildId, level, message) => {
    wsHub.broadcastToast(guildId, level, message);
  });

  bot.setUserPlaylistsChangeHandler((userId) => {
    wsHub.notifyPlaylistsChanged(userId);
  });

  bot.setGuildCommunityPlaylistsChangeHandler((guildId) => {
    wsHub.broadcastGuildPlaylists(guildId);
  });

  bot.setUserVoiceGuildChangeHandler((userId, guildId) => {
    wsHub.syncUserVoiceGuild(userId, guildId);
  });

  bot.setLavalinkStatusChangeHandler(() => {
    wsHub.broadcastMeta();
  });

  const app = createWebApp(bot, db, wsHub);

  const server = Bun.serve({
    hostname: config.host,
    port: config.port,
    fetch: app.fetch,
    websocket: wsHub.websocket,
  });

  console.log(`[Cadence] Server listening on http://${config.host}:${server.port}`);
  console.log(`[Cadence] Dashboard URL: ${config.dashboardUrl}`);

  if (config.needsSetup) {
    console.log(
      `[Cadence] First-time setup required - open ${config.dashboardUrl} in your browser to run the setup wizard.`
    );
  }

  // Start Discord bot concurrently inside the same process
  bot.start().catch((error) => {
    console.error("[Bot] Failed to log in to Discord:", error);
  });

  let multiBot: MultiBotCoordinator<WorkerBotLike> | null = null;
  if (config.additionalBotTokens.length > 0) {
    multiBot = new MultiBotCoordinator({
      primaryBot: bot,
      db,
      tokens: config.additionalBotTokens,
      createWorkerBot: ({ token, workerIndex, db: workerDb }) => {
        const workerBot = new CadenceBot(workerDb, undefined, undefined, {
          isWorkerInstance: true,
          workerIndex,
        });
        return {
          start: async () => {
            await workerBot.client.login(token);
          },
          stop: () => workerBot.stop(),
          isReady: () => workerBot.isReady(),
          client: workerBot.client,
        };
      },
    });
    void multiBot.startAll().catch((error) => {
      console.error("[MultiBot] Failed to start worker bots:", error);
    });
  }

  const sessionPruneTimer = setInterval(() => {
    db.pruneExpiredSessions();
  }, 60 * 60 * 1000);

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[Cadence] Received ${signal}, shutting down...`);
    clearInterval(sessionPruneTimer);
    server.stop(true);
    if (multiBot) {
      await multiBot.stopAll().catch(() => {});
    }
    await bot.stop().catch(() => {});
    db.close();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((error) => {
  console.error("[Cadence] Fatal startup error:", error);
  process.exit(1);
});
