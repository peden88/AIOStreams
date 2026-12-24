#!/usr/bin/env bash
# Run on a trusted machine with an authenticated GitHub CLI. Never run this in CI.
set -euo pipefail
set +x
export LC_ALL=C
umask 077
repo=peden88/AIOStreams
name=AIOS_MAX_SIGNING
dir="$HOME/.aios-max"
key="$dir/AIOS-Max.p12"
die() { echo "$*" >&2; exit 1; }
[[ -z "${CI:-}" ]] || die 'Run this helper on your own machine.'
for program in gh keytool python3; do
  command -v "$program" >/dev/null || die "Missing $program. See the AIOS Max signing instructions."
done
gh auth status --hostname github.com >/dev/null 2>&1 || die 'Sign in with gh auth login first.'
names=$(gh secret list --repo "$repo" --json name --jq '.[].name')
if grep -Fxq "$name" <<< "$names"; then
  die "$name already exists. No key was created or replaced."
fi
tags=$(gh api --paginate "repos/$repo/git/matching-refs/tags/aios-max-" --jq '.[].ref')
latest=$(sed -nE 's|^refs/tags/(aios-max-[0-9]+)$|\1|p' <<< "$tags" | sort -t- -k3,3n | tail -1)
if [[ -n "$latest" && ! -f "$key" ]]; then
  die "A release already exists. Restore the original $key from your backup first."
fi
mkdir -p "$dir"
chmod 700 "$dir"
[[ ! -L "$key" ]] || die 'Refusing to use a symbolic link as the signing key.'
if [[ -f "$key" ]]; then
  echo "Reusing the local key at $key"
else
  echo "The new signing key will be saved at $key"
  echo 'Save a unique password of at least 16 characters in your password manager.'
fi
read -r -s -p 'Keystore password  ' MAX_PASSWORD
echo
export MAX_PASSWORD
if [[ ! -f "$key" ]]; then
  [[ "${#MAX_PASSWORD}" -ge 16 && "$MAX_PASSWORD" =~ ^[[:graph:]]+$ ]] || die 'Use at least 16 printable non-space characters.'
  read -r -s -p 'Repeat password  ' again
  echo
  [[ "$MAX_PASSWORD" == "$again" ]] || die 'Passwords do not match.'
  unset again
  keytool -genkeypair -storetype PKCS12 -keystore "$key" -alias aios-max \
    -storepass:env MAX_PASSWORD -keyalg RSA -keysize 3072 -validity 12000 -dname 'CN=AIOS Max'
fi
chmod 600 "$key"
fingerprint=$(keytool -exportcert -keystore "$key" -alias aios-max -storepass:env MAX_PASSWORD |
  python3 -c 'import sys,hashlib; print(hashlib.sha256(sys.stdin.buffer.read()).hexdigest())')
if [[ -n "$latest" ]]; then
  prior=$(gh release download "$latest" --repo "$repo" -p update.json -O - |
    python3 -c 'import sys,json; print(json.load(sys.stdin)["signingSha256"])')
  [[ "$prior" == "$fingerprint" ]] || die 'This key cannot update the last Max release.'
fi
# Stream the payload to gh. No plaintext secret file, password argument or log.
python3 - "$key" <<'PY' | env -u MAX_PASSWORD gh secret set "$name" --repo "$repo"
import base64, json, os, pathlib, sys
print(json.dumps(dict(keystore=base64.b64encode(pathlib.Path(sys.argv[1]).read_bytes()).decode(),
                      password=os.environ['MAX_PASSWORD']), separators=(',', ':')))
PY
unset MAX_PASSWORD
echo "Saved $name in GitHub Actions for $repo."
echo "Back up $key privately and keep the password separately."
echo "Certificate SHA-256 $fingerprint"
