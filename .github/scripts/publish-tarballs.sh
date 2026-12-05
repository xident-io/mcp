#!/usr/bin/env bash
# Publishes packed npm tarballs with npm trusted publishing (GitHub OIDC).
# Run by the publish job of the release workflow, which has id-token: write
# and no npm token. Tested by the vitest suite with a fake npm on PATH.
# Plan: plans/npm-trusted-publishing.md in xident-io/projects.
#
# Environment:
#   PACKAGES          package names in publish order, space separated (required)
#   RELEASE_VERSION   the version to publish, without a leading v (required)
#   TARBALL_DIR       folder holding the .tgz files (default: tarballs)
#   PROVENANCE_WAIT_SECONDS  how long to wait for the provenance record (default: 60)
#   PROVENANCE_POLL_SECONDS  pause between two looks (default: 5)
#
# For each package, in order:
#   1. exactly one <scope>-<name>-<digit>*.tgz must exist, holding name@version;
#   2. if that version is already on npm, its dist.integrity must equal the
#      local tarball's sha512 integrity: equal is skipped (a rerun after a
#      partial failure), different fails (a re-pushed tag on another commit);
#   3. otherwise npm publish, with provenance and a verbose log, so a failed
#      token exchange is explained in the job log.
# Then every package must show a provenance record on npm within the wait.
set -euo pipefail

fail() {
  echo "::error::$*" >&2
  exit 1
}

: "${PACKAGES:?PACKAGES is required}"
: "${RELEASE_VERSION:?RELEASE_VERSION is required}"
dir="${TARBALL_DIR:-tarballs}"
wait_s="${PROVENANCE_WAIT_SECONDS:-60}"
poll_s="${PROVENANCE_POLL_SECONDS:-5}"
want="${RELEASE_VERSION#v}"

# Trusted publishing needs npm 11.5.1 or newer. Node 24 ships npm 11.
npm_v="$(npm --version)"
echo "npm $npm_v"
node -e '
  const [a, b, c] = process.argv[1].split(".").map((n) => parseInt(n, 10));
  const ok = a > 11 || (a === 11 && (b > 5 || (b === 5 && c >= 1)));
  process.exit(ok ? 0 : 1);
' "$npm_v" || fail "npm $npm_v is too old for trusted publishing; 11.5.1 or newer is required"

integrity_of() {
  node -e '
    const data = require("fs").readFileSync(process.argv[1]);
    process.stdout.write("sha512-" + require("crypto").createHash("sha512").update(data).digest("base64"));
  ' "$1"
}

for name in $PACKAGES; do
  base="${name#@}"
  base="${base//\//-}"
  shopt -s nullglob
  files=("$dir/$base"-[0-9]*.tgz)
  shopt -u nullglob
  [ "${#files[@]}" -eq 1 ] || fail "expected exactly one tarball for $name in $dir, found ${#files[@]}"
  tgz="${files[0]}"

  got="$(tar -xzOf "$tgz" package/package.json | node -p 'const p = JSON.parse(require("fs").readFileSync(0, "utf8")); p.name + "@" + p.version')"
  [ "$got" = "$name@$want" ] || fail "$tgz holds $got, expected $name@$want"

  local_integrity="$(integrity_of "$tgz")"
  remote_integrity="$(npm view "$name@$want" dist.integrity 2>/dev/null || true)"
  if [ -n "$remote_integrity" ]; then
    if [ "$remote_integrity" = "$local_integrity" ]; then
      echo "$name@$want is already on npm with the same content: skipped"
      continue
    fi
    fail "$name@$want is already on npm with different content (npm $remote_integrity, local $local_integrity)"
  fi

  # npm reads a bare "dir/x.tgz" as a file only with a path prefix.
  case "$tgz" in
    /*) path="$tgz" ;;
    *) path="./$tgz" ;;
  esac
  echo "publishing $name@$want from $path"
  npm publish "$path" --access public --provenance --loglevel verbose
done

# Second alarm: every version must show a provenance record. The registry can
# take a few seconds to show a new version.
for name in $PACKAGES; do
  found=""
  waited=0
  while :; do
    found="$(npm view "$name@$want" dist.attestations.provenance.predicateType 2>/dev/null || true)"
    if [ -n "$found" ] || [ "$waited" -ge "$wait_s" ]; then break; fi
    sleep "$poll_s"
    waited=$((waited + poll_s))
  done
  [ -n "$found" ] || fail "$name@$want has no provenance record on npm after ${wait_s} seconds"
  echo "$name@$want provenance: $found"
done
