# AIOStreams Tivi

This fork distribution embeds [Tiviate 0.9.0](https://github.com/Amitk2108/tiviate/tree/594ab916ada79d17cce0952a1a7a64304b30dfb1) by Amit Kumar and contributors as an internal Android activity. It installs alongside Performance as `io.github.viren070.aiostreams.tivi`. Both use the fork's signing certificate. Their data, Android identities and update manifests are separate.

## Pass 1 · Distribution

The build lives in [Tivi Android](https://github.com/peden88/AIOStreams/actions/workflows/tivi-android.yml) on the default branch. A push to `tivi` calls the workflow directly. Successful Performance runs and a six-hour schedule also check for changes. The job merges `test/performance` into a temporary checkout, compiles both projects, checks the regression suites and verifies all three signed APKs. Only then can it fast-forward `tivi` and publish a versioned prerelease and the `android-tivi` update manifest. A conflict needs resolving on `tivi`. A concurrent edit stops publication. No step pushes back to Performance.

## Pass 2 · Native Live TV

Open **Live TV** or **All channels** to add a playlist to Tiviate once. The native player, guide, search, groups, reminders and recordings use Tiviate's own local data. Treat native playlists and profiles as device-wide, independent of the signed-in AIOStreams profile. Set up Tiviate's own parental controls on a shared device. No AIOStreams account credentials are passed to the native guide.

Under **Settings → Browsing**, switch off **Use Tiviate for Live TV** to make the AIOStreams guide the default, or open the alternate guide once with the button below it. The AIOStreams guide requires a server lineup. Existing Home channel cards, server search, favourites and channel-specific links keep their original AIOStreams player, including its two-screen controls. The native player has its own controls. Finish Tiviate with Back or its exit option to return to the previous AIOStreams page.

The build adapts only the pinned copy. It keeps a single launcher, removes the separate boot receiver, overlay permission, home-screen publisher and launcher icon picker, and disables the standalone updater and developer report relay. The host owns the updater. The integration includes the original GPLv3 licence, NOTICE and privacy document as assets. The AIOStreams source remains under AGPLv3. See both projects' licence files and the two corresponding source archives on every versioned Tivi release.

## M3U playback

After upgrading, select **Settings → Playlists → Update now** inside Tiviate to re-read relative links and playlist directives. Existing channel URLs with inline user-agent, referrer and origin options are also handled when opening the channel. The player keeps the device playlist and credentials in place.

For regular live HTTP playback, the first response is checked for HLS, DASH, MPEG-TS or a web page. A mismatched format can reopen the same address once using the detected media type. After three seconds the preview and full-screen player show a short status. A stalled tune with no playable data can retry through Android's HTTP client. The status excludes stream addresses and request headers.

The integration under `playback/` applies only to the pinned source in the disposable checkout. Publishing the core module also runs its tests. For a device check, refresh an M3U list, tune from the preview, switch to full screen, change channel while buffering, then exit to AIOStreams. Confirm a provider refusal is reported and a subsequent working channel plays without a stale status.

## Reproducing the native integration

Use a clean, disposable checkout in a sibling directory. The preparation script verifies its Git commit before editing it. Start at the AIOStreams repository root with Android SDK 36, Build Tools 35.0.0 and JDK 17.

```bash
pin=$(python3 packages/android/tivi/prepare.py --pin)
git clone https://github.com/Amitk2108/tiviate.git ../guide
git -C ../guide checkout --detach "$pin"
python3 packages/android/tivi/prepare.py ../guide
(cd ../guide && bash gradlew --no-daemon :core:publish :app:publish)
```

Switch to JDK 21 and follow the Android prerequisites from the fork's Tivi workflow, including the SDK, NDK, Rust targets and standalone web build. To assemble locally without the distribution key, run the following from the repository root.

```bash
repo="$(cd ../guide/embedded-repo && pwd)"
cd packages/android
./gradlew --no-configuration-cache :app:assembleRelease \
  -Paiostreams.tiviNightly=true "-Paiostreams.tiviRepo=$repo"
```

## On-device acceptance

- Install alongside Performance and check the Tivi label and update channel.
- Open Live TV without a configured AIOStreams lineup. Back out of setup and re-enter it.
- Add the playlist. Check the guide, programme details, channel changes, audio and fullscreen Back. Confirm exit releases the provider connection.
- Start a docked AIOStreams channel, open Tiviate and check for duplicate audio or picture-in-picture.
- With server channels available, open the original guide once. Change the default, restart, verify both choices and test existing two-screen playback.
- Set Live TV as the start page. Exit the guide and check it stays closed. Return to VOD and verify resume.

## Live playback comparison (experimental)

For a baseline, force-stop the Performance and Tivi apps (do not clear their data), then open Tivi and test the original AIOStreams guide before entering Tiviate. In the original guide, attempt one live channel and stop playback. A failed attempt can still supply a source for the comparison, but is not a known-working reference. Within five minutes, open Tiviate, highlight the **same channel**, long-press OK and choose **Compare live playback engines**. This is an isolated diagnostic activity, not a replacement of the regular Tiviate player. It uses the imported URL with its effective headers, or the most recent original-guide live load request (choose Switch source; the user must verify it is the same channel). The last attempted source is process-local and expires after five minutes; capture does not prove successful playback. On exiting the embedded guide, its playback resources are stopped and released before the host resumes. No credentials or complete URLs appear on the diagnostic screen or in the handoff Intent.

Run **AIO Exo**, **Tiviate**, and optionally **AIO mpv** with each source. Stop one test before starting another. **Network** opens a bounded standalone GET and reports DNS/address family, TCP/TLS, HTTP response, redirects and first payload bytes, then closes; it does not fetch HLS child segments. The probe is not the engine's own HTTP transaction. Compare exact URL/origin/header equality (not values). Back returns to the guide. The test is HTTP(S) live only, excludes DRM and kids profiles, and respects Tiviate's PIN. Normal playback and VOD are unchanged.

### Shared redirect diagnostics

In either APK: attempt the same live channel using the original guide with ExoPlayer, stop playback, then open App settings → Troubleshooting → Live network diagnostics within five minutes. Playback trace observes actual Exo HTTP opens and first bytes; standalone Default, IPv4 entry, IPv6 preferred and Long timeout probes show destination origins, IP/port, DNS, connection, TLS, redirect and first read. No URL paths, queries or header values are shown. IPv4/IPv6 modes affect DNS ordering for the entry hostname only (including redirects back to it); IPv6 preferred permits IPv4 fallback. The Tiviate comparison's Network button opens the same tool for its selected source. No playback routing changes are made. Stop other playback before probing.

## AIOStreams Hybrid distribution

The Hybrid Android workflow uses the same pinned guide, UI and playback patches and native tests. Its package ID remains `io.github.viren070.aiostreams.hybrid` and its updater uses the existing `android-hybrid` feed. The guide stores playlists separately within the Hybrid app's private storage; settings from a separately installed Tivi APK are not implicitly transferred. For a local Hybrid release, substitute `-Paiostreams.hybridNightly=true` for `-Paiostreams.tiviNightly=true` in the assembly command and retain `-Paiostreams.tiviRepo=$repo`. The Hybrid visual-only debug workflow does not embed the guide when no local repository is provided. Production builds always require the compiled guide and include both corresponding source archives.
