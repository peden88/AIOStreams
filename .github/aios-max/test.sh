#!/usr/bin/env bash
# Offline checks with an isolated home, real Java keystore and simulated GitHub.
set -euo pipefail
export LC_ALL=C
unset CI
base=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
export HOME="$tmp/home" GITHUB_STEP_SUMMARY="$tmp/summary" GITHUB_OUTPUT="$tmp/output" RUNNER_TEMP="$tmp"
mkdir -p control/packages/android bin "$HOME"
export PATH="$tmp/bin:$PATH"
cat >bin/gh <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
case "$1 $2" in
  'auth status') exit 0 ;;
  'secret list') if [[ -f "$HOME/set" ]]; then echo AIOS_MAX_SIGNING; fi ;;
  'secret set')
    [[ "$3" == AIOS_MAX_SIGNING && "$4" == --repo && "$5" == peden88/AIOStreams ]]
    jq -e '(.keystore | length > 1000) and (.password | length > 15)' >/dev/null
    touch "$HOME/set" ;;
  'api --paginate') if [[ -f "$HOME/history" ]]; then echo refs/tags/aios-max-42; fi ;;
  'release download')
    case "$3" in
      aios-max-42) cp "$HOME/history" "$7" ;;
      android-aios-max) cp "$HOME/feed" "$7" ;;
      *) exit 82 ;;
    esac ;;
  'api repos/peden88/AIOStreams/commits/AIOS-Max') echo "$GITHUB_SHA" ;;
  'release view')
    case "$3" in
      android-aios-max) echo '{"assets":[{"name":"update.json"}]}' ;;
      aios-max-43)
        jq '{assets:[.apks[] | {name,size,state:"uploaded"}]}' "$HOME/published" ;;
      *) exit 83 ;;
    esac ;;
  'release create')
    [[ "$3" == aios-max-43 ]]
    cp out/update.json "$HOME/published" ;;
  'release edit') [[ "$3" == android-aios-max ]] ;;
  'release upload')
    [[ "$3" == android-aios-max && -f "$HOME/published" ]]
    cp "$4" "$HOME/feed" ;;
  'api repos/peden88/AIOStreams/git/ref/tags/aios-max-42') jq -r .sourceCommit "$HOME/history" ;;
  *) exit 80 ;;
esac
MOCK
chmod +x bin/gh
printf '1.0.0\n' > control/packages/android/max-version.txt
git -C control init -q
git -C control add packages
commit() {
  git -C control -c user.name=Tests -c user.email=ci@example.invalid commit -qm "$1" --allow-empty
  GITHUB_SHA=$(git -C control rev-parse HEAD)
  export GITHUB_SHA
  : >"$GITHUB_OUTPUT"
}
plan() { bash "$base/release.sh" plan; }
commit 'Test Max'
plan
grep -qx 'publish=false' "$GITHUB_OUTPUT"
commit 'Publish AIOS Max 9.9.9'
if plan 2>/dev/null; then exit 1; fi
commit 'Publish AIOS Max 1.0.0'
plan
grep -qx 'publish=true' "$GITHUB_OUTPUT"
sha="$GITHUB_SHA"
password=$(openssl rand -hex 24)
printf '%s\n%s\n' "$password" "$password" | bash "$base/setup-key.sh" >"$tmp/setup"
[[ -s "$HOME/.aios-max/AIOS-Max.p12" && -f "$HOME/set" ]]
if grep -Fq "$password" "$tmp/setup"; then exit 1; fi
if bash "$base/setup-key.sh" </dev/null 2>/dev/null; then exit 1; fi
cert=$(awk '/^Certificate SHA-256/{print $3}' "$tmp/setup")
[[ "$cert" =~ ^[0-9a-f]{64}$ ]]
jq -n --arg cert "$cert" --arg sha "$sha" \
  '{sourceCommit:$sha,versionCode:42,releaseTag:"aios-max-42",signingSha256:$cert,version:"1.0.0",package:"io.github.peden88.aiosmax"}' >"$HOME/history"
commit 'Rollback AIOS Max aios-max-42'
plan
grep -qx "source=$sha" "$GITHUB_OUTPUT"
grep -qx 'rollback=aios-max-42' "$GITHUB_OUTPUT"
grep -qx 'publish=true' "$GITHUB_OUTPUT"
# Rehearse a publication without access to GitHub. Simulate a signer change first.
export PUBLISH=true SOURCE="$sha" VERSION=1.0.0 CODE=43 GITHUB_REF=refs/heads/AIOS-Max
mkdir out
cp "$HOME/history" "$HOME/feed"
for abi in arm64-v8a armeabi-v7a x86_64; do printf 'sample' >"out/AIOS-Max-$abi.apk"; done
(cd out && sha256sum ./*.apk >SHA256SUMS)
jq '.publish=true | .releaseTag="aios-max-43" | .versionCode=43 |
    .apks = (["arm64-v8a", "armeabi-v7a", "x86_64"] |
      map({key:.,value:{name:("AIOS-Max-"+.+".apk"),size:6}}) | from_entries)' "$HOME/history" >correct.json
jq '.signingSha256=("0" * 64)' correct.json >out/update.json
if bash "$base/release.sh" publish >/dev/null 2>&1; then exit 1; fi
[[ ! -f "$HOME/published" ]]
cmp "$HOME/feed" "$HOME/history"
cp correct.json out/update.json
bash "$base/release.sh" publish
cmp "$HOME/feed" correct.json
sed -i 's/io.github.peden88.aiosmax/io.github.viren070.aiostreams.performance/' "$HOME/history"
if plan 2>/dev/null; then exit 1; fi
commit 'Rollback AIOS Max performance-42'
if plan 2>/dev/null; then exit 1; fi
PUBLISH=false
export PUBLISH
if bash "$base/release.sh" publish 2>/dev/null; then exit 1; fi
echo 'AIOS Max validation, manual publish, key setup, overwrite refusal, rollback and isolation checks passed.'
