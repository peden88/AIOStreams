#!/usr/bin/env bash
# AIOS Max has its own signing key, update feed and release history.
set -euo pipefail
export GH_REPO=peden88/AIOStreams
feed=android-aios-max
package=io.github.peden88.aiosmax
die() { echo "::error::$*" >&2; exit 1; }
summary() { printf '%s\n' "$*" >> "$GITHUB_STEP_SUMMARY"; }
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

check_manifest() {
  jq -e --arg package "$package" '
    .package == $package and (.versionCode | type == "number") and
    .releaseTag == ("aios-max-" + (.versionCode | tostring)) and
    (.sourceCommit | test("^[0-9a-f]{40}$")) and
    (.signingSha256 | test("^[0-9a-f]{64}$"))' "$1" >/dev/null
}
plan() {
  cd control
  source=$(git rev-parse HEAD)
  [[ "$source" == "$GITHUB_SHA" ]] || die "Unexpected source revision"
  title=$(git log -1 --format=%s)
  version=$(cat packages/android/max-version.txt)
  publish=false
  rollback=''
  if [[ "$title" == "Publish AIOS Max $version" ]]; then
    publish=true
  elif [[ "$title" =~ ^Rollback\ AIOS\ Max\ (aios-max-[0-9]+)$ ]]; then
    rollback="${BASH_REMATCH[1]}"
    gh release download "$rollback" -p update.json -O "$RUNNER_TEMP/rollback.json"
    check_manifest "$RUNNER_TEMP/rollback.json"
    source=$(jq -r .sourceCommit "$RUNNER_TEMP/rollback.json")
    [[ $(jq -r .releaseTag "$RUNNER_TEMP/rollback.json") == "$rollback" ]] || die "Rollback tag mismatch"
    [[ $(gh api "repos/$GH_REPO/git/ref/tags/$rollback" --jq .object.sha) == "$source" ]] || die "Rollback source mismatch"
    version=$(jq -r .version "$RUNNER_TEMP/rollback.json")
    publish=true
  elif [[ "$title" == 'Publish AIOS Max'* || "$title" == 'Rollback AIOS Max'* ]]; then
    die "Invalid Max release request. Check the version and exact commit title."
  fi
  [[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "Expected major.minor.patch"
  # Seconds since 2024. Even rebuilding an old tag gets a higher Android versionCode.
  code=$(( $(date -u +%s) - 1704067200 ))
  [[ "$code" -gt 0 && "$code" -lt 2100000000 ]] || die "Invalid version code"
  printf 'publish=%s\nsource=%s\nversion=%s\ncode=%s\nrollback=%s\n' \
    "$publish" "$source" "$version" "$code" "$rollback" >> "$GITHUB_OUTPUT"
  summary "AIOS Max $version ($code) from $source. Publish requested = $publish."
}
sign() {
  umask 077
  local tools file expected signer name abi apk badging
  tools=$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)
  [[ -x "$tools/apksigner" && -x "$tools/aapt" ]] || die "Android build tools missing"
  file="$RUNNER_TEMP/aios-max.p12"
  trap 'rm -f "$RUNNER_TEMP/aios-max.p12"' EXIT
  if [[ "$PUBLISH" == true ]]; then
    [[ -n "${AIOS_MAX_SIGNING:-}" ]] || die "Configure AIOS_MAX_SIGNING using .github/aios-max/setup-key.sh"
    jq -er '.keystore' <<< "$AIOS_MAX_SIGNING" | base64 -d > "$file"
    MAX_PASSWORD=$(jq -er '.password' <<< "$AIOS_MAX_SIGNING")
    unset AIOS_MAX_SIGNING
    echo "::add-mask::$MAX_PASSWORD"
    export MAX_PASSWORD
  else
    # Tests exercise signing, but no validation key or signed test APK ever leaves this runner.
    MAX_PASSWORD=$(openssl rand -hex 32)
    export MAX_PASSWORD
    keytool -genkeypair -storetype PKCS12 -keystore "$file" -alias aios-max \
      -storepass:env MAX_PASSWORD -keyalg RSA -keysize 3072 -validity 2 -dname 'CN=AIOS Max CI only'
  fi
  expected=$(keytool -exportcert -keystore "$file" -alias aios-max -storepass:env MAX_PASSWORD | sha256sum | cut -d' ' -f1)
  mkdir -p out
  local apks='{}'
  for abi in arm64-v8a armeabi-v7a x86_64; do
    name="AIOS-Max-$abi.apk"
    apk="out/$name"
    "$tools/apksigner" sign --ks "$file" --ks-key-alias aios-max --ks-pass env:MAX_PASSWORD \
      --v4-signing-enabled false --out "$apk" "unsigned/app-$abi-release-unsigned.apk"
    signer=$("$tools/apksigner" verify --verbose --print-certs "$apk" | certificate_fingerprint)
    [[ "$signer" == "$expected" ]] || die "Wrong signer for $abi"
    badging=$("$tools/aapt" dump badging "$apk")
    grep -Fq "name='$package'" <<<"$badging" || die "Unexpected application ID"
    grep -Fq "versionCode='$CODE'" <<<"$badging" || die "Wrong version code"
    grep -Fq "versionName='$VERSION'" <<<"$badging" || die "Wrong app version"
    grep -Fq "native-code: '$abi'" <<<"$badging" || die "Wrong ABI"
    grep -Fq "application-label:'AIOS Max'" <<<"$badging" || die "Wrong launcher label"
    apks=$(jq --arg abi "$abi" --arg name "$name" --arg sha "$(sha256sum "$apk" | cut -d' ' -f1)" \
      --argjson size "$(stat -c %s "$apk")" '.[$abi]={name:$name,sha256:$sha,size:$size}' <<<"$apks")
    echo "Verified AIOS Max $VERSION ($CODE) for $abi"
  done
  unset MAX_PASSWORD
  jq -n --arg version "$VERSION" --argjson code "$CODE" --argjson apks "$apks" \
    --arg source "$SOURCE" --arg tag "aios-max-$CODE" --arg package "$package" \
    --arg signing "$expected" --arg rollback "$ROLLBACK" --argjson publish "$PUBLISH" \
    '{version:$version,versionCode:$code,apks:$apks,sourceCommit:$source,releaseTag:$tag,
      package:$package,signingSha256:$signing,rollbackFrom:$rollback,publish:$publish}' >out/update.json
  check_manifest out/update.json
  (cd out && sha256sum ./*.apk >SHA256SUMS)
  if [[ "$PUBLISH" == true ]]; then
    summary "Verified release signatures and package identities for all three ABIs."
  else
    summary "Validation passed for all three ABIs with a temporary certificate. No release published."
  fi
}
publish() {
  [[ "$PUBLISH" == true && "$GITHUB_REF" == refs/heads/AIOS-Max ]] || die "Not a Max release"
  [[ $(gh api "repos/$GH_REPO/commits/AIOS-Max" --jq .sha) == "$GITHUB_SHA" ]] || die "AIOS-Max moved since this build began"
  local tag="aios-max-$CODE" prev='' signing
  check_manifest out/update.json
  jq -e --arg tag "$tag" --arg source "$SOURCE" --arg version "$VERSION" \
    '.publish == true and .releaseTag == $tag and .sourceCommit == $source and .version == $version' out/update.json >/dev/null
  (cd out && sha256sum --check SHA256SUMS)
  signing=$(jq -r .signingSha256 out/update.json)
  # Check the immutable release history too, even if a feed upload was interrupted.
  gh api --paginate "repos/$GH_REPO/git/matching-refs/tags/aios-max-" --jq '.[].ref' >tags.txt
  prev=$(sed -nE 's|^refs/tags/(aios-max-[0-9]+)$|\1|p' tags.txt | sort -V | tail -1)
  if [[ -n "$prev" ]]; then
    gh release download "$prev" -p update.json -O previous.json
    check_manifest previous.json
    jq -e --arg cert "$signing" --argjson code "$CODE" --arg tag "$prev" \
      '.signingSha256 == $cert and .versionCode < $code and .releaseTag == $tag' previous.json >/dev/null ||
      die "Incompatible Max signer or version"
  fi
  if gh release view "$feed" --json assets >assets.json; then
    if jq -e 'any(.assets[]; .name == "update.json")' assets.json >/dev/null; then
      gh release download "$feed" -p update.json -O current.json
      check_manifest current.json
      jq -e --arg cert "$signing" --argjson code "$CODE" \
        '.signingSha256 == $cert and .versionCode < $code' current.json >/dev/null || die "Feed mismatch"
    fi
  fi
  local url="https://github.com/$GH_REPO/releases/download/$tag"
  {
    printf 'AIOS Max %s (build %s)\n\n[Source and licence](https://github.com/%s/tree/%s)\n\n' "$VERSION" "$CODE" "$GH_REPO" "$SOURCE"
    for abi in arm64-v8a armeabi-v7a x86_64; do
      printf -- '- [%s APK](%s/AIOS-Max-%s.apk)\n' "$abi" "$url" "$abi"
    done
  } >notes.md
  gh release create "$tag" out/*.apk out/update.json out/SHA256SUMS --target "$SOURCE" --latest=false \
    --title "AIOS Max $VERSION ($CODE)" --notes-file notes.md
  gh release view "$tag" --json assets >uploaded.json
  jq -e --slurpfile manifest out/update.json '
    .assets as $assets | all($manifest[0].apks[]; . as $apk |
      any($assets[]; .name == $apk.name and .size == $apk.size and (.state|ascii_downcase) == "uploaded"))' uploaded.json >/dev/null
  if [[ -s assets.json ]]; then
    gh release edit "$feed" --title "AIOS Max" --notes-file notes.md
  else
    gh release create "$feed" --target "$SOURCE" --latest=false --title "AIOS Max" --notes-file notes.md
  fi
  if ! gh release upload "$feed" out/update.json --clobber ||
     ! gh release download "$feed" -p update.json -O published.json ||
     ! cmp out/update.json published.json; then
    if [[ -s current.json ]]; then
      mkdir -p restore
      cp current.json restore/update.json
      gh release upload "$feed" restore/update.json --clobber
    fi
    die "Failed to verify Max feed"
  fi
  summary "Published [AIOS Max $VERSION](https://github.com/$GH_REPO/releases/tag/$tag)"
}
case "${1:-}" in
  plan) plan ;;
  sign) sign ;;
  publish) publish ;;
  *) die "Expected plan, sign or publish" ;;
esac
