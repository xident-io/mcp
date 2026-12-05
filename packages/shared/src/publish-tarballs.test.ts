import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { spawnSync, execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/**
 * Runs .github/scripts/publish-tarballs.sh, the only code that runs in the
 * release workflow's publish job (the job that holds id-token: write), with a
 * fake `npm` first on PATH. The fake keeps a small registry in a JSON file:
 * `npm view` reads it, `npm publish` adds to it and logs the call.
 *
 * Plan: plans/npm-trusted-publishing.md in xident-io/projects.
 */
const SCRIPT = resolve("../../.github/scripts/publish-tarballs.sh");

const FAKE_NPM = `#!/usr/bin/env node
const fs = require('fs');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const file = process.env.FAKE_NPM_STATE;
const state = JSON.parse(fs.readFileSync(file, 'utf8'));
const save = () => fs.writeFileSync(file, JSON.stringify(state));
const args = process.argv.slice(2);
if (args[0] === '--version') { console.log(state.version); process.exit(0); }
if (args[0] === 'view') {
  if (state.viewError) { console.error('npm error code ETIMEDOUT'); process.exit(1); }
  const entry = state.registry[args[1]];
  if (!entry) { console.error('npm error code E404'); process.exit(1); }
  if (args[2] === 'dist.integrity') console.log(entry.integrity);
  else if (args[2] === 'dist.attestations.provenance.predicateType') {
    if (entry.provenance) console.log('https://slsa.dev/provenance/v1');
  } else { console.error('fake npm: unexpected view field ' + args[2]); process.exit(2); }
  process.exit(0);
}
if (args[0] === 'publish') {
  if (state.publishFails) { console.error('npm error code E403'); process.exit(1); }
  const tgz = args[1];
  const pkg = JSON.parse(execFileSync('tar', ['-xzOf', tgz, 'package/package.json'], { encoding: 'utf8' }));
  const spec = pkg.name + '@' + pkg.version;
  const integrity = 'sha512-' + crypto.createHash('sha512').update(fs.readFileSync(tgz)).digest('base64');
  state.registry[spec] = {
    integrity: state.corruptOnPublish ? 'sha512-b3RoZXI=' : integrity,
    provenance: !state.noProvenanceOnPublish && !(state.noProvenanceFor || []).includes(spec),
  };
  state.published.push({ spec, path: tgz, args: args.slice(2) });
  save();
  process.exit(0);
}
console.error('fake npm: unexpected command ' + args.join(' '));
process.exit(2);
`;

interface Registry {
  [spec: string]: { integrity: string; provenance: boolean };
}
interface State {
  version: string;
  registry: Registry;
  published: { spec: string; path: string; args: string[] }[];
  noProvenanceOnPublish: boolean;
  noProvenanceFor?: string[];
  viewError?: boolean;
  publishFails?: boolean;
  corruptOnPublish?: boolean;
}

let work: string;
let bin: string;
let tarballs: string;
let stateFile: string;

function integrityOf(path: string): string {
  return "sha512-" + createHash("sha512").update(readFileSync(path)).digest("base64");
}

/** Packs a tiny package the way npm and pnpm do: a gzip tar with package/package.json. */
function makeTarball(name: string, version: string, fileName?: string, extra = ""): string {
  const src = mkdtempSync(join(work, "src-"));
  mkdirSync(join(src, "package"));
  writeFileSync(join(src, "package", "package.json"), JSON.stringify({ name, version, extra }));
  const out = join(tarballs, fileName ?? `${name.replace(/^@/, "").replace("/", "-")}-${version}.tgz`);
  execFileSync("tar", ["-czf", out, "-C", src, "package"]);
  return out;
}

function writeState(patch: Partial<State>): void {
  const state: State = { version: "11.21.3", registry: {}, published: [], noProvenanceOnPublish: false, ...patch };
  writeFileSync(stateFile, JSON.stringify(state));
}

function readState(): State {
  return JSON.parse(readFileSync(stateFile, "utf8")) as State;
}

function run(packages: string, version: string, opts: { cwd?: string; tarballDir?: string } = {}) {
  const r = spawnSync("bash", [SCRIPT], {
    encoding: "utf8",
    ...(opts.cwd ? { cwd: opts.cwd } : {}),
    env: {
      ...process.env,
      PATH: `${bin}:${process.env["PATH"] ?? ""}`,
      PACKAGES: packages,
      RELEASE_VERSION: version,
      TARBALL_DIR: opts.tarballDir ?? tarballs,
      PROVENANCE_WAIT_SECONDS: "0",
      PROVENANCE_POLL_SECONDS: "1",
      FAKE_NPM_STATE: stateFile,
    },
  });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), "publish-tarballs-"));
  bin = join(work, "bin");
  tarballs = join(work, "tarballs");
  stateFile = join(work, "state.json");
  mkdirSync(bin);
  mkdirSync(tarballs);
  writeFileSync(join(bin, "npm"), FAKE_NPM);
  chmodSync(join(bin, "npm"), 0o755);
  writeState({});
});

afterEach(() => {
  rmSync(work, { recursive: true, force: true });
});

describe("publish-tarballs.sh", () => {
  it("publishes a new version with provenance and a verbose log, from the tag with or without v", () => {
    makeTarball("@xident/node", "3.4.1");
    const r = run("@xident/node", "v3.4.1");
    expect(r.code, r.out).toBe(0);
    expect(readState().published.map(({ spec, args }) => ({ spec, args }))).toEqual([
      { spec: "@xident/node@3.4.1", args: ["--access", "public", "--provenance", "--loglevel", "verbose"] },
    ]);
    expect(r.out).toContain("@xident/node@3.4.1 provenance: https://slsa.dev/provenance/v1, integrity matches");
  });

  it("skips a version already on npm with the same content", () => {
    const tgz = makeTarball("@xident/node", "3.4.1");
    writeState({ registry: { "@xident/node@3.4.1": { integrity: integrityOf(tgz), provenance: true } } });
    const r = run("@xident/node", "3.4.1");
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("already on npm with the same content: will skip");
    expect(readState().published).toEqual([]);
  });

  it("fails when the version is already on npm with different content", () => {
    makeTarball("@xident/node", "3.4.1");
    writeState({ registry: { "@xident/node@3.4.1": { integrity: "sha512-c29tZXRoaW5nIGVsc2U=", provenance: true } } });
    const r = run("@xident/node", "3.4.1");
    expect(r.code).not.toBe(0);
    expect(r.out).toContain("already on npm with different content");
    expect(readState().published).toEqual([]);
  });

  it("fails when the tarball holds another version than the tag", () => {
    makeTarball("@xident/node", "3.4.0", "xident-node-3.4.1.tgz");
    const r = run("@xident/node", "3.4.1");
    expect(r.code).not.toBe(0);
    expect(r.out).toContain("holds @xident/node@3.4.0, expected @xident/node@3.4.1");
    expect(readState().published).toEqual([]);
  });

  it("fails when the tarball holds another package than its file name says", () => {
    makeTarball("@xident/other", "3.4.1", "xident-node-3.4.1.tgz");
    const r = run("@xident/node", "3.4.1");
    expect(r.code).not.toBe(0);
    expect(readState().published).toEqual([]);
  });

  it("fails when two tarballs match one package", () => {
    makeTarball("@xident/node", "3.4.1");
    makeTarball("@xident/node", "3.4.1", "xident-node-3.4.1-copy.tgz");
    const r = run("@xident/node", "3.4.1");
    expect(r.code).not.toBe(0);
    expect(r.out).toContain("expected exactly one tarball for @xident/node");
    expect(readState().published).toEqual([]);
  });

  it("fails when no tarball matches a package", () => {
    const r = run("@xident/node", "3.4.1");
    expect(r.code).not.toBe(0);
    expect(r.out).toContain("found 0");
  });

  it.each([
    ["10.9.9", false],
    ["11.5.0", false],
    ["11.4.9", false],
    ["11.5.1", true],
    ["11.21.3", true],
    ["12.0.0", true],
  ])("npm %s is accepted: %s", (version, ok) => {
    makeTarball("@xident/node", "3.4.1");
    writeState({ version });
    const r = run("@xident/node", "3.4.1");
    if (ok) {
      expect(r.code, r.out).toBe(0);
    } else {
      expect(r.code).not.toBe(0);
      expect(r.out).toContain("too old for trusted publishing");
      expect(readState().published).toEqual([]);
    }
  });

  it("fails when the published version shows no provenance record after the wait", () => {
    makeTarball("@xident/node", "3.4.1");
    writeState({ noProvenanceOnPublish: true });
    const r = run("@xident/node", "3.4.1");
    expect(r.code).not.toBe(0);
    expect(r.out).toContain("has no provenance record on npm after 0 seconds");
  });

  it("publishes several packages in the given order, and a rerun finishes a partial release", () => {
    const shared = makeTarball("@xident/mcp-shared", "0.2.0");
    makeTarball("@xident/mcp-dev", "0.2.0");
    makeTarball("@xident/mcp", "0.2.0");
    // The first run got mcp-shared out, then stopped.
    writeState({ registry: { "@xident/mcp-shared@0.2.0": { integrity: integrityOf(shared), provenance: true } } });
    const r = run("@xident/mcp-shared @xident/mcp-dev @xident/mcp", "v0.2.0");
    expect(r.code, r.out).toBe(0);
    expect(readState().published.map((p) => p.spec)).toEqual(["@xident/mcp-dev@0.2.0", "@xident/mcp@0.2.0"]);
  });

  it("keeps the given order, not the file order", () => {
    makeTarball("@xident/mcp-shared", "0.2.0");
    makeTarball("@xident/mcp-dev", "0.2.0");
    makeTarball("@xident/mcp", "0.2.0");
    const r = run("@xident/mcp-shared @xident/mcp-dev @xident/mcp", "0.2.0");
    expect(r.code, r.out).toBe(0);
    expect(readState().published.map((p) => p.spec)).toEqual([
      "@xident/mcp-shared@0.2.0",
      "@xident/mcp-dev@0.2.0",
      "@xident/mcp@0.2.0",
    ]);
  });

  it("works with a relative TARBALL_DIR, as in the workflow", () => {
    makeTarball("@xident/node", "3.4.1");
    const r = run("@xident/node", "v3.4.1", { cwd: work, tarballDir: "tarballs" });
    expect(r.code, r.out).toBe(0);
    expect(readState().published.map((p) => p.path)).toEqual(["./tarballs/xident-node-3.4.1.tgz"]);
  });

  it("stops at the first failed npm publish", () => {
    makeTarball("@xident/mcp-shared", "0.2.0");
    makeTarball("@xident/mcp-dev", "0.2.0");
    makeTarball("@xident/mcp", "0.2.0");
    writeState({ publishFails: true });
    const r = run("@xident/mcp-shared @xident/mcp-dev @xident/mcp", "0.2.0");
    expect(r.code).not.toBe(0);
    expect(r.out).toContain("publishing @xident/mcp-shared@0.2.0");
    expect(r.out).toContain("npm error code E403");
    expect(r.out).not.toContain("publishing @xident/mcp-dev");
    expect(r.out).not.toContain("provenance record");
  });

  it("fails, before publishing anything, when npm view errors with something other than E404", () => {
    makeTarball("@xident/node", "3.4.1");
    writeState({ viewError: true });
    const r = run("@xident/node", "3.4.1");
    expect(r.code).not.toBe(0);
    expect(r.out).toContain("failed with an error other than E404");
    expect(readState().published).toEqual([]);
  });

  it("fails when the content on npm after publishing differs from the tarball", () => {
    makeTarball("@xident/node", "3.4.1");
    writeState({ corruptOnPublish: true });
    const r = run("@xident/node", "3.4.1");
    expect(r.code).not.toBe(0);
    expect(r.out).toContain("on npm has integrity 'sha512-b3RoZXI='");
  });

  it.each(["@xident/mcp-dev@0.2.0", "@xident/mcp@0.2.0"])(
    "fails when %s (not the first package) shows no provenance record",
    (spec) => {
      makeTarball("@xident/mcp-shared", "0.2.0");
      makeTarball("@xident/mcp-dev", "0.2.0");
      makeTarball("@xident/mcp", "0.2.0");
      writeState({ noProvenanceFor: [spec] });
      const r = run("@xident/mcp-shared @xident/mcp-dev @xident/mcp", "0.2.0");
      expect(r.code).not.toBe(0);
      expect(r.out).toContain(`${spec} has no provenance record`);
    },
  );

  it("publishes nothing when the third package has the wrong version", () => {
    makeTarball("@xident/mcp-shared", "0.2.0");
    makeTarball("@xident/mcp-dev", "0.2.0");
    makeTarball("@xident/mcp", "0.1.9", "xident-mcp-0.2.0.tgz");
    const r = run("@xident/mcp-shared @xident/mcp-dev @xident/mcp", "0.2.0");
    expect(r.code).not.toBe(0);
    expect(readState().published).toEqual([]);
  });

  it("publishes nothing when the second package is on npm with different content", () => {
    makeTarball("@xident/mcp-shared", "0.2.0");
    makeTarball("@xident/mcp-dev", "0.2.0");
    makeTarball("@xident/mcp", "0.2.0");
    writeState({ registry: { "@xident/mcp-dev@0.2.0": { integrity: "sha512-b3RoZXI=", provenance: true } } });
    const r = run("@xident/mcp-shared @xident/mcp-dev @xident/mcp", "0.2.0");
    expect(r.code).not.toBe(0);
    expect(r.out).toContain("@xident/mcp-dev@0.2.0 is already on npm with different content");
    expect(readState().published).toEqual([]);
  });
});
