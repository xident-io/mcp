#!/usr/bin/env bash
# Publishes packed npm tarballs with npm trusted publishing (GitHub OIDC).
# Run by the publish job of the release workflow, which has id-token: write
# and no npm token. Tested by the vitest suite with a fake npm on PATH.
# Plan: plans/npm-trusted-publishing.md in xident-io/projects.
#
# Environment:
#   PACKAGES          package names in publish order, space separated (required)
#   RELEASE_VERSION   the version to publish; a leading v is dropped (required)
#   TARBALL_DIR       folder holding the .tgz files (default: tarballs)
#   PROVENANCE_WAIT_SECONDS  how long to wait for npm to show each version (default: 60)
#   PROVENANCE_POLL_SECONDS  pause between two looks (default: 5)
#
# 1. npm must be 11.5.1 or newer.
# 2. Check every package BEFORE publishing any, so a problem with the second
#    or third package stops the release before the first goes up:
#    exactly one <scope>-<name>-<digit>*.tgz, holding name@version; if that
#    version is already on npm, its dist.integrity must equal the local
#    tarball's sha512 integrity (equal: skip it, a rerun after a partial
#    failure; different: fail, a tag re-pushed on another commit).
# 3. Publish the rest, in order, with provenance and a verbose log, so a
#    failed token exchange is explained in the job log.
# 4. Every package must then show, within the wait, a provenance record and
#    the same dist.integrity as the local tarball.
# An npm view error other than E404 is an error, never "not on npm".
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
errfile="$(mktemp)"
trap 'rm -f "$errfile"' EXIT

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

# Prints one field of name@version from npm, or nothing when npm answers
# E404 (not published, or not visible yet). Any other npm error fails.
npm_field() {
  local out
  if out="$(npm view "$1" "$2" 2>"$errfile")"; then
    printf '%s' "$out"
    return 0
  fi
  if grep -q 'code E404' "$errfile"; then
    return 0
  fi
  cat "$errfile" >&2
  echo "::error::npm view $1 $2 failed with an error other than E404" >&2
  return 1
}

names=()
tarballs=()
integrities=()
to_publish=()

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
  remote_integrity="$(npm_field "$name@$want" dist.integrity)" || exit 1
  if [ -n "$remote_integrity" ] && [ "$remote_integrity" != "$local_integrity" ]; then
    fail "$name@$want is already on npm with different content (npm $remote_integrity, local $local_integrity)"
  fi

  names+=("$name")
  tarballs+=("$tgz")
  integrities+=("$local_integrity")
  if [ -n "$remote_integrity" ]; then
    echo "$name@$want is already on npm with the same content: will skip"
    to_publish+=("no")
  else
    to_publish+=("yes")
  fi
done

for i in "${!names[@]}"; do
  [ "${to_publish[$i]}" = "yes" ] || continue
  tgz="${tarballs[$i]}"
  # npm reads a bare "dir/x.tgz" as a file only with a path prefix.
  case "$tgz" in
    /* | ./*) path="$tgz" ;;
    *) path="./$tgz" ;;
  esac
  echo "publishing ${names[$i]}@$want from $path"
  npm publish "$path" --access public --provenance --loglevel verbose
done

# Second alarm: every version must show a provenance record and the content
# of this run's tarball. The registry can take a few seconds to show it.
for i in "${!names[@]}"; do
  spec="${names[$i]}@$want"
  waited=0
  while :; do
    prov="$(npm_field "$spec" dist.attestations.provenance.predicateType)" || exit 1
    remote="$(npm_field "$spec" dist.integrity)" || exit 1
    if [ -n "$prov" ] && [ "$remote" = "${integrities[$i]}" ]; then break; fi
    if [ "$waited" -ge "$wait_s" ]; then
      [ -n "$prov" ] || fail "$spec has no provenance record on npm after ${wait_s} seconds"
      fail "$spec on npm has integrity '$remote', expected ${integrities[$i]}"
    fi
    sleep "$poll_s"
    waited=$((waited + poll_s))
  done
  echo "$spec provenance: $prov, integrity matches"
done
