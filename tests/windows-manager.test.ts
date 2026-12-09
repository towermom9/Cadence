import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildAutostartCommand,
  createManagerServer,
  normalizeManagerConfig,
  parseEnvFile,
  parseJavaMajorVersion,
  PortableManager,
  serializeEnvFile,
} from "../windows/manager";

describe("Windows Portable Manager helpers", () => {
  test("buildAutostartCommand quotes paths and appends --minimized when requested", () => {
    expect(buildAutostartCommand("C:\\Program Files\\Cadence\\Cadence.exe", true)).toBe(
      '"C:\\Program Files\\Cadence\\Cadence.exe" --minimized'
    );
    expect(buildAutostartCommand('"D:\\Cadence\\Cadence.exe"', false)).toBe(
      '"D:\\Cadence\\Cadence.exe"'
    );
  });

  test("parseJavaMajorVersion parses legacy 1.8 and modern 17/21 outputs", () => {
    expect(parseJavaMajorVersion('openjdk version "21.0.5" 2024-10-15')).toBe(21);
    expect(parseJavaMajorVersion('java version "17.0.12" 2024-07-16 LTS')).toBe(17);
    expect(parseJavaMajorVersion('java version "1.8.0_402"')).toBe(8);
    expect(parseJavaMajorVersion("not java output")).toBeNull();
  });

  test("normalizeManagerConfig clamps ports/heap and applies defaults", () => {
    const normalized = normalizeManagerConfig({
      managerPort: 80,
      cadencePort: 99999,
      lavalinkPort: "2333",
      javaHeapMb: 32,
      autoStartServices: "false",
      extraJavaArgs: "  -XX:+UseG1GC  ",
    });
    expect(normalized.managerPort).toBe(1024);
    expect(normalized.cadencePort).toBe(65535);
    expect(normalized.lavalinkPort).toBe(2333);
    expect(normalized.javaHeapMb).toBe(128);
    expect(normalized.autoStartServices).toBe(false);
    expect(normalized.autoRestartOnCrash).toBe(true);
    expect(normalized.openBrowserOnLaunch).toBe(true);
    expect(normalized.audioPrecacheEnabled).toBe(true);
    expect(normalized.dashboardUrl).toBe("");
    expect(normalized.extraJavaArgs).toBe("-XX:+UseG1GC");

    const defaults = normalizeManagerConfig({});
    expect(defaults.cadencePort).toBe(8000);
  });

  test("PortableManager respects CADENCE_PORTABLE_ROOT when rootDir is omitted", () => {
    const prevRoot = process.env.CADENCE_PORTABLE_ROOT;
    const customRoot = mkdtempSync(join(tmpdir(), "cadence-portable-root-"));
    try {
      process.env.CADENCE_PORTABLE_ROOT = customRoot;
      const mgr = new PortableManager({ autoExitOnQuit: false });
      expect(mgr.rootDir).toBe(customRoot);
      expect(mgr.dataDir).toBe(join(customRoot, "data"));
    } finally {
      if (prevRoot === undefined) {
        delete process.env.CADENCE_PORTABLE_ROOT;
      } else {
        process.env.CADENCE_PORTABLE_ROOT = prevRoot;
      }
      rmSync(customRoot, { recursive: true, force: true });
    }
  });

  test("parseEnvFile and serializeEnvFile preserve comments and update keys", () => {
    const initial = [
      "# Discord config",
      "DISCORD_TOKEN=old-token",
      "PORT=3000",
      "# Leave comments untouched",
      'CUSTOM_GREETING="hello world"',
      "",
    ].join("\n");

    const parsed = parseEnvFile(initial);
    expect(parsed.DISCORD_TOKEN).toBe("old-token");
    expect(parsed.PORT).toBe("3000");
    expect(parsed.CUSTOM_GREETING).toBe("hello world");

    const updated = serializeEnvFile(initial, {
      DISCORD_TOKEN: "new-secret-token",
      OWNER_USER_ID: "1234567890",
      SPECIAL_VAL: "value with spaces",
    });

    expect(updated).toContain("# Discord config");
    expect(updated).toContain("# Leave comments untouched");
    expect(updated).toContain("DISCORD_TOKEN=new-secret-token");
    expect(updated).toContain('CUSTOM_GREETING="hello world"');
    expect(updated).toContain("OWNER_USER_ID=1234567890");
    expect(updated).toContain('SPECIAL_VAL="value with spaces"');
  });
});

describe("PortableManager persistence and HTTP endpoints", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "cadence-win-mgr-"));
  const dataDir = join(tempRoot, "data");
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(join(tempRoot, ".env"), "# Initial\nDISCORD_TOKEN=token-one\nPORT=3000\n", "utf8");

  const manager = new PortableManager({
    rootDir: tempRoot,
    dataDir,
    version: "0.3.1-test",
    autoExitOnQuit: false,
  });
  const server = createManagerServer(manager, { port: 0, hostname: "127.0.0.1" });
  const baseUrl = `http://127.0.0.1:${server.port}`;

  afterAll(async () => {
    server.stop(true);
    await manager.shutdown(false);
    rmSync(tempRoot, { recursive: true, force: true });
  });

  test("GET / serves self-contained manager HTML without CDN links", async () => {
    const res = await fetch(`${baseUrl}/`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Cadence");
    expect(html).not.toContain("\u2014");
    expect(html).not.toContain("cdn.");
  });

  test("GET /api/manager/status returns structured runtime status", async () => {
    const res = await fetch(`${baseUrl}/api/manager/status`);
    expect(res.status).toBe(200);
    const json = (await res.json()) as Record<string, unknown>;
    expect(json.rootDir).toBe(tempRoot);
    expect(json.port).toBe(server.port);
    expect(json.cadence).toBeDefined();
    expect(json.lavalink).toBeDefined();
    expect(json.java).toBeDefined();
  });

  test("GET/POST /api/manager/config persists manager-config.json and .env", async () => {
    const postRes = await fetch(`${baseUrl}/api/manager/config`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        config: {
          cadencePort: 8123,
          lavalinkPort: 2444,
          javaHeapMb: 768,
          openBrowserOnLaunch: false,
          audioPrecacheEnabled: false,
          dashboardUrl: "https://cadence.example.com",
        },
        env: { SPOTIFY_CLIENT_ID: "sp-id", LAVALINK_PASSWORD: "secret-pass" },
      }),
    });
    expect(postRes.status).toBe(200);
    const postJson = (await postRes.json()) as {
      ok: boolean;
      config: {
        cadencePort: number;
        lavalinkPort: number;
        javaHeapMb: number;
        openBrowserOnLaunch: boolean;
        audioPrecacheEnabled: boolean;
        dashboardUrl: string;
      };
      env: Record<string, string>;
    };
    expect(postJson.ok).toBe(true);
    expect(postJson.config.cadencePort).toBe(8123);
    expect(postJson.config.lavalinkPort).toBe(2444);
    expect(postJson.config.javaHeapMb).toBe(768);
    expect(postJson.config.openBrowserOnLaunch).toBe(false);
    expect(postJson.config.audioPrecacheEnabled).toBe(false);
    expect(postJson.config.dashboardUrl).toBe("https://cadence.example.com");
    expect(postJson.env.PORT).toBe("8123");
    expect(postJson.env.LAVALINK_PORT).toBe("2444");
    expect(postJson.env.DASHBOARD_URL).toBe("https://cadence.example.com");
    expect(postJson.env.AUDIO_PRECACHE_ENABLED).toBe("false");
    expect(postJson.env.INTERNAL_CALLBACK_URL).toBe("http://127.0.0.1:8123");
    expect(postJson.env.LAVALINK_SERVER_PASSWORD).toBe("secret-pass");
    expect(postJson.env.DISCORD_TOKEN).toBe("token-one");

    const diskCfg = JSON.parse(readFileSync(join(dataDir, "manager-config.json"), "utf8"));
    expect(diskCfg.javaHeapMb).toBe(768);
    expect(diskCfg.audioPrecacheEnabled).toBe(false);
    expect(diskCfg.openBrowserOnLaunch).toBe(false);
    expect(diskCfg.dashboardUrl).toBe("https://cadence.example.com");
    expect(existsSync(join(tempRoot, ".env"))).toBe(true);

    const getRes = await fetch(`${baseUrl}/api/manager/config`);
    expect(getRes.status).toBe(200);
    const getJson = (await getRes.json()) as { env: Record<string, string> };
    expect(getJson.env.SPOTIFY_CLIENT_ID).toBe("sp-id");
    expect(getJson.env.PORT).toBe("8123");
  });

  test("GET /api/manager/logs returns redacted log entries", async () => {
    manager.log("manager", "info", "Connected user@example.com with token test");
    const res = await fetch(`${baseUrl}/api/manager/logs`);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { logs: Array<{ message: string }> };
    expect(Array.isArray(json.logs)).toBe(true);
    expect(json.logs.some((l) => l.message.includes("[REDACTED_EMAIL]"))).toBe(true);
  });
});
