import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * Guards the shape of .github/workflows/publish.yml, which publishes to npm
 * with trusted publishing (GitHub OIDC, no stored npm token).
 *
 * Why a test: when the trusted-publishing exchange fails, npm logs it only at
 * verbose level and publishes with any token it can find. A token that comes
 * back into this workflow would hide a broken setup behind a green run. The
 * other rules keep the power to publish (id-token: write) in one small job
 * that runs no package code: no install, no cache, no build, only the
 * committed script .github/scripts/publish-tarballs.sh (tested in
 * packages/shared/src/publish-tarballs.test.ts) and actions pinned to commit SHAs.
 *
 * Comment lines are removed before matching, so the workflow may explain the
 * old token in prose. Plain text matching, no YAML parser: the file is small,
 * hand-written, and indented with two spaces per level.
 * Plan: plans/npm-trusted-publishing.md in xident-io/projects.
 */
const WORKFLOW = "../../.github/workflows/publish.yml";
const PACKAGES = '"@xident/mcp-shared @xident/mcp-dev @xident/mcp"';
const MIN_NODE_MAJOR = 24;
const PUBLISH_SCRIPT = "bash .github/scripts/publish-tarballs.sh";
const PINNABLE = ["actions/checkout", "actions/download-artifact", "actions/setup-node"];

function codeLines(text: string): string[] {
  // Keep the line count, blank out comment-only lines.
  return text.split("\n").map((line) => (line.trimStart().startsWith("#") ? "" : line));
}

/** For permission rules: drop a trailing comment and every quote, so
 * `id-token: write # x`, `id-token: "write"` and `"id-token": write` all
 * read as `id-token: write`. */
function norm(line: string): string {
  return line.replace(/\s+#.*$/, '').replace(/["']/g, '');
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

/** The trimmed, non-empty lines nested under lines[at] (deeper indent). */
function blockUnder(lines: string[], at: number): string[] {
  const base = indentOf(lines[at] as string);
  const out: string[] = [];
  for (const l of lines.slice(at + 1)) {
    if (l.trim() === "") continue;
    if (indentOf(l) <= base) break;
    out.push(l.trim());
  }
  return out;
}

function topLevelIndex(lines: string[], key: string): number {
  return lines.findIndex((l) => new RegExp(`^${key}:\\s*$`).test(l));
}

/** Job name -> [start, end) line indexes. */
function jobs(lines: string[]): Map<string, [number, number]> {
  const at = topLevelIndex(lines, "jobs");
  expect(at, "workflow has a top-level jobs: key").toBeGreaterThanOrEqual(0);
  const found = new Map<string, [number, number]>();
  let current: string | null = null;
  let start = 0;
  for (let i = at + 1; i <= lines.length; i++) {
    const l = lines[i];
    const ends = l === undefined || (l.trim() !== "" && indentOf(l) <= 2);
    if (ends && current !== null) {
      found.set(current, [start, i]);
      current = null;
    }
    if (l === undefined) break;
    const m = /^  ([A-Za-z0-9_-]+):\s*$/.exec(l);
    if (m) {
      current = m[1] as string;
      start = i;
    } else if (l.trim() !== "" && indentOf(l) === 0) {
      break;
    }
  }
  return found;
}

const lines = codeLines(readFileSync(WORKFLOW, "utf8"));
const jobMap = jobs(lines);
const [pubStart, pubEnd] = jobMap.get("publish") ?? [0, 0];
const publish = lines.slice(pubStart, pubEnd);
const [buildStart, buildEnd] = jobMap.get("build") ?? [0, 0];
const build = lines.slice(buildStart, buildEnd);
const normalized = lines.map(norm);
const publishNorm = publish.map(norm);

describe("release workflow: trusted publishing only", () => {
  it("has exactly the jobs build and publish", () => {
    expect([...jobMap.keys()].sort()).toEqual(["build", "publish"]);
  });

  it("runs only on v* tags", () => {
    const at = topLevelIndex(lines, "on");
    expect(at).toBeGreaterThanOrEqual(0);
    expect(blockUnder(lines, at)).toEqual(["push:", "tags:", '- "v*"']);
  });

  it("names no npm token and reads no secret anywhere", () => {
    for (const banned of ["NPM_TOKEN", "NODE_AUTH_TOKEN", "_authToken", "secrets.", "secrets["]) {
      expect(lines.filter((l) => l.includes(banned)), banned).toEqual([]);
    }
  });

  it("has no top-level env", () => {
    expect(topLevelIndex(lines, "env")).toBe(-1);
  });

  it("top-level permissions are exactly contents: read", () => {
    const at = topLevelIndex(lines, "permissions");
    expect(at, "top-level permissions block").toBeGreaterThanOrEqual(0);
    expect(blockUnder(lines, at)).toEqual(["contents: read"]);
  });

  it("grants no write-all and no one-line permissions anywhere", () => {
    expect(normalized.filter((l) => /write-all|read-all/.test(l))).toEqual([]);
    expect(normalized.filter((l) => /permissions:\s*\S/.test(l))).toEqual([]);
  });

  it("the build job has no permissions key", () => {
    expect(build.map(norm).filter((l) => /^\s*permissions\s*:/.test(l))).toEqual([]);
  });

  it("the only write permission is id-token: write in the publish job's permissions", () => {
    const writes = normalized
      .map((l, i) => [l, i] as const)
      .filter(([l]) => /^\s*[A-Za-z_-]+\s*:\s*write\s*$/.test(l));
    expect(writes.map(([l]) => l.trim())).toEqual(["id-token: write"]);
    const permAt = publish.findIndex((l) => /^    permissions:\s*$/.test(l));
    expect(permAt, "publish job has its own permissions block").toBeGreaterThanOrEqual(0);
    expect(blockUnder(publishNorm, permAt).sort()).toEqual(["contents: read", "id-token: write"]);
    const writeAt = (writes[0] as readonly [string, number])[1];
    expect(writeAt).toBeGreaterThan(pubStart + permAt);
    expect(writeAt).toBeLessThan(pubEnd);
  });

  it("the publish job has no job-level env and no step flow control or shell overrides", () => {
    expect(publishNorm.filter((l) => /^    env\s*:/.test(l))).toEqual([]);
    const banned = /^\s*-?\s*(continue-on-error|if|shell|working-directory)\s*:/;
    expect(publishNorm.filter((l) => banned.test(l))).toEqual([]);
    expect(publish.filter((l) => /\bsecrets\b|\bvars\./.test(l))).toEqual([]);
  });

  it("the Publish step env is exactly PACKAGES, RELEASE_VERSION, TARBALL_DIR", () => {
    const envs = publishNorm.map((l, i) => [l, i] as const).filter(([l]) => /^\s*env\s*:/.test(l));
    expect(envs.length, "one env block in the publish job").toBe(1);
    const [envLine, envAt] = envs[0] as readonly [string, number];
    expect(indentOf(envLine), "env belongs to a step").toBe(8);
    const keys = blockUnder(publishNorm, envAt).map((l) => l.split(":")[0]?.trim());
    expect(keys.sort()).toEqual(["PACKAGES", "RELEASE_VERSION", "TARBALL_DIR"]);
  });

  it("the publish job waits for the build job", () => {
    expect(publish.map((l) => l.trim())).toContain("needs: build");
  });

  it("the publish job installs nothing, restores no cache and sets no registry-url", () => {
    const banned = /\bnpm (ci|install|i)\b|\bpnpm\b|\byarn\b|\bnpx\b|cache:|registry-url/;
    expect(publish.filter((l) => banned.test(l))).toEqual([]);
  });

  it("the publish job uses only pinned, known actions", () => {
    const uses = publish.filter((l) => /^\s*-?\s*uses:/.test(l)).map((l) => l.trim().replace(/^- /, ""));
    expect(uses.length).toBeGreaterThan(0);
    for (const u of uses) {
      const m = /^uses:\s*([^@\s]+)@([0-9a-f]{40})(\s|$)/.exec(u);
      expect(m, `${u} is pinned to a full commit SHA`).not.toBeNull();
      expect(PINNABLE, u).toContain((m as RegExpExecArray)[1]);
    }
  });

  it("the publish job checks out only the scripts folder, without credentials", () => {
    const trimmed = publish.map((l) => l.trim());
    expect(trimmed.filter((l) => l.includes("actions/checkout@")).length).toBe(1);
    expect(trimmed).toContain("sparse-checkout: .github/scripts/");
    expect(trimmed).toContain("sparse-checkout-cone-mode: false");
    expect(trimmed).toContain("persist-credentials: false");
  });

  it("the publish job runs only the publish script, for the right packages", () => {
    const runs = publish.filter((l) => /^\s*-?\s*run:/.test(l)).map((l) => l.trim().replace(/^- /, ""));
    expect(runs).toEqual([`run: ${PUBLISH_SCRIPT}`]);
    expect(publish.map((l) => l.trim())).toContain(`PACKAGES: ${PACKAGES}`);
    expect(publish.map((l) => l.trim())).toContain("RELEASE_VERSION: ${{ github.ref_name }}");
  });

  it(`the publish job runs Node ${MIN_NODE_MAJOR} or newer`, () => {
    const majors = publish
      .map((l) => /node-version:\s*["']?(\d+)/.exec(l))
      .filter((m): m is RegExpExecArray => m !== null)
      .map((m) => Number(m[1]));
    expect(majors.length, "publish job sets node-version").toBeGreaterThan(0);
    for (const major of majors) {
      expect(major).toBeGreaterThanOrEqual(MIN_NODE_MAJOR);
    }
  });

  it("the build job packs the release and uploads with overwrite", () => {
    const trimmed = build.map((l) => l.trim());
    expect(trimmed).toContain("overwrite: true");
    expect(trimmed).toContain("for p in shared mcp-dev mcp; do");
    expect(trimmed.filter((l) => l.includes("pnpm pack --pack-destination")).length).toBe(1);
    expect(build.filter((l) => /(^|[^p])npm pack/.test(l))).toEqual([]);
  });
});
