import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import pkg from "../package.json";
import {
  parseChangelogMarkdown,
  renderChangelogDocsHtml,
  renderInlineMarkdown,
} from "../scripts/sync-changelog-docs";

describe("CHANGELOG.md & docs/docs/reference/changelog sync", () => {
  const rootDir = resolve(import.meta.dir, "..");
  const markdown = readFileSync(resolve(rootDir, "CHANGELOG.md"), "utf8");
  const docsHtml = readFileSync(
    resolve(rootDir, "docs/docs/reference/changelog/index.html"),
    "utf8"
  );

  test("documents the current package.json version as the latest release", () => {
    const releases = parseChangelogMarkdown(markdown);
    expect(releases.length).toBeGreaterThan(20);
    expect(releases[0].versionLabel).toBe(`v${pkg.version}`);
    expect(releases[0].items.length).toBeGreaterThan(0);
    expect(releases[releases.length - 1].versionLabel).toBe("v0.0.0");
  });

  test("keeps docs/docs/reference/changelog/index.html strictly in sync with CHANGELOG.md", () => {
    const expectedHtml = renderChangelogDocsHtml(markdown).replace(/\r\n/g, "\n");
    const actualHtml = docsHtml.replace(/\r\n/g, "\n");
    expect(actualHtml).toBe(expectedHtml);
  });

  test("renders bold spans wrapping inline code without breaking code escaping", () => {
    expect(renderInlineMarkdown("Added **Discord `/community` Slash Commands**")).toBe(
      "Added <strong>Discord <code>/community</code> Slash Commands</strong>"
    );
    expect(renderInlineMarkdown("Preserves `**literal** <tag>` inside code")).toBe(
      "Preserves <code>**literal** &lt;tag&gt;</code> inside code"
    );
  });
});
