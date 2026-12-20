import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ApplicationIntegrationType,
  ChannelType,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  PermissionsBitField,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
} from "discord.js";

const tempDir = mkdtempSync(join(tmpdir(), "cadence-bot-test-"));
process.env.DATA_DIR = tempDir;

const { CadenceDatabase } = await import("../server/db");
const { CadenceBot, formatDuration, isGuildInviteAuthorized } = await import("../server/bot");
const { buildSettingsPanelComponentsV2 } = await import("../server/botUi");

function countSerializedComponents(node: unknown): number {
  if (!node || typeof node !== "object") return 0;
  const rec = node as { components?: unknown[]; accessory?: unknown };
  let total = 1;
  if (Array.isArray(rec.components)) {
    for (const child of rec.components) {
      total += countSerializedComponents(child);
    }
  }
  if (rec.accessory) {
    total += countSerializedComponents(rec.accessory);
  }
  return total;
}

const DISCORD_NAME_RE = /^[-_\p{L}\p{N}\p{sc=Deva}\p{sc=Thai}]{1,32}$/u;

function measureDiscordCommandChars(node: {
  name?: string;
  description?: string;
  choices?: { name: string; value: string | number }[];
  options?: unknown[];
}): number {
  let count = (node.name?.length ?? 0) + (node.description?.length ?? 0);
  if (Array.isArray(node.choices)) {
    for (const choice of node.choices) {
      count += String(choice.name).length + String(choice.value).length;
    }
  }
  if (Array.isArray(node.options)) {
    for (const opt of node.options) {
      count += measureDiscordCommandChars(opt as typeof node);
    }
  }
  return count;
}

function makeMockMember(opts: {
  id: string;
  roleIds?: string[];
  admin?: boolean;
  manageGuild?: boolean;
}) {
  const roleSet = new Set(opts.roleIds ?? []);
  const perms: bigint[] = [];
  if (opts.admin) perms.push(PermissionsBitField.Flags.Administrator);
  if (opts.manageGuild) perms.push(PermissionsBitField.Flags.ManageGuild);

  return {
    id: opts.id,
    permissions: new PermissionsBitField(perms),
    roles: {
      cache: {
        has: (roleId: string) => roleSet.has(roleId),
      },
    },
  };
}

describe("server/bot slash commands & 4-tier RBAC", () => {
  const db = new CadenceDatabase(tempDir);
  const bot = new CadenceBot(db, () => {}, () => {});

  afterAll(async () => {
    await bot.stop();
    db.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  test("builds all expected slash commands with valid Discord API schemas and contexts", () => {
    const definitions = CadenceBot.buildSlashCommandDefinitions().map(
      (b) => b.toJSON() as RESTPostAPIChatInputApplicationCommandsJSONBody
    );
    const names = definitions.map((d) => d.name);

    expect(new Set(names).size).toBe(definitions.length);
    expect(definitions.length).toBe(53);
    expect(names).toContain("play");
    expect(names).toContain("playnow");
    expect(names).toContain("playnext");
    expect(names).toContain("related");
    expect(names).toContain("sleeptimer");
    expect(names).toContain("community");
    expect(names).toContain("wrapped");
    expect(names).toContain("restore");
    expect(names).toContain("settings");
    expect(names).toContain("volume");
    expect(names).toContain("removedupes");
    expect(names).toContain("leavecleanup");
    expect(names).toContain("removerange");
    expect(names).toContain("reverse");
    expect(names).toContain("bump");
    expect(names).toContain("eq");
    expect(names).toContain("radio");
    expect(names).toContain("quiz");
    expect(names).toContain("whoknows");
    expect(names).toContain("leaderboard");
    expect(names).toContain("tts");

    const validateOptions = (
      opts:
        | {
            name: string;
            description: string;
            type: number;
            required?: boolean;
            choices?: { name: string; value: string | number }[];
            options?: unknown[];
          }[]
        | undefined
    ) => {
      if (!opts) return;
      expect(opts.length).toBeLessThanOrEqual(25);
      const optNames = new Set<string>();
      let seenOptional = false;

      for (const opt of opts) {
        expect(DISCORD_NAME_RE.test(opt.name)).toBe(true);
        expect(optNames.has(opt.name)).toBe(false);
        optNames.add(opt.name);
        expect(opt.description.length).toBeGreaterThanOrEqual(1);
        expect(opt.description.length).toBeLessThanOrEqual(100);

        // Non-subcommand options must list required before optional
        if (opt.type !== 1 && opt.type !== 2) {
          if (opt.required) {
            expect(seenOptional).toBe(false);
          } else {
            seenOptional = true;
          }
        }

        if (Array.isArray(opt.choices)) {
          expect(opt.choices.length).toBeLessThanOrEqual(25);
          for (const choice of opt.choices) {
            expect(String(choice.name).length).toBeGreaterThanOrEqual(1);
            expect(String(choice.name).length).toBeLessThanOrEqual(100);
            expect(String(choice.value).length).toBeGreaterThanOrEqual(1);
            expect(String(choice.value).length).toBeLessThanOrEqual(100);
          }
        }

        validateOptions(opt.options as typeof opts);
      }
    };

    for (const def of definitions) {
      expect(DISCORD_NAME_RE.test(def.name)).toBe(true);
      expect(def.description.length).toBeGreaterThanOrEqual(1);
      expect(def.description.length).toBeLessThanOrEqual(100);
      if (def.name_localizations) {
        for (const locName of Object.values(def.name_localizations)) {
          if (typeof locName === "string") {
            expect(DISCORD_NAME_RE.test(locName)).toBe(true);
          }
        }
      }
      if (def.description_localizations) {
        for (const locDesc of Object.values(def.description_localizations)) {
          if (typeof locDesc === "string") {
            expect(locDesc.length).toBeGreaterThanOrEqual(1);
            expect(locDesc.length).toBeLessThanOrEqual(100);
          }
        }
      }
      expect(def.contexts).toContain(InteractionContextType.Guild);
      expect(def.integration_types).toContain(ApplicationIntegrationType.GuildInstall);
      expect(measureDiscordCommandChars(def)).toBeLessThanOrEqual(4000);
      validateOptions(def.options as Parameters<typeof validateOptions>[0]);
    }

    const settingsCmd = definitions.find((d) => d.name === "settings");
    const subNames = (settingsCmd?.options ?? []).map((o) => o.name);
    expect(subNames.length).toBe(25);
    expect(subNames).toContain("view");
    expect(subNames).toContain("emptyvc");
    expect(subNames).toContain("playnext");
    expect(subNames).toContain("related");
    expect(subNames).toContain("maxhistory");
    expect(subNames).toContain("lyrics");
    expect(subNames).toContain("ytmvideos");
    expect(subNames).toContain("guard");
    expect(subNames).toContain("requestchannel");
    expect(subNames).toContain("voteskip");
    expect(subNames).toContain("queue");
    expect(subNames).toContain("timezone");
    expect(subNames).toContain("wrapped");
    expect(subNames).toContain("panel");
    expect(subNames).toContain("roles");
    expect(subNames).toContain("channels");
    expect(subNames).toContain("vcstatus");
    expect(subNames).toContain("sponsorblock");

    const playlistCmd = definitions.find((d) => d.name === "playlist");
    const playlistSubNames = (playlistCmd?.options ?? []).map((o) => o.name);
    expect(playlistSubNames).toContain("import");
    expect(playlistSubNames).toContain("sync");

    const communityCmd = definitions.find((d) => d.name === "community");
    const communitySubNames = (communityCmd?.options ?? []).map((o) => o.name);
    expect(communitySubNames).toContain("remove");
    expect(communitySubNames).toContain("rename");
    expect(communitySubNames).toContain("delete");
  });

  test("keeps 100% parity between slash definitions, interaction handlers, and /help", () => {
    const definitions = CadenceBot.buildSlashCommandDefinitions().map((b) => b.toJSON());
    const defNames = new Set(definitions.map((d) => d.name));
    const src = readFileSync(join(import.meta.dir, "../server/bot.ts"), "utf8");

    const slashSection = src.slice(
      src.indexOf("switch (interaction.commandName)"),
      src.indexOf("private async handlePlaylistCommand")
    );
    const handledNames = new Set(
      [...slashSection.matchAll(/case\s+"([a-z0-9_-]+)":/g)].map((m) => m[1])
    );

    expect([...defNames].filter((n) => !handledNames.has(n))).toEqual([]);
    expect([...handledNames].filter((n) => !defNames.has(n))).toEqual([]);

    // Verify /help mentions every registered slash command
    const helpStart = src.indexOf('case "help":');
    const helpEnd = src.indexOf('case "ping":', helpStart);
    const helpSection = src.slice(helpStart, helpEnd);
    const helpCmds = new Set([...helpSection.matchAll(/`\/([a-z0-9_-]+)/g)].map((m) => m[1]));
    expect([...defNames].filter((n) => !helpCmds.has(n))).toEqual([]);

    // Verify /settings subcommands match handleSettingsCommand
    const settingsDef = definitions.find((d) => d.name === "settings");
    const settingsSubs = new Set((settingsDef?.options ?? []).map((o) => o.name));
    const settingsSection = src.slice(
      src.indexOf("private async handleSettingsCommand"),
      src.indexOf("private async handleSelectMenu")
    );
    const handledSettingsSubs = new Set(
      [...settingsSection.matchAll(/sub === "([a-z0-9_-]+)"/g)].map((m) => m[1])
    );
    expect([...settingsSubs].filter((s) => !handledSettingsSubs.has(s))).toEqual([]);

    // Verify /playlist subcommands match handlePlaylistCommand
    const playlistDef = definitions.find((d) => d.name === "playlist");
    const playlistSubs = new Set((playlistDef?.options ?? []).map((o) => o.name));
    const playlistSection = src.slice(
      src.indexOf("private async handlePlaylistCommand"),
      src.indexOf("private async handleCommunityCommand")
    );
    const handledPlaylistSubs = new Set(
      [...playlistSection.matchAll(/sub === "([a-z0-9_-]+)"/g)].map((m) => m[1])
    );
    expect([...playlistSubs].filter((s) => !handledPlaylistSubs.has(s))).toEqual([]);

    // Verify /community subcommands match handleCommunityCommand
    const communityDef = definitions.find((d) => d.name === "community");
    const communitySubs = new Set((communityDef?.options ?? []).map((o) => o.name));
    const communitySection = src.slice(
      src.indexOf("private async handleCommunityCommand"),
      src.indexOf("private async handleSettingsCommand")
    );
    const handledCommunitySubs = new Set(
      [...communitySection.matchAll(/sub === "([a-z0-9_-]+)"/g)].map((m) => m[1])
    );
    expect([...communitySubs].filter((s) => !handledCommunitySubs.has(s))).toEqual([]);
  });

  test("registerSlashCommands syncs all commands with retry and clears stale guild copies", async () => {
    let attempts = 0;
    let syncedPayload: { name: string }[] = [];
    let staleGuildCleared = false;
    let cleanGuildTouched = false;

    const staleGuild = {
      id: "guild-stale",
      name: "Stale Guild",
      commands: {
        fetch: async () => new Map([["old-1", { name: "play" }]]),
        set: async (cmds: unknown[]) => {
          staleGuildCleared = Array.isArray(cmds) && cmds.length === 0;
        },
      },
    };
    const cleanGuild = {
      id: "guild-clean",
      name: "Clean Guild",
      commands: {
        fetch: async () => new Map(),
        set: async () => {
          cleanGuildTouched = true;
        },
      },
    };

    const internal = bot as unknown as {
      client: {
        application: {
          commands: {
            fetch?: () => Promise<Map<string, { name: string; description: string; options?: unknown[] }>>;
            set: (payload: { name: string }[]) => Promise<Map<string, { name: string }>>;
          };
        };
        guilds: {
          cache: {
            values: () => IterableIterator<typeof staleGuild>;
          };
        };
      };
    };

    const originalApp = internal.client.application;
    const originalValues = internal.client.guilds.cache.values;
    const origError = console.error;
    const origLog = console.log;
    console.error = () => {};
    console.log = () => {};
    try {
      internal.client.application = {
        commands: {
          fetch: async () => new Map(),
          set: async (payload) => {
            attempts += 1;
            if (attempts === 1) {
              throw new Error("Transient 502");
            }
            syncedPayload = payload;
            return new Map(payload.map((cmd, idx) => [String(idx), { name: cmd.name }]));
          },
        },
      };
      internal.client.guilds.cache.values = () => [staleGuild, cleanGuild].values();

      const synced = await bot.registerSlashCommands(3, 0);
      expect(attempts).toBe(2);
      expect(synced.length).toBe(53);
      expect(synced).toContain("related");
      expect(synced).toContain("sleeptimer");
      expect(synced).toContain("community");
      expect(synced).toContain("wrapped");
      expect(synced).toContain("removedupes");
      expect(synced).toContain("quiz");
      expect(synced).toContain("whoknows");
      expect(synced).toContain("leaderboard");
      expect(synced).toContain("tts");
      expect(syncedPayload.map((c) => c.name)).toContain("related");
      expect(syncedPayload.map((c) => c.name)).toContain("sleeptimer");
      expect(syncedPayload.map((c) => c.name)).toContain("community");
      expect(syncedPayload.map((c) => c.name)).toContain("wrapped");
      expect(staleGuildCleared).toBe(true);
      expect(cleanGuildTouched).toBe(false);

      // When live commands already match identically, skip redundant commands.set()
      let redundantSetCalled = false;
      const liveMap = new Map(
        CadenceBot.buildSlashCommandDefinitions().map((b, idx) => {
          const json = b.toJSON();
          return [
            String(idx),
            { name: json.name, description: json.description, options: json.options ?? [] },
          ];
        })
      );
      internal.client.application = {
        commands: {
          fetch: async () => liveMap,
          set: async () => {
            redundantSetCalled = true;
            return new Map();
          },
        },
      };
      const skipped = await bot.registerSlashCommands(3, 0);
      expect(redundantSetCalled).toBe(false);
      expect(skipped.length).toBe(53);
    } finally {
      console.error = origError;
      console.log = origLog;
      internal.client.application = originalApp;
      internal.client.guilds.cache.values = originalValues;
    }
  });

  test("formats durations cleanly for Discord embeds", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(185_000)).toBe("3:05");
    expect(formatDuration(3_723_000)).toBe("1:02:03");
  });

  test("resolves 4-tier guild RBAC across mocked Discord members and roles", () => {
    const guildId = "mock-guild-1";
    db.updateGuildSettings(guildId, {
      accessRoleIds: ["role-member"],
      djRoleId: "role-dj",
      adminRoleIds: ["role-admin"],
    });

    const memberMap = new Map([
      ["user-none", makeMockMember({ id: "user-none" })],
      ["user-tier1", makeMockMember({ id: "user-tier1", roleIds: ["role-member"] })],
      ["user-dj", makeMockMember({ id: "user-dj", roleIds: ["role-dj"] })],
      ["user-admin", makeMockMember({ id: "user-admin", roleIds: ["role-admin"] })],
      ["user-manage", makeMockMember({ id: "user-manage", manageGuild: true })],
      ["user-owner", makeMockMember({ id: "user-owner" })],
      ["user-bot-owner", makeMockMember({ id: "user-bot-owner" })],
    ]);

    const mockGuild = {
      id: guildId,
      ownerId: "user-owner",
      members: {
        cache: {
          get: (id: string) => memberMap.get(id),
        },
      },
    };

    const internal = bot as unknown as {
      botOwnerIds: Set<string>;
      client: {
        guilds: {
          cache: {
            get: (id: string) => typeof mockGuild | undefined;
            values: () => IterableIterator<typeof mockGuild>;
          };
        };
      };
    };
    internal.botOwnerIds.add("user-bot-owner");
    internal.client.guilds.cache.get = (id: string) => (id === guildId ? mockGuild : undefined);

    expect(bot.getUserAccessTier(guildId, "user-bot-owner")).toBe("bot_owner");
    expect(bot.getUserAccessTier(guildId, "user-owner")).toBe("server_owner");
    expect(bot.isGuildOwner(guildId, "user-owner")).toBe(true);
    expect(bot.getUserAccessTier(guildId, "user-admin")).toBe("admin");
    expect(bot.getUserAccessTier(guildId, "user-manage")).toBe("admin");
    expect(bot.getUserAccessTier(guildId, "user-dj")).toBe("dj");
    expect(bot.getUserAccessTier(guildId, "user-tier1")).toBe("user");
    expect(bot.getUserAccessTier(guildId, "user-none")).toBe("none");

    expect(bot.hasGuildAccess(guildId, "user-none")).toBe(false);
    expect(bot.hasGuildAccess(guildId, "user-dj")).toBe(true);
    expect(bot.isGuildAdmin(guildId, "user-dj")).toBe(false);
    expect(bot.isGuildAdmin(guildId, "user-admin")).toBe(true);
  });

  test("falls back to bot guild cache when OAuth guilds are empty and enforces owner-only invites", () => {
    const guildId = "guild-fallback-1";
    const memberMap = new Map([
      [
        "member-1",
        {
          ...makeMockMember({ id: "member-1" }),
          voice: { channelId: "vc-1" },
        },
      ],
    ]);

    const mockGuild = {
      id: guildId,
      name: "Mutual Music Server",
      ownerId: "owner-1",
      memberCount: 12,
      iconURL: () => "https://cdn.discordapp.com/icons/guild-fallback-1/icon.webp",
      members: {
        cache: {
          get: (id: string) => memberMap.get(id),
          has: (id: string) => memberMap.has(id),
        },
      },
    };

    const internal = bot as unknown as {
      client: {
        user: { id: string; username: string; displayAvatarURL: () => string } | null;
        guilds: {
          cache: {
            get: (id: string) => typeof mockGuild | undefined;
            values: () => IterableIterator<typeof mockGuild>;
          };
        };
      };
    };
    const prevGet = internal.client.guilds.cache.get;
    const prevValues = internal.client.guilds.cache.values;
    const prevUser = internal.client.user;

    try {
      internal.client.guilds.cache.get = (id: string) => (id === guildId ? mockGuild : undefined);
      internal.client.guilds.cache.values = () => [mockGuild].values();
      internal.client.user = {
        id: "bot-client-123",
        username: "Cadence",
        displayAvatarURL: () => "https://cdn.discordapp.com/avatars/bot.png",
      };

      // OAuth returned [] (e.g. expired access token after restart), but bot cache still finds the mutual server
      const mutual = bot.getUserGuildContext("member-1", []);
      expect(mutual.length).toBe(1);
      expect(mutual[0].id).toBe(guildId);
      expect(mutual[0].name).toBe("Mutual Music Server");
      expect(mutual[0].botPresent).toBe(true);
      expect(mutual[0].inVoice).toBe(true);

      // Non-members are NOT leaked from bot cache and fail hasGuildAccess even when accessRoleIds is empty
      expect(bot.getUserGuildContext("stranger-999", [])).toEqual([]);
      expect(bot.hasGuildAccess(guildId, "stranger-999")).toBe(false);
      expect(bot.hasGuildAccess("non-existent-guild", "member-1")).toBe(false);
      expect(bot.hasGuildAccess(guildId, "member-1")).toBe(true);
      expect(bot.getUserAccessTier(guildId, "stranger-999")).toBe("none");

      // Owner-Only Invites hides inviteUrl from non-owners while keeping it for Bot Owner
      db.updateOwnerOnlyInvites(true);
      const regularMeta = bot.getBotMeta(undefined, { isBotOwner: false });
      const ownerMeta = bot.getBotMeta(undefined, { isBotOwner: true });
      expect(regularMeta.ownerOnlyInvites).toBe(true);
      expect(regularMeta.inviteUrl).toBeNull();
      expect(ownerMeta.ownerOnlyInvites).toBe(true);
      expect(ownerMeta.inviteUrl).toContain("bot-client-123");

      db.updateOwnerOnlyInvites(false);
      expect(bot.getBotMeta(undefined, { isBotOwner: false }).inviteUrl).toContain("bot-client-123");
    } finally {
      internal.client.guilds.cache.get = prevGet;
      internal.client.guilds.cache.values = prevValues;
      internal.client.user = prevUser;
    }

    // Pure invite authorization policy checks
    expect(
      isGuildInviteAuthorized({
        ownerOnlyInvites: false,
        botOwnerIds: ["owner-bot"],
        guildOwnerId: "other-user",
        auditLogAvailable: true,
        auditLogExecutorId: "other-user",
        ownerCanManageInGuild: false,
      })
    ).toBe(true);

    expect(
      isGuildInviteAuthorized({
        ownerOnlyInvites: true,
        botOwnerIds: ["owner-bot"],
        guildOwnerId: "owner-bot",
        auditLogAvailable: false,
        auditLogExecutorId: null,
        ownerCanManageInGuild: false,
      })
    ).toBe(true);

    expect(
      isGuildInviteAuthorized({
        ownerOnlyInvites: true,
        botOwnerIds: ["owner-bot"],
        guildOwnerId: "other-owner",
        auditLogAvailable: true,
        auditLogExecutorId: "owner-bot",
        ownerCanManageInGuild: false,
      })
    ).toBe(true);

    // Reject if audit log proves someone else added the bot, even if owner has ManageGuild there
    expect(
      isGuildInviteAuthorized({
        ownerOnlyInvites: true,
        botOwnerIds: ["owner-bot"],
        guildOwnerId: "other-owner",
        auditLogAvailable: true,
        auditLogExecutorId: "someone-else",
        ownerCanManageInGuild: true,
      })
    ).toBe(false);

    // Fallback without ViewAuditLog: allow if bot owner can manage the server, reject otherwise
    expect(
      isGuildInviteAuthorized({
        ownerOnlyInvites: true,
        botOwnerIds: ["owner-bot"],
        guildOwnerId: "other-owner",
        auditLogAvailable: false,
        auditLogExecutorId: null,
        ownerCanManageInGuild: true,
      })
    ).toBe(true);

    expect(
      isGuildInviteAuthorized({
        ownerOnlyInvites: true,
        botOwnerIds: ["owner-bot"],
        guildOwnerId: "other-owner",
        auditLogAvailable: false,
        auditLogExecutorId: null,
        ownerCanManageInGuild: false,
      })
    ).toBe(false);
  });

  test("resolveUserGuildContext fetches uncached members on OAuth hits and uses voiceStates fallback", async () => {
    const guildId = "guild-uncached-1";
    const fetchedMember = {
      ...makeMockMember({ id: "uncached-1", manageGuild: true }),
      voice: { channelId: null },
    };
    const memberCache = new Map<string, typeof fetchedMember>();
    let fetchCalls = 0;

    const mockGuild = {
      id: guildId,
      name: "Large Guild",
      ownerId: "someone-else",
      memberCount: 500,
      iconURL: () => null,
      voiceStates: {
        cache: new Map([["uncached-1", { channelId: "vc-99" }]]),
      },
      members: {
        cache: {
          get: (id: string) => memberCache.get(id),
          has: (id: string) => memberCache.has(id),
        },
        fetch: async (id: string) => {
          fetchCalls += 1;
          if (id === "uncached-1") {
            memberCache.set(id, fetchedMember);
            return fetchedMember;
          }
          return null;
        },
      },
    };

    const internal = bot as unknown as {
      client: {
        guilds: {
          cache: {
            get: (id: string) => typeof mockGuild | undefined;
            values: () => IterableIterator<typeof mockGuild>;
          };
        };
      };
    };
    const prevGet = internal.client.guilds.cache.get;
    const prevValues = internal.client.guilds.cache.values;
    try {
      internal.client.guilds.cache.get = (id: string) => (id === guildId ? mockGuild : undefined);
      internal.client.guilds.cache.values = () => [mockGuild].values();

      const summaries = await bot.resolveUserGuildContext("uncached-1", [
        { id: guildId, name: "Large Guild", icon: null, permissions: "0", owner: false },
      ]);
      expect(fetchCalls).toBe(1);
      expect(summaries).toHaveLength(1);
      expect(summaries[0].inVoice).toBe(true);
      expect(summaries[0].canManage).toBe(true);
      expect(summaries[0].accessTier).toBe("admin");
    } finally {
      internal.client.guilds.cache.get = prevGet;
      internal.client.guilds.cache.values = prevValues;
    }
  });

  test("removes dead legacy handlers, enforces DJ/vote RBAC on pause/resume/back, and includes SetVoiceChannelStatus in invites", () => {
    const src = readFileSync(join(import.meta.dir, "../server/bot.ts"), "utf8");

    expect(src).not.toContain("cadence:lyrics");
    expect(src).not.toContain("cadence:prev");
    expect(src).not.toContain("cadence:tracks");
    expect(src).not.toContain("cadence:effects");

    // Verify slash /pause, /resume, /back enforce requirePrivileged (with vote-pause fallback on /pause)
    const slashPause = src.slice(src.indexOf('case "pause":'), src.indexOf('case "resume":'));
    expect(slashPause).toContain('castVoteAction(guildId, member.id, "pause")');
    expect(slashPause).toContain("this.requirePrivileged(guildId, member.id)");

    const slashResume = src.slice(src.indexOf('case "resume":'), src.indexOf('case "skip":'));
    expect(slashResume).toContain("this.requirePrivileged(guildId, member.id)");

    const slashBack = src.slice(src.indexOf('case "back":'), src.indexOf('case "seek":'));
    expect(slashBack).toContain("this.requirePrivileged(guildId, member.id)");

    // Verify controller buttons cadence:back and cadence:pause enforce RBAC (with vote-pause fallback)
    const btnBack = src.slice(src.indexOf('case "cadence:back":'), src.indexOf('case "cadence:pause":'));
    expect(btnBack).toContain("this.requirePrivileged(guildId, member.id)");

    const btnPause = src.slice(src.indexOf('case "cadence:pause":'), src.indexOf('case "cadence:skip":'));
    expect(btnPause).toContain('castVoteAction(guildId, member.id, "pause")');
    expect(btnPause).toContain("this.requirePrivileged(guildId, member.id)");

    // Verify invite link permissions include SetVoiceChannelStatus
    const internal = bot as unknown as {
      client: { user: { id: string; username: string; displayAvatarURL: () => string } | null };
    };
    const prevUser = internal.client.user;
    try {
      internal.client.user = {
        id: "bot-invite-test",
        username: "Cadence",
        displayAvatarURL: () => "https://cdn.discordapp.com/avatars/bot.png",
      };
      db.updateOwnerOnlyInvites(false);
      const meta = bot.getBotMeta(undefined, { isBotOwner: true });
      expect(meta.inviteUrl).toBeTruthy();
      const invitePerms = BigInt(new URL(meta.inviteUrl!).searchParams.get("permissions") ?? "0");
      expect((invitePerms & PermissionFlagsBits.SetVoiceChannelStatus) !== 0n).toBe(true);
    } finally {
      internal.client.user = prevUser;
    }
  });

  test("buildSettingsPanelComponentsV2 uses IsComponentsV2 with no content/embeds and <= 40 components", () => {
    const settings = db.updateGuildSettings("guild-v2-panel", {
      djRoleId: "123456789012345678",
      accessRoleIds: ["223456789012345678"],
      adminRoleIds: ["323456789012345678"],
      requestChannelId: "423456789012345678",
      allowedTextChannelIds: ["523456789012345678"],
      allowedVoiceChannelIds: ["623456789012345678"],
      sponsorBlockEnabled: true,
      ttsAnnouncements: true,
    });

    const payload = buildSettingsPanelComponentsV2(
      { id: "guild-v2-panel", name: "Panel Test Guild" },
      settings
    ) as Record<string, unknown>;

    expect(payload.flags).toBe(MessageFlags.IsComponentsV2);
    expect("content" in payload).toBe(false);
    expect("embeds" in payload).toBe(false);

    const components = payload.components as Array<{ toJSON: () => unknown }>;
    expect(Array.isArray(components)).toBe(true);
    expect(components.length).toBeGreaterThan(0);

    const totalCount = components.reduce(
      (sum, comp) => sum + countSerializedComponents(comp.toJSON()),
      0
    );
    expect(totalCount).toBeLessThanOrEqual(40);
  });

  test("getGuildVoiceChannels returns sorted voice and stage channels only", () => {
    const guildId = "guild-vc-filter";
    const channels = [
      { id: "c-text", name: "general", type: ChannelType.GuildText },
      { id: "c-cat", name: "Voice Channels", type: ChannelType.GuildCategory },
      { id: "c-voice-z", name: "Zen Lounge", type: ChannelType.GuildVoice },
      { id: "c-stage", name: "Acoustic Stage", type: ChannelType.GuildStageVoice },
      { id: "c-voice-m", name: "Music Room", type: ChannelType.GuildVoice },
    ];
    const mockGuild = {
      id: guildId,
      channels: {
        cache: {
          filter: (fn: (ch: (typeof channels)[number]) => boolean) => {
            const matched = channels.filter(fn);
            return {
              sort: (cmp: (a: (typeof channels)[number], b: (typeof channels)[number]) => number) =>
                matched.slice().sort(cmp),
            };
          },
        },
      },
    };

    const internal = bot as unknown as {
      client: {
        guilds: {
          cache: {
            get: (id: string) => typeof mockGuild | undefined;
          };
        };
      };
    };
    const prevGet = internal.client.guilds.cache.get;
    try {
      internal.client.guilds.cache.get = (id: string) => (id === guildId ? mockGuild : undefined);
      expect(bot.getGuildVoiceChannels(guildId)).toEqual([
        { id: "c-stage", name: "Acoustic Stage" },
        { id: "c-voice-m", name: "Music Room" },
        { id: "c-voice-z", name: "Zen Lounge" },
      ]);
      expect(bot.getGuildVoiceChannels("unknown-guild")).toEqual([]);
    } finally {
      internal.client.guilds.cache.get = prevGet;
    }
  });
});
