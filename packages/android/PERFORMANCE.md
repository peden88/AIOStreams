# AIOStreams Performance (fork distribution)

The `test/performance` branch tracks `Viren070/AIOStreams` main. It has no
FixtureLine dependency. The independent app ID is
`io.github.viren070.aiostreams.performance`. The build flag is
`-Paiostreams.performanceNightly=true`. Never reuse the Combined Nightly signing
key or install an unsigned validation APK over a signed APK.

## TV settings

Settings → Performance contains Quality, Balanced, Performance, Ultra, Adaptive performance
and Custom profiles. The settings are device-local. Catalog lookahead is approximate
because rows vary in height. Background tasks are bounded independently of
foreground requests. Moving focus cancels unneeded queued work. Requests shared
with a foreground consumer continue. Distant rows retain query data and
measured geometry. Turning virtualisation off retains visited rows. Focus
prefetch never fetches stream versions. Adjacent season counts are per direction.

## V4.36–V4.42 • Android TV Home snapshots

Settings → Performance → Home snapshot controls the first page of each
visible Home library catalogue. The default is eight cards. Local storage
must be enabled for Home, and for artwork to keep posters. To compare
against regular paging, turn off snapshots and reopen Home.

- **4.36–4.37** save a server and profile specific first page to IndexedDB
  using the complete catalogue query and size. The saved page includes the
  metadata the catalogue supplied. Missing details can load on focus.
  Posters use the same rendition URL for idle filling and the displayed card.
  Artwork follows the existing URL cache. The 256 MB default budget covers
  snapshot writes within the device cache. Shared and visible artwork can
  also be evicted under the general artwork and device limits.
- **4.38–4.39** pause speculative work while navigating. After 400 ms of
  rest the selected row can refresh. Rightward movement can request another
  page early. Nearby rows use a three-row target each way, subject to the
  rendering margin, focus retention and memory pressure. Virtualisation
  remains configurable.
- **4.40–4.41** hold the follow hero during rapid movement, delay autoplay
  and anchor the current card across catalogue reorders. Idle refresh uses
  six hours by default. Refresh Home snapshots queues a refresh for this
  profile when Home is shown. Expanded rows normally refresh on settled
  focus. Continue Watching, Pinned Shows and Live TV keep their own rules.
- **4.42** bounds disk reads, prioritises missing pages ahead of posters,
  and reports session counters in Performance diagnostics. A zero catalogue
  lookahead disables automatic distant fills. A zero artwork lookahead
  disables idle poster warming. A missing or evicted page can still fetch
  in the foreground. Interrupted updates leave the last valid copy in place.

### Streamer 4K checks

1. Leave Home idle online for the initial fill. Check pending jobs, then
   close and reopen without clearing data. Check restored rows and both
   WebView timings. These counters cover the current app session.
2. Capture 60 seconds of browsing. Hold Down, reverse to Up, rest on a row,
   then hold Right past card eight and return. Compare both p95 readings
   with snapshots disabled. Watch for blank posters, stale audio and focus
   jumps. Confirm that opening a title immediately still works.
3. Check offline restoration after a successful fill. Reconnect and request
   a refresh. Switch profiles, hide a title, and verify the next launch.
   Test clearing Home separately from clearing artwork.

## V4.30–V4.35 Android TV

The version numbers below identify development passes. Signed updates use
the Performance workflow's numeric build code.

| Pass | Behaviour | Device check |
| --- | --- | --- |
| 4.30 | The follow hero skips unchanged detail renders. Moving focus interrupts previews. Android reuses the existing native engine when the engine choice stays the same. | Hold Right through a row, reverse, move down, then stop. Only the resting title should play. Move into the menu before the delay expires and check for stray audio. |
| 4.31 | Player → Streaming on this device → Keep on disk is optional for local torrent and Usenet playback. The default is zero and the maximum is 1 GB. The cache is local to the device. ExoPlayer can resume with a full decoder buffer. Parallel standby can prioritise a fallback with a declared bitrate at least 25% lower. | Check cache usage after replaying a local stream, clear it, and verify normal direct VOD and Live TV playback. Compare startup and recovery under a throttled connection. |
| 4.32 | Settings matches words across a heading and a row. Discover groups filters once, pages long lists of filters behind More, and merges results from over four catalogues in a worker with a synchronous fallback. | Search Settings, clear the query and verify D-pad focus. Expand Across catalogues, switch filters during loading and check for stale results. |
| 4.33 | Series context menus offer Drop show and Undrop show where supported. The unified track list removes duplicate details. Seeking can display time and chapter text while the picture loads. | Drop and restore a test show. Verify forced and SDH tracks remain selectable and try seeking without thumbnail data. |
| 4.34 | Browsing → Home can disable publishing Continue Watching to Android TV. Launcher support varies. Player → Controls can remember picture fit for up to 250 movies or series per profile on this device. This is off by default. | Toggle launcher publication and check hidden titles. Set Crop, reopen the same series, then switch movies and profiles. |
| 4.35 | A successful Home request can beat a slow disk read. A failed request still permits saved data. The diagnostics page shows WebView startup milestones and per-direction frame timings. | Compare cold, warm and offline startup with the same profile. Run a 60-second browsing capture with held horizontal and vertical presses. |

Startup timings begin at WebView navigation and exclude Android process launch.
Home data readiness measures the first frame satisfying the Home data condition.
It does not guarantee that every poster has decoded. Scroll p95 is the 95th
percentile frame interval in milliseconds during each direction's glide windows.
An empty sample displays a dash. Compare the same device, refresh rate, profile
and catalogue order. The exported JSON includes sample counts.

## V4.28 Android TV browsing audit

| Area | What changed | What to check on the TV |
| --- | --- | --- |
| Vertical scrolling | Home can scroll inside a panel while the window stays still. Each scroller now determines its own lookahead direction and shares measurements within a frame. | Hold Down, reverse to Up and move Right immediately. Look for blanks or focus moving to a different row. |
| Horizontal scrolling | Focus moves reuse the card list. Loading rows defer their listeners and scroll restoration until cards arrive. Saved positions have a 512-row limit. | Scroll deep into a long row, open a title, press Back, then leave and revisit the row. Check the selected card and horizontal position. |
| Profile data | Cards share one snapshot and sync listener per profile for pinned shows, release offsets and smart rows. Hidden pages pause periodic shelf refreshes. | Pin or unpin on another device, change profiles and return. Check both badges and release dates. |
| Artwork and requests | The queue indexes duplicate requests and maintains priority order. Visible cards can promote pending artwork. Cards share a size observer. | Scroll across uncached artwork and stop on a card. Check that the focused image resolves and the queue drains. |
| Title readiness | Selecting a title starts its metadata immediately. A known season can load alongside the season list. Episode artwork targets up to six thumbnails near the opening episode. | Open a movie immediately after focus, then a partially watched series well into a long season. Check the synopsis, selected season and episode images. |

### Comparing settings on a Google TV Streamer 4K

1. Keep the same profile, catalogue, server and network. Take a 60-second
   capture in Settings → Performance with your current settings. Repeat the
   same route with warm caches. Compare cold and warm runs separately.
2. Try **Adaptive performance** first, keeping the rendering mode fixed. Compare
   **Adaptive compositor** separately. Test Ultra only if memory stays healthy
   and the extra lookahead helps when opening titles.
3. Compare `slowFrameShare` and the p95 values for `focusToFrame`,
   `titleToFrame` and `episodesToFrame`. Check sample counts and failures.
   Title timing now waits for full details. Older captures could count a
   placeholder as a completed title, so compare presets on the same build.
4. If scrolling is smooth but title times remain high, compare the separate
   title, season and episode request times before increasing concurrency.
   A slow server response and slow rendering need different fixes.

The update preserves existing performance settings. These checks require
the physical TV. Local queue and storage tests measure CPU work in isolation.

## V4.29 / V4.30 — startup and rendering pass

Android TV reuses the existing profile-scoped IndexedDB cache. The saved
unlocked profile can initiate three one-shot reads (views, resume, unadjusted
next-up) before Home mounts. Reads expire after ten seconds, use normal cache
preferences and freshness checks, and are discarded on sign-out/cache clear.
Release-offset queries retain their own exact keys. Core Home answers persist
after one second instead of ten; large catalogue pages keep the original quiet
period. The authentication refresh and profile picker remain unchanged.

The first automatic update request yields for three seconds; changing the
update channel still checks immediately. The hero shows a usable cached title
while other sources load, reuses stable catalogue selection arrays and delays
trailer startup during directional input or catalogue motion. Artwork workers
avoid redundant queue sorts when neither scroll nor priority changed. Android
TV keeps at most 256 artwork-origin read records and retries blocked origins
after a two-minute cooldown.

Physical checks: cold start twice with cached Home enabled; compare to a cleared
Home cache. Open another profile/server, sign out, check PIN entry, release
offsets, offline/reconnect, cache disable/clear and rapid navigation during a
hero trailer's rest period. Verify manual and automatic update checks, playback
and artwork after a temporary host failure. No server or settings schema
changes. Full Home snapshot duplication, trailer engine reuse and worker
migration of arbitrary catalogue transformations are not included in this pass.

## V4.30 — physical-test follow-up

The first V4.29/V4.30 build passed nine of thirteen device checks. Cold startup,
rapid vertical/horizontal scrolling and trailer behaviour during navigation
failed. This pass targets those four checks without changing the successful
profile, sync, settings or playback paths.

Android TV shelves and page glides now use one compositor layer per scroller
instead of three. Rapid moves cancel the previous animation, retain bounded
remaining displacement, and settle in 110 ms (180 ms for an isolated move).
Inactive shelves no longer request permanent compositor promotion. Ordinary
artwork publication is limited to one job per frame during motion; urgent
artwork remains prioritised. Entrance fades are skipped during motion.
Catalogue rows remember actual focus immediately but debounce speculative
warmup targets by 120 ms. Hero navigation interrupts active/preparing trailers
and restarts the rest interval; a completed trailer is not restarted on
directional input alone.

Initial speculative requests wait 1.5 seconds on packaged Android TV; normal
foreground queries and playback remain immediate. Startup/profile transition
animations are removed on that host. Export performance diagnostics now
includes webviewHomeFirstFrameMs and webviewHomeDataFrameMs, measured from the
WebView navigation time origin (not Android launcher-to-app latency). Null
means a milestone was not reached. Compare identical cold/warm launches and
the same 60-second browsing route; retain the same preset and compositor mode.

No custom server, schema, playback engine, signing or native AIOtivi changes.
Trailer player reuse and general catalogue worker migration remain deferred
because these change ownership and cancellation of media or data work.
Physical testing is required to establish the size of improvements.

## Release configuration

The Performance Android workflow on the fork's main branch checks for upstream
main changes against `test/performance`. Tests, typechecks, standalone assembly, Android
assembly, APK identity, ABI and certificate verification must pass before the
update feed advances. Conflicts fail closed. Versioned prereleases are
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

## Performance V3 — Low-latency browsing

V3 preserves the V2 device settings, signed identity, update channel and branch.
The new options in Settings → Performance → Low-latency browsing are on by
default (except Adaptive frame pressure, which is opt-in). Settings are TV-only.

- Fast directional navigation uses a same-row shortcut for single-focus-target
  cards, a short-lived mutation-invalidated candidate index, and per-move
  geometry memoisation. Complex controls still use the existing focus engine.
- Compact long rows collapse runs of empty slides into measured-width spacers.
  The logical index, selected card and scroll restoration are retained. Rows
  with detected nonuniform widths, custom gaps or margins use the original
  placeholders. Large grids and lists keep a smaller near-screen content
  window, retaining focused cells. Custom CSS may require disabling compaction.
- Progressive titles prioritise the primary panel and episode data, delaying
  secondary content, trailer and optional version prefetch by 120 ms.
- Predictive title prefetch follows the focused catalog direction, is
  bounded by the existing resource queue, and never asks for stream versions.
  Adaptive mode raises focus dwell during rapid navigation.
- Metadata freshness is adjustable (0 restores the original 30-second policy).
  Seasons are capped at 30 minutes, episodes at 15 minutes, and Next Up stays
  at 30 seconds. Watch-state invalidation is unchanged. Persisted results still
  revalidate on first load, to protect against changes made on other devices.
- Artwork workers start one at a time on TV, reuse completed renditions, share
  identical in-flight network reads within a worker and throttle on pressure.
  Adaptive adjusts worker count, artwork resolution and speculation based on
  recent frame intervals during navigation. Existing memory/playback limits
  still take precedence. The native player lifecycle and video resolution
  are unchanged.
- Capture exports bounded aggregate focus-to-frame, title/episode-to-frame,
  cached first-render and long-task measurements where supported by WebView.
  These are diagnostic timing proxies, not proof of physical display latency.

Regression checks: run the web tests, web typecheck and standalone build
before publishing. On a TV test held arrows in a row of 100+ titles (including
RTL/custom CSS), select a title, change seasons, back to the previous card,
switch profiles and toggle compact rows, use context menus and Live TV, and
verify an in-app update from V2. Use the 60-second capture to compare like for
like; no target device frame-rate claim is made by the build.

## Performance V4 — Continue Watching

V4 is a targeted Home-screen pass and preserves V1–V3, the signed package,
update channel and existing playback settings. No server upgrade is required.

- Returning to the Android app or revealing the WebView refreshes the current
  profile's watch state through the existing debounced invalidation. It is
  deferred while a player is active and keeps stream-version caches intact.
- Continue Watching retains the last settled cards during background fetches,
  then replaces them with the new result, including a legitimately empty row.
- TV focus and return navigation identify a series or movie rather than its
  current row index or episode, so watching an episode and returning to a
  reordered row keeps the title selected.
- Duplicate movie/series entries match exact IDs, shared episode IDs or
  explicit provider IDs; conflicting provider IDs veto weaker matches. The
  resumable card takes priority over a matching Next Up card. Unknown aliases
  are not merged by title text. A separate Next Up row keeps its old behaviour.
- Settings → Browsing → Home → Show premieres in Continue Watching is off by
  default. It appends up to 12 unwatched first episodes aired within seven days
  from followed/watchlisted series (library series on stock Jellyfin), labelled
  Premiere. Existing resume and Next Up entries take priority.
- Continue watching card action offers Automatic (unchanged default), Resume
  playback (remembered version or a playable fallback), Open versions and Open
  title page. Both options are profile settings, not global player overrides.

On TV, verify a refresh after changing watch state from another device; return
from a partially played or completed episode and confirm the selected title
moves without losing focus; change profiles and verify no retained cards leak;
try all four actions, including a title with multiple versions and no available
version; toggle premieres and verify only recently aired unwatched first
episodes appear. Verify the existing performance controls and in-app update.

V4 focus follow-up: when a Continue Watching refresh changes card order, the
D-pad's remembered reverse move and candidate index are invalidated, including
while Home is hidden behind playback. The retained title's new neighbours are
mounted before the virtual row's scroll window catches up. Retest left/right
immediately after an episode moves to the front, and then reverse direction;
focus must follow the new row order rather than the old adjacent cards.

## Performance V4.2 — Dedicated Premieres row

Settings → Browsing → Home → Premiere placement now offers Disabled,
Continue Watching, or Dedicated row. Existing profiles keep the old enable
flag's meaning until they explicitly choose a placement. The visibility window
(7/14/30/60 days), new series/returning seasons/both, card action, maximum titles
(12/24/48) and optional upcoming episodes are profile-specific. The default card
action inherits Continue Watching; upcoming/virtual cards open title details.

The client uses the existing dated episode calendar API, without a new server
endpoint or metadata provider. AIO's server limits the calendar to followed
series (up to 60 recently watched and 100 additional favourites on the current
server implementation). The app reads up to four 500-episode pages per date
range, and at most two batches of 100 series IDs. New premieres require an
unwatched, favourited series on AIO; returning premieres can also come from
recently watched shows. An older unstarted episode in Next Up or any resume
point for that show blocks promotion. An exact, unstarted Next Up premiere can
be promoted instead of duplicated; the same episode is also hidden from the
ordinary Upcoming row. Recent aired premieres come first, then imminent future
ones, which reserve up to approximately one third of available slots. The Home
calendar revalidates on foreground/watch-state changes and periodically while
Home is shown. The V4.1 stable focus logic applies to both rows, including a
premiere moving into Continue Watching during playback.

Device checks: choose Dedicated row, vary each setting, test a new title and a
returning season, an upcoming virtual episode, and play/resume a premiere to
confirm it moves to Continue Watching and navigation uses its new neighbours.
