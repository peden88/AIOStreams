# AIOStreams Performance (fork distribution)

This branch is based exclusively on peden88/AIOStreams test/all-prs. It has no
FixtureLine dependency. The independent app ID is
`io.github.viren070.aiostreams.performance`; the build flag is
`-Paiostreams.performanceNightly=true`. Never reuse the Combined Nightly signing
key or install an unsigned validation APK over a signed APK.

## TV settings

Settings → Performance contains Quality, Balanced (default), Performance and
Custom profiles. The settings are device-local. Catalog lookahead is approximate
because rows vary in height. Background tasks are bounded independently of
foreground requests; moving focus cancels queued speculation, not a request
already shared with a foreground consumer. Distant rows retain query data and
measured geometry. Turning virtualisation off retains visited rows. Focus
prefetch never fetches stream versions. Adjacent season counts are per direction.

## Release configuration

The Performance Android workflow on main merges only test/all-prs into a temporary
candidate from test/performance. Tests, typechecks, standalone assembly, Android
assembly, APK identity, ABI and certificate verification must pass before the
branch or update feed advances. Conflicts fail closed. Versioned prereleases are
retained for existing downloads. The rolling release android-performance carries
only update.json, pointing to versioned APK assets. GitHub Actions scheduling can
be delayed. Automatic installation requires Android's install-apps permission
and may require system confirmation; foreground playback should not be interrupted.

Create a private signing key once, keep an offline backup and never commit it.
With GitHub CLI authenticated for the fork and Java keytool installed, run the
following in a trusted terminal (not in the repository):

```bash
set -eu
umask 077
dir="$HOME/.aiostreams-performance-signing"
mkdir -p "$dir"
chmod 700 "$dir"
if [ -e "$dir/performance.p12" ] || [ -e "$dir/password" ]; then
  echo "Signing files already exist. Do not regenerate the signing key." >&2
  exit 1
fi
openssl rand -hex 32 | tr -d '\n' > "$dir/password"
keytool -genkeypair -keystore "$dir/performance.p12" -storetype PKCS12 \
  -alias performance -keyalg RSA -keysize 3072 -validity 10000 \
  -dname "CN=AIOStreams Performance" -storepass:file "$dir/password" \
  -keypass:file "$dir/password"
base64 < "$dir/performance.p12" | tr -d '\n' | gh secret set PERFORMANCE_ANDROID_KEYSTORE_BASE64 -R peden88/AIOStreams
gh secret set PERFORMANCE_ANDROID_KEYSTORE_PASSWORD -R peden88/AIOStreams < "$dir/password"
printf %s performance | gh secret set PERFORMANCE_ANDROID_KEY_ALIAS -R peden88/AIOStreams
gh secret set PERFORMANCE_ANDROID_KEY_PASSWORD -R peden88/AIOStreams < "$dir/password"
gh workflow run performance-nightly.yml -R peden88/AIOStreams --ref main
```

If an upload fails, reuse the existing key/password files and rerun only the
secret upload and dispatch commands. Do not create a replacement key.

## Validation and rollback

Use workflow dispatch with validate_only for an unsigned build with no changes to
the branch or releases. Use force_build to retry. For rollback, select a previous
performance-<versionCode> release tag via rollback_tag; it is rebuilt under a
higher version code, retaining the integration branch. Scheduled publishing pauses
until resume_updates is selected. Do not change the signing key.

On a physical TV, test fast up/down/right navigation, back to the previously
focused title and horizontal scroll position, empty/error rows, large catalogs,
changing seasons quickly, changing the profile and overrides, streaming/playback,
network loss/recovery, and updating from one signed version to the next. Compare
cold and warm startup, time from selecting a title to details, episode list
latency and memory use under each profile on the same device/server. These
device measurements are not established by unit tests or a production web build.

## Performance V2

Select **Settings → Performance → Profile → Ultra** on a more capable Android TV.
The original presets and stored custom values remain available. Ultra requests
10 approximate rows ahead, 16 artwork items per row, six background tasks,
150 ms focus dwell, three adjacent seasons per direction, and 96 MB each for
the processed-artwork and saved-image URL retention caches. These are retention
budgets, not an app-wide memory cap: displayed/decoded images also use memory.

The Android host supplies available/total system memory, the system threshold
and low-memory flag. The web client polls every 10 seconds while visible,
temporarily lowers effective limits on pressure, and waits for two healthy
samples before restoring full limits. New speculative work pauses during
playback; work already running may finish. Foreground requests remain independent.

For a comparison, start a 60-second browsing capture in Performance diagnostics,
leave Settings, browse and open titles/seasons, then return and export the JSON.
The report stores aggregate request-function timings and frame intervals, not
titles, credentials, URLs or query keys. It is not a hardware GPU benchmark
or an end-to-end title render measurement. Compare warm and cold browsing
separately, on the same device and account. Keep vertical virtualisation
enabled unless specifically testing it. Re-run Settings and VOD/Live TV
navigation tests after each update.
