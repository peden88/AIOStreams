#!/usr/bin/env bash
# Distribution control for peden88/AIOStreams. The only writable branch is tivi.
set -euo pipefail
export GH_REPO=peden88/AIOStreams
cd "${GITHUB_WORKSPACE:?}/source"
temp="${RUNNER_TEMP:?}/tivi"
out="$temp/out"
mkdir -p "$out"
package=io.github.viren070.aiostreams.tivi
feed=android-tivi
die() { echo "::error::$*" >&2; exit 1; }
summary() { printf '%s\n' "$*" >> "${GITHUB_STEP_SUMMARY:?}"; }
output() { printf '%s=%s\n' "$1" "$2" >> "${GITHUB_OUTPUT:?}"; }

case "${1:-}" in
prepare)
  original=$(git rev-parse HEAD)
  git config user.name 'github-actions[bot]'
  git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
  git fetch --no-tags origin refs/heads/test/performance
  parent=$(git rev-parse FETCH_HEAD)
  if ! git merge-base --is-ancestor "$parent" HEAD; then
    git merge --no-ff --no-edit "$parent" || die "Performance merge conflict. Resolve on tivi. No branch or release was updated."
  fi
  source=$(git rev-parse HEAD)
  git merge-base --is-ancestor "$parent" HEAD
  git diff --check "$original" HEAD
  grep -Fq 'aiostreams.tiviNightly' packages/android/app/build.gradle.kts
  grep -Fq '"android-tivi"' packages/android/app/src/main/kotlin/io/github/viren070/aiostreams/Updater.kt
  test -f packages/android/tivi/prepare.py
  printf '{}\n' > "$temp/current.json"
  if gh release view "$feed" --json assets > "$temp/feed.json" 2>/dev/null && jq -e 'any(.assets[]; .name=="update.json")' "$temp/feed.json" >/dev/null; then
    gh release download "$feed" --pattern update.json --output "$temp/current.json" --clobber
    jq -e --arg pkg "$package" '.package==$pkg and (.versionCode|type=="number") and (.releaseTag|test("^tivi-[0-9]+$")) and (.signingSha256|test("^[0-9a-f]{64}$"))' "$temp/current.json" >/dev/null
    if [[ $(jq -r .sourceCommit "$temp/current.json") == "$source" && ${FORCE_BUILD:-false} != true ]]; then
      summary "Already published $source. No update required."
      output build false
      exit 0
    fi
  fi
  code=$(( ($(date -u +%s) - 1704067200) / 60 ))
  last=$(jq -r '.versionCode // 0' "$temp/current.json")
  [[ "$last" =~ ^[0-9]+$ ]] || die "Invalid Tivi version code"
  (( code > last )) || code=$((last+1))
  while gh release view "tivi-$code" >/dev/null 2>&1; do code=$((code+1)); done
  version="$(tr -d '[:space:]' < packages/android/version.txt)-nightly.tivi.$code"
  pin=$(python3 packages/android/tivi/prepare.py --pin)
  [[ "$pin" =~ ^[a-f0-9]{40}$ ]] || die "Expected a pinned Tiviate SHA"
  output build true
  output original "$original"
  output source "$source"
  output parent "$parent"
  output pin "$pin"
  output version "$version"
  output code "$code"
  summary "Tivi $source includes test/performance $parent and Tiviate $pin"
  ;;
native)
  guide="$GITHUB_WORKSPACE/guide"
  git -C "$guide" archive --format=tar.gz --prefix=tiviate/ HEAD > "$out/tiviate-source.tar.gz"
  git archive --format=tar.gz --prefix=aiostreams/ HEAD > "$out/aiostreams-source.tar.gz"
  python3 packages/android/tivi/prepare.py "$guide"
  cd "$guide"
  bash gradlew --no-daemon --max-workers=3 :core:publish :app:publish
  ;;
assemble)
  cd packages/android
  for attempt in 1 2 3; do
    if ./gradlew --no-configuration-cache :app:assembleRelease \
        "-Paiostreams.tiviNightly=true" "-Paiostreams.version=$VERSION" "-Paiostreams.versionCode=$CODE" \
        "-Paiostreams.tiviRepo=$GITHUB_WORKSPACE/guide/embedded-repo" 2>&1 | tee "$temp/gradle.log"; then
      break
    fi
    if (( attempt == 3 )) || ! grep -Eiq '429|Too Many Requests|503 Service|502 Bad Gateway|timed? out|connection reset|temporarily unavailable' "$temp/gradle.log"; then
      die "Android assembly failed"
    fi
    sleep $((attempt * 40))
  done
  ;;
sign)
  # Only this step receives the key. Run the SDK tools on completed unsigned APKs.
  umask 077
  ks=$(mktemp "$RUNNER_TEMP/tivi-key.XXXXXX")
  trap 'rm -f "$ks"' EXIT
  printf %s "${KEYSTORE_BASE64:?}" | base64 -d > "$ks"
  unset KEYSTORE_BASE64
  fingerprint=$(keytool -exportcert -keystore "$ks" -alias "$ANDROID_KEY_ALIAS" -storepass:env ANDROID_KEYSTORE_PASSWORD | sha256sum | cut -d' ' -f1)
  previous=$(jq -r '.signingSha256 // ""' "$temp/current.json")
  [[ -z "$previous" || "$previous" == "$fingerprint" ]] || die "Tivi signing certificate changed"
  tools=$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)
  apks='{}'
  for abi in armeabi-v7a arm64-v8a x86_64; do
    name="aiostreams-tivi-$abi.apk"
    src="packages/android/app/build/outputs/apk/release/app-$abi-release-unsigned.apk"
    test -s "$src"
    "$tools/zipalign" -c -P 16 4 "$src"
    "$tools/apksigner" sign --ks "$ks" --ks-key-alias "$ANDROID_KEY_ALIAS" --ks-pass env:ANDROID_KEYSTORE_PASSWORD --key-pass env:ANDROID_KEY_PASSWORD --v4-signing-enabled false --out "$out/$name" "$src"
    cert=$("$tools/apksigner" verify --verbose --print-certs "$out/$name")
    digest=$(awk '/Signer.*certificate SHA-256 digest:/ {gsub(/:/,"",$NF);print tolower($NF)}' <<<"$cert" | sort -u)
    [[ "$digest" == "$fingerprint" ]] || die "Signer mismatch for $abi"
    badging=$("$tools/aapt" dump badging "$out/$name")
    for value in "name='$package'" "versionCode='$CODE'" "versionName='$VERSION'" "native-code: '$abi'" "application-label:'AIOStreams Tivi'"; do
      grep -Fq "$value" <<<"$badging" || die "Missing $value for $abi"
    done
    manifest=$("$tools/aapt" dump xmltree "$out/$name" AndroidManifest.xml)
    grep -Fq 'app.tiviate.TiviateActivity' <<<"$manifest" || die "Missing embedded guide"
    if grep -Fq 'android.permission.SYSTEM_ALERT_WINDOW' <<<"$manifest"; then die "Unexpected overlay permission"; fi
    unzip -p "$out/$name" assets/tiviate-NOTICE | grep -F 'Amit Kumar'
    apks=$(jq --arg abi "$abi" --arg name "$name" --arg sha256 "$(sha256sum "$out/$name" | cut -d' ' -f1)" --argjson size "$(stat -c %s "$out/$name")" '.[$abi] = {name:$name,sha256:$sha256,size:$size}' <<<"$apks")
  done
  jq -n --arg version "$VERSION" --argjson code "$CODE" --argjson apks "$apks" --arg source "$SOURCE" --arg parent "$PARENT" --arg pin "$PIN" --arg tag "tivi-$CODE" --arg package "$package" --arg signing "$fingerprint" \
    '{version:$version,versionCode:$code,apks:$apks,sourceCommit:$source,performanceCommit:$parent,tiviateCommit:$pin,releaseTag:$tag,package:$package,signingSha256:$signing}' > "$out/update.json"
  (cd "$out" && sha256sum ./*.apk ./*.tar.gz > SHA256SUMS)
  summary "Verified three Tivi APKs including package, label, version, ABI, native activity and signer."
  ;;
publish)
  tag="tivi-$CODE"
  [[ $(git rev-parse HEAD) == "$SOURCE" ]] || die "Source changed"
  git fetch --no-tags origin refs/heads/tivi
  [[ $(git rev-parse FETCH_HEAD) == "$ORIGINAL" ]] || die "Tivi moved. Rebuild before publishing."
  git merge-base --is-ancestor "$PARENT" HEAD
  gh auth setup-git
  git push origin HEAD:refs/heads/tivi
  notes="$temp/notes.md"
  {
    printf 'AIOStreams Tivi %s\n\n' "$VERSION"
    printf 'Live TV opens the built-in Tiviate guide. Add your playlist once, or choose the AIOStreams guide in Settings → Browsing. Both guides use separate data.\n\n'
    printf 'Installs alongside AIOStreams Performance. Updates use the android-tivi feed.\n\n'
    for abi in armeabi-v7a arm64-v8a x86_64; do
      printf -- '- [%s APK](https://github.com/%s/releases/download/%s/aiostreams-tivi-%s.apk)\n' "$abi" "$GH_REPO" "$tag" "$abi"
    done
    printf '\n[AIOStreams source and integration instructions](https://github.com/%s/tree/%s/packages/android/tivi) · AGPL-3.0\n\n' "$GH_REPO" "$SOURCE"
    printf '[Tiviate](https://github.com/Amitk2108/tiviate/tree/%s) by Amit Kumar and contributors · GPL-3.0 · modified for embedding. Both source archives accompany the [versioned build](https://github.com/%s/releases/tag/%s).\n' "$PIN" "$GH_REPO" "$tag"
  } > "$notes"
  gh release create "$tag" "$out"/* --target "$SOURCE" --prerelease --latest=false --title "Tivi $VERSION" --notes-file "$notes"
  gh release view "$tag" --json assets > "$temp/assets.json"
  python3 - "$out" "$temp/assets.json" <<'PY'
from pathlib import Path
import json, sys
assets = {a['name']:a for a in json.load(open(sys.argv[2]))['assets']}
for f in Path(sys.argv[1]).iterdir():
    if assets[f.name]['size'] != f.stat().st_size or not f.stat().st_size:
        sys.exit('Incomplete upload: ' + f.name)
PY
  if gh release view "$feed" >/dev/null 2>&1; then
    gh release edit "$feed" --prerelease --title "AIOStreams Tivi — latest" --notes-file "$notes"
  else
    gh release create "$feed" --target "$SOURCE" --prerelease --latest=false --title "AIOStreams Tivi — latest" --notes-file "$notes"
  fi
  if ! gh release upload "$feed" "$out/update.json" --clobber; then
    if jq -e .sourceCommit "$temp/current.json" >/dev/null; then
      cp "$temp/current.json" "$temp/update.json"
      gh release upload "$feed" "$temp/update.json" --clobber || true
    fi
    die "Could not update Tivi manifest"
  fi
  gh release download "$feed" --pattern update.json --output "$temp/published.json"
  cmp "$out/update.json" "$temp/published.json"
  summary "Published https://github.com/$GH_REPO/releases/tag/$tag"
  ;;
*) die "Expected prepare, native, assemble, sign or publish";;
esac
