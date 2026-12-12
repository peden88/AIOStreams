#!/usr/bin/env bash
# Distribution control lives on peden88/AIOStreams's default branch, not in PRs.
set -euo pipefail
export GH_REPO=peden88/AIOStreams
branch=test/performance
feed=android-performance
package=io.github.viren070.aiostreams.performance
work="${GITHUB_WORKSPACE:?}/source"
temp="${RUNNER_TEMP:?}/performance"
mkdir -p "$temp"
die() { echo "::error::$*"; exit 1; }
summary() { printf '%s\n' "$*" >> "${GITHUB_STEP_SUMMARY:?}"; }
output() { printf '%s=%s\n' "$1" "$2" >> "${GITHUB_OUTPUT:?}"; }
# The Android build tools label APK signers by index, SDK range or signature scheme.
# Ignore source-stamp/public-key fingerprints, reject missing/malformed/mixed
# signer certificates and normalize both hex case and colon-delimited output.
certificate_fingerprint() {
  python3 -c '
import re, sys
digests = set()
for line in sys.stdin:
    match = re.fullmatch(r"\s*(?:V\d+(?:\.\d+)?\s+)?Signer(?:\s+#\d+)?(?:\s+\(.*\))?\s*:?\s+certificate SHA-256 digest:\s*(.*?)\s*", line)
    if not match:
        continue
    encoded = match.group(1)
    if not (re.fullmatch(r"[a-fA-F0-9]{64}", encoded) or
            re.fullmatch(r"(?:[a-fA-F0-9]{2}:){31}[a-fA-F0-9]{2}", encoded)):
        sys.exit("Malformed APK signer certificate SHA-256 fingerprint")
    digests.add(encoded.replace(":", "").lower())
if len(digests) != 1:
    sys.exit("Expected exactly one distinct APK signer certificate SHA-256 fingerprint")
print(digests.pop())
'
}
test_certificate_fingerprint() {
  local a b colon
  a=$(printf 'ab%.0s' {1..32})
  b=$(printf 'cd%.0s' {1..32})
  colon=$(printf 'AB:%.0s' {1..32}); colon=${colon%:}
  [[ $(certificate_fingerprint <<< "Signer #1 certificate SHA-256 digest: $a") == "$a" ]] || die "Legacy signer parser self-test failed."
  [[ $(certificate_fingerprint <<< "Signer (minSdkVersion=24, maxSdkVersion=32) certificate SHA-256 digest: $a") == "$a" ]] || die "SDK-range signer parser self-test failed."
  [[ $(certificate_fingerprint <<< "Signer #1 (minSdkVersion=33 (dev release=true), maxSdkVersion=2147483647) certificate SHA-256 digest: $colon") == "$a" ]] || die "Normalized signer parser self-test failed."
  [[ $(printf 'Signer #1 certificate SHA-256 digest: %s\nSigner (minSdkVersion=33, maxSdkVersion=99) certificate SHA-256 digest: %s\nSource Stamp Signer certificate SHA-256 digest: %s\nSigner #1 public key SHA-256 digest: %s\n' "$a" "$colon" "$b" "$b" | certificate_fingerprint) == "$a" ]] || die "Repeated signer/source-stamp parser self-test failed."
  if printf 'Signer #1 certificate SHA-256 digest: %s\nSigner #2 certificate SHA-256 digest: %s\n' "$a" "$b" | certificate_fingerprint >/dev/null 2>&1; then die "Mixed signer parser self-test failed."; fi
  if certificate_fingerprint <<< "Source Stamp Signer certificate SHA-256 digest: $a" >/dev/null 2>&1; then die "Missing APK signer parser self-test failed."; fi
  if printf 'Signer #1 certificate SHA-256 digest: %s\nSigner #2 certificate SHA-256 digest: malformed\n' "$a" | certificate_fingerprint >/dev/null 2>&1; then die "Malformed signer parser self-test failed."; fi
  # Captured format from the real Build Tools runner, including scheme labels.
  [[ $(printf 'Verifies\nVerified using v2 scheme (APK Signature Scheme v2): true\nNumber of signers: 1\nV2 Signer: certificate SHA-256 digest: %s\nV2 Signer: public key SHA-256 digest: %s\n' "$a" "$b" | certificate_fingerprint) == "$a" ]] || die "Scheme-labelled v2 signer parser self-test failed."
  [[ $(printf 'V2 Signer: certificate SHA-256 digest: %s\nV3.2 Signer #1 (minSdkVersion=37, maxSdkVersion=2147483647): certificate SHA-256 digest: %s\n' "$a" "$colon" | certificate_fingerprint) == "$a" ]] || die "Multiple schemes with identical signer parser self-test failed."
  if printf 'V2 Signer: certificate SHA-256 digest: %s\nV3.2 Signer: certificate SHA-256 digest: %s\n' "$a" "$b" | certificate_fingerprint >/dev/null 2>&1; then die "Mixed scheme signer parser self-test failed."; fi
  if certificate_fingerprint <<< "V2 Signer: certificate SHA-256 digest: malformed" >/dev/null 2>&1; then die "Malformed scheme signer parser self-test failed."; fi
  echo "APK signing fingerprint parser: all eleven self-tests passed."
}
current_manifest() {
  rm -f "$temp/current.json" "$temp/feed-present"
  # If an initial publication created the rolling release but failed to upload
  # its manifest, recover the version/signing baseline from immutable history.
  if gh release view "$feed" --json assets > "$temp/feed-assets.json" 2>/dev/null && jq -e 'any(.assets[]; .name == "update.json")' "$temp/feed-assets.json" >/dev/null; then
    gh release download "$feed" --pattern update.json --output "$temp/current.json"
    touch "$temp/feed-present"
  else
    previous=$(gh release list --limit 100 --json tagName,isDraft --jq '.[] | select(.isDraft|not) | .tagName' | { grep -E '^performance-[0-9]+$' || true; } | sort -t- -k2,2nr | sed -n '1p')
    if [[ -n "$previous" ]]; then
      gh release download "$previous" --pattern update.json --output "$temp/current.json"
    else
      printf '{}\n' > "$temp/current.json"
      return
    fi
  fi
  jq -e --arg package "$package" '.package == $package and (.versionCode|type == "number") and (.sourceCommit|test("^[0-9a-f]{40}$")) and (.signingSha256|test("^[0-9a-f]{64}$")) and (.releaseTag|test("^performance-[0-9]+$"))' "$temp/current.json" >/dev/null
}
case "${1:-}" in
self-test)
  test_certificate_fingerprint
  ;;
prepare)
  cd "$work"
  original=$(git rev-parse HEAD)
  git config user.name "github-actions[bot]"
  git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
  git fetch --no-tags https://github.com/Viren070/AIOStreams.git refs/heads/main
  upstream=$(git rev-parse FETCH_HEAD)
  current_manifest
  rollback="${ROLLBACK_TAG:-}"
  if [[ -z "$rollback" && "${RESUME_UPDATES:-false}" != true && "${VALIDATE_ONLY:-false}" != true && -f "$temp/feed-present" && $(jq -r '.rollback // false' "$temp/current.json") == true ]]; then
    summary "Rollback is active. Scheduled publishing is paused until a manual run sets resume_updates."
    output build false
    exit 0
  fi
  if [[ -n "$rollback" ]]; then
    [[ "$rollback" =~ ^performance-[0-9]+$ ]] || die "Rollback tag must be a versioned Performance release."
    gh release download "$rollback" --pattern update.json --output "$temp/rollback.json"
    jq -e --arg tag "$rollback" --arg package "$package" '.releaseTag == $tag and .package == $package and (.sourceCommit|test("^[0-9a-f]{40}$"))' "$temp/rollback.json" >/dev/null
    [[ $(jq -r '.signingSha256' "$temp/rollback.json") == $(jq -r '.signingSha256' "$temp/current.json") ]] || die "Rollback signing fingerprint differs from current feed."
    sha=$(jq -r '.sourceCommit' "$temp/rollback.json")
    upstream=$(jq -r '.upstreamCommit' "$temp/rollback.json")
    git fetch --no-tags origin "refs/tags/$rollback"
    [[ $(git rev-parse 'FETCH_HEAD^{commit}') == "$sha" ]] || die "Rollback release tag and source manifest disagree."
    git checkout --detach "$sha"
    summary "Rollback candidate: $rollback ($sha). The integration branch will not be rewound."
  else
    # Merge in a temporary local checkout. Nothing is pushed until all checks pass.
    if ! git merge-base --is-ancestor "$upstream" HEAD; then
      git merge --no-ff --no-edit "$upstream" || die "Upstream main merge conflict. The Performance branch and feed are unchanged."
    fi
    summary "Upstream Viren070/AIOStreams main: $upstream"
    sha=$(git rev-parse HEAD)
  fi
  # Ensure the distribution-specific build/updater identity survived every merge.
  grep -q 'aiostreams.performanceNightly' packages/android/app/build.gradle.kts
  grep -q 'android-performance' packages/android/app/src/main/kotlin/io/github/viren070/aiostreams/Updater.kt
  git diff --check "$original" HEAD
  # Rebuild if a prior publication failed even if the integration branch did not change.
  published=''
  [[ ! -f "$temp/feed-present" ]] || published=$(jq -r '.sourceCommit // ""' "$temp/current.json")
  if [[ "${VALIDATE_ONLY:-false}" != true && "${FORCE_BUILD:-false}" != true && "${RESUME_UPDATES:-false}" != true && -z "$rollback" && "$sha" == "$published" ]]; then
    summary "No changes since the last published build ($sha). Build skipped."
    output build false
    exit 0
  fi
  code=$(( ($(date -u +%s) - 1704067200) / 60 ))
  last=$(jq -r '.versionCode // 0' "$temp/current.json")
  [[ "$last" =~ ^[0-9]+$ ]] || die "Invalid published version code."
  (( code > last )) || code=$((last + 1))
  while gh release view "performance-$code" >/dev/null 2>&1; do code=$((code + 1)); done
  version="$(tr -d '[:space:]' < packages/android/version.txt)-nightly.performance.$(date -u +%Y%m%d%H%M).$code"
  output build true
  output source "$sha"
  output original "$original"
  output upstream "$upstream"
  output version "$version"
  output code "$code"
  output rollback "${rollback:+true}"
  summary "Candidate: $sha; upstream: $upstream; version: $version; version code: $code"
  ;;
build)
  cd "$work/packages/android"
  validate="${VALIDATE_ONLY:-false}"
  test_certificate_fingerprint
  expected_fingerprint=''
  if [[ "$validate" != true ]]; then
    [[ -n "${KEYSTORE_BASE64:-}" && -n "${ANDROID_KEYSTORE_PASSWORD:-}" && -n "${ANDROID_KEY_ALIAS:-}" && -n "${ANDROID_KEY_PASSWORD:-}" ]] || die "Missing PERFORMANCE_ANDROID signing secrets. Configure them in the fork before publishing."
    export ANDROID_KEYSTORE="$temp/performance-release.keystore"
    umask 077
    printf %s "$KEYSTORE_BASE64" | base64 -d > "$ANDROID_KEYSTORE"
    trap 'rm -f "$ANDROID_KEYSTORE"' EXIT
    # Export only the public certificate, never the key or password. This also
    # checks the configured keystore/alias before doing an expensive build.
    expected_fingerprint=$(keytool -exportcert -keystore "$ANDROID_KEYSTORE" -alias "$ANDROID_KEY_ALIAS" -storepass:env ANDROID_KEYSTORE_PASSWORD | sha256sum | cut -d' ' -f1) || die "Cannot read the configured signing certificate."
    [[ "$expected_fingerprint" =~ ^[a-f0-9]{64}$ ]] || die "Invalid keystore certificate fingerprint."
    previous=$(jq -r '.signingSha256 // ""' "$temp/current.json")
    [[ -z "$previous" || "$previous" == "$expected_fingerprint" ]] || die "Configured signing certificate differs from last published build. Refusing to publish an incompatible update."
  fi
  log="$temp/gradle.log"
  for attempt in 1 2 3; do
    if ./gradlew --no-configuration-cache :app:assembleRelease \
      "-Paiostreams.performanceNightly=true" "-Paiostreams.version=$VERSION" "-Paiostreams.versionCode=$CODE" 2>&1 | tee "$log"; then
      break
    elif (( attempt == 3 )) || ! grep -Eiq '429|Too Many Requests|503 Service|502 Bad Gateway|timed? out|connection reset|temporarily unavailable|Read timed out' "$log"; then
      die "Android assembly failed."
    else
      echo "::warning::Transient dependency/network error. Retrying assembly ($attempt/3)."
      sleep $((attempt * 45))
    fi
  done
  tools=$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)
  out="$temp/out"
  mkdir -p "$out"
  apks='{}'
  fingerprint=''
  for abi in armeabi-v7a arm64-v8a x86_64; do
    name="aiostreams-performance-$abi.apk"
    if [[ "$validate" == true ]]; then
      src=$(find app/build/outputs/apk/release -maxdepth 1 -name "app-$abi-release*.apk" -print -quit)
      [[ -n "$src" ]] || die "Missing unsigned $abi APK."
    else
      src="app/build/outputs/apk/release/app-$abi-release.apk"
    fi
    cp "$src" "$out/$name"
    badging=$("$tools/aapt" dump badging "$out/$name")
    grep -Fq "name='$package'" <<<"$badging" || die "Wrong application ID."
    grep -Fq "versionCode='$CODE'" <<<"$badging" || die "Wrong Android version code."
    grep -Fq "versionName='$VERSION'" <<<"$badging" || die "Wrong Android version name."
    grep -Fq "native-code: '$abi'" <<<"$badging" || die "Wrong ABI: $abi."
    grep -Fq "application-label:'AIOStreams Performance'" <<<"$badging" || die "Wrong app label."
    if [[ "$validate" != true ]]; then
      if ! cert=$("$tools/apksigner" verify --verbose --print-certs "$out/$name" 2>&1); then
        printf '%s\n' "$cert" >&2
        die "APK signature verification failed for $abi."
      fi
      if ! digest=$(certificate_fingerprint <<<"$cert"); then
        # The certificate information is public; surface tool output on error
        # so a future Android SDK format change is diagnosable.
        printf '%s\n' "$cert" >&2
        die "Cannot identify a unique APK signing certificate for $abi."
      fi
      [[ "$digest" == "$expected_fingerprint" ]] || die "APK signer for $abi does not match the configured keystore."
      [[ -z "$fingerprint" || "$fingerprint" == "$digest" ]] || die "APK signing certificate mismatch across ABIs."
      fingerprint="$digest"
      echo "Verified $abi APK signing certificate SHA-256: $digest"
    fi
    apks=$(jq --arg abi "$abi" --arg name "$name" --arg sha256 "$(sha256sum "$out/$name" | cut -d' ' -f1)" --argjson size "$(stat -c %s "$out/$name")" '.[$abi] = {name:$name,sha256:$sha256,size:$size}' <<<"$apks")
  done
  jq -n --arg version "$VERSION" --argjson code "$CODE" --argjson apks "$apks" \
    --arg source "$SOURCE" --arg upstream "$UPSTREAM" --arg tag "performance-$CODE" --arg package "$package" --arg signing "$fingerprint" --arg rollback "${ROLLBACK:-}" \
    '{version:$version,versionCode:$code,apks:$apks,sourceCommit:$source,upstreamCommit:$upstream,releaseTag:$tag,package:$package,signingSha256:$signing,rollback:($rollback == "true")}' > "$out/update.json"
  (cd "$out" && sha256sum ./*.apk > SHA256SUMS)
  if [[ "$validate" == true ]]; then summary "Validation passed: all three unsigned release APKs have the correct isolated identity and version. No updates published."; else summary "All three APK signatures, identities, version codes and ABIs verified."; fi
  ;;
publish)
  [[ "${VALIDATE_ONLY:-false}" != true ]] || die "Validation runs may never publish."
  cd "$work"
  out="$temp/out"
  tag="performance-$CODE"
  [[ $(git rev-parse HEAD) == "$SOURCE" ]] || die "Candidate changed in the build."
  [[ -s "$out/update.json" ]] || die "Missing update manifest."
  # The integration branch stays unchanged on any failed merge, test or build.
  # Optimistic ref update: never force-push over a concurrent user edit.
  if [[ "${ROLLBACK:-}" != true ]]; then
    git fetch --no-tags origin "refs/heads/$branch"
    [[ $(git rev-parse FETCH_HEAD) == "$ORIGINAL" ]] || die "Integration branch moved during build; retry."
    gh auth setup-git
    git push origin "HEAD:refs/heads/$branch"
  fi
  # Each release carries immutable APK assets. The rolling manifest is changed only
  # after all assets are published; older clients can download their prior assets.
  base="https://github.com/$GH_REPO/releases/download"
  notes="$temp/notes.md"
  {
    printf 'AIOStreams Performance — %s\n\n' "$VERSION"
    printf 'Source: %s\n\nCombined branch: %s\n\n' "$SOURCE" "$UPSTREAM"
    printf 'This independently signed app installs alongside official AIOStreams and updates only from this fork.\n\n'
    for abi in armeabi-v7a arm64-v8a x86_64; do
      printf -- '- [%s APK](%s/%s/aiostreams-performance-%s.apk)\n' "$abi" "$base" "$tag" "$abi"
    done
  } > "$notes"
  gh release create "$tag" "$out"/*.apk "$out/update.json" "$out/SHA256SUMS" --target "$SOURCE" --prerelease --latest=false --title "Performance $VERSION" --notes-file "$notes"
  # Validate actual uploaded asset names, sizes and completed state before changing the feed.
  gh release view "$tag" --json assets > "$temp/assets.json"
  python3 - "$out/update.json" "$temp/assets.json" <<'PY'
import json,sys
m,a=map(lambda p:json.load(open(p)),sys.argv[1:])
assets={x['name']:x for x in a['assets']}
for apk in m['apks'].values():
    x=assets.get(apk['name'])
    assert x and x['size']==apk['size'], f"Missing or incomplete upload: {apk['name']}"
assert 'update.json' in assets and 'SHA256SUMS' in assets
PY
  if gh release view "$feed" >/dev/null 2>&1; then
    gh release edit "$feed" --prerelease --title "AIOStreams Performance — latest" --notes-file "$notes"
  else
    gh release create "$feed" --target "$SOURCE" --prerelease --latest=false --title "AIOStreams Performance — latest" --notes-file "$notes"
  fi
  if ! gh release upload "$feed" "$out/update.json" --clobber; then
    # Keep the prior feed usable if replacing the single manifest failed.
    if [[ -f "$temp/feed-present" ]]; then
      mkdir -p "$temp/restore"
      cp "$temp/current.json" "$temp/restore/update.json"
      gh release upload "$feed" "$temp/restore/update.json" --clobber || true
    fi
    die "Rolling manifest upload failed; retry publication on the next run."
  fi
  gh release download "$feed" --pattern update.json --output "$temp/published.json"
  cmp "$out/update.json" "$temp/published.json"
  summary "Published: https://github.com/$GH_REPO/releases/tag/$tag"
  ;;
*) die "Usage: $0 self-test|prepare|build|publish";;
esac

