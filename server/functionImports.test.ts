// @vitest-environment node
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const IMPORT = /(?:import|export)\s[^"']*?from\s+["'](\.{1,2}\/[^"']+)["']/g;

function walk(file: string, seen: Set<string>, offenders: string[]) {
  if (seen.has(file)) return;
  seen.add(file);
  const source = readFileSync(file, "utf8");
  for (const [, specifier] of source.matchAll(IMPORT)) {
    if (!specifier.endsWith(".js")) {
      offenders.push(`${file.slice(root.length + 1)} -> ${specifier}`);
      continue;
    }
    walk(resolve(dirname(file), specifier.replace(/\.js$/, ".ts")), seen, offenders);
  }
}

describe("serverless function imports", () => {
  it("uses explicit .js extensions everywhere api/chat.ts can reach", () => {
    const offenders: string[] = [];
    const seen = new Set<string>();
    walk(resolve(root, "api/chat.ts"), seen, offenders);
    expect(offenders).toEqual([]);
    expect(seen.size).toBeGreaterThan(5);
  });
});
