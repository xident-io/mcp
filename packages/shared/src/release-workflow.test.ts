import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * Guards the shape of .github/workflows/publish.yml, which publishes to npm
 * with trusted publishing (GitHub OIDC, no stored npm token).
 *
 * Why a test: when the trusted-publishing exchange fails, npm logs it only at
 * verbose level and publishes with any token it can find. A token that comes
 * back into this workflow would hide a broken setup behind a green run, and
 * the release would quietly lose its provenance record. Nothing else would
 * fail, so this test is the alarm.
 *
 * The rules:
 * - no npm token anywhere in the file (NPM_TOKEN, NODE_AUTH_TOKEN, _authToken);
 * - the publish job reads no secret at all;
 * - id-token: write sits in the publish job's own permissions and nowhere else,
 *   so install scripts, the build and the tests (build job) cannot mint a
 *   publish token;
 * - the publish job runs Node 24 or newer, the first line whose bundled npm
 *   (11.x) can do trusted publishing. Node 22 ships npm 10.
 *
 * Comment lines are removed before matching, so the workflow may explain the
 * old token in prose. Plain text matching, no YAML parser: the file is small,
 * hand-written, and indented with two spaces per level.
 * Plan: plans/npm-trusted-publishing.md in xident-io/projects.
 */
const WORKFLOW = "../../.github/workflows/publish.yml";
const PUBLISH_JOB = "publish";
const MIN_NODE_MAJOR = 24;

function codeLines(text: string): string[] {
  // Keep the line count, blank out comment-only lines.
  return text.split("\n").map((line) => (line.trimStart().startsWith("#") ? "" : line));
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

/** Returns [start, end) line indexes of a job under `jobs:`. */
function jobRange(lines: string[], job: string): [number, number] {
  const jobsAt = lines.findIndex((l) => /^jobs:\s*$/.test(l));
  expect(jobsAt, "workflow has a top-level jobs: key").toBeGreaterThanOrEqual(0);
  const header = new RegExp(`^  ${job}:\\s*$`);
  const start = lines.findIndex((l, i) => i > jobsAt && header.test(l));
  expect(start, `workflow has a job named ${job}`).toBeGreaterThan(jobsAt);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i] as string;
    if (l.trim() !== "" && indentOf(l) <= 2) {
      end = i;
      break;
    }
  }
  return [start, end];
}

describe("release workflow: trusted publishing only", () => {
  const lines = codeLines(readFileSync(WORKFLOW, "utf8"));
  const [start, end] = jobRange(lines, PUBLISH_JOB);
  const publish = lines.slice(start, end);
  const outside = [...lines.slice(0, start), ...lines.slice(end)];

  it("names no npm token anywhere", () => {
    for (const banned of ["NPM_TOKEN", "NODE_AUTH_TOKEN", "_authToken"]) {
      expect(lines.filter((l) => l.includes(banned)), banned).toEqual([]);
    }
  });

  it("the publish job reads no secret", () => {
    expect(publish.filter((l) => l.includes("secrets."))).toEqual([]);
  });

  it("id-token: write is in the publish job's permissions", () => {
    const permAt = publish.findIndex((l) => /^    permissions:\s*$/.test(l));
    expect(permAt, "publish job has its own permissions block").toBeGreaterThanOrEqual(0);
    const block: string[] = [];
    for (const l of publish.slice(permAt + 1)) {
      if (l.trim() === "") continue;
      if (indentOf(l) <= 4) break;
      block.push(l.trim());
    }
    expect(block).toContain("id-token: write");
  });

  it("no other job and no top-level block can mint an id token", () => {
    expect(outside.filter((l) => /id-token\s*:/.test(l))).toEqual([]);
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
});
