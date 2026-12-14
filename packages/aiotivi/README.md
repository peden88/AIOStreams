# AIOtivi 5.0 alpha

A standalone Kotlin and Jetpack Compose Android TV browsing client. The native launcher, sign-in, profile picker, Home, search and details screens run without a WebView. Requires Android 8 or later. The app has a separate installation, login and release tag from TiVi and Performance. Install subsequent signed APKs over this alpha manually.

## Connect

Use your HTTPS AIOStreams server host or the full Jellyfin API base including any account path. Bare hosts use `/jellyfin`. Sign in with the UUID or alias and password, or approve Quick Connect on another signed-in device. The profile picker provides separate password and PIN fields when both are required. Account settings can disable asking who is watching on launch; restoring a session still validates its token. Only the session is saved encrypted with an Android Keystore key. Sign out to forget it.

## Test on Google TV

1. Confirm the launcher says AIOtivi and that TiVi is still installed. Try a wrong PIN, then select the intended profile.
2. Check Continue watching, Up next and catalogue order. Hold Down and reverse quickly. Move right past the twentieth card and check pagination on a longer shelf.
3. Select a movie before the preview finishes. Press Back and check focus. Search for a series and inspect a later season. Check the episode synopsis with Left and Right.
4. Switch profiles and restart. Check that the previous profile’s shelves and artwork do not appear in the next profile. Disconnect the network and use Settings → Cache → Clear catalogue cache, then reconnect and retry. Cancel profile switching with Back and verify the current profile remains available.
5. Pin and unpin a series; restart, confirm pins persist, and switch profiles to confirm isolation. Verify three landscape cards, season art, watched indicators, and the all-episodes layout.
6. Press Back on Home, or Left on a row’s first card, to open the navigation rail. Check its visibility/order settings, move between settings categories and immediately press Right, then verify the correct pane receives focus. Check Library favourites, poster counts, watched indicators and navigation labels. Verify changes persist after relaunch.
7. Compare cold launch, repeated Home scrolling and selection to the existing TiVi build on the same device and network.

## Scope

This alpha adds direct VOD playback and explicit watch-state/favourite edits. The native rail provides Home, Search, Discover, Activity, Library and Settings; Live TV is explicitly not available. Home has no branded header. Settings mirror the original category structure, with implemented browsing, navigation, account and performance controls stored on this device. Sections for unported features are labelled as unavailable; they do not save nonfunctional options. Library includes server favourites and catalogue rows. Profile tiles use initials until profile artwork is supported. It shows up to 40 search hits and loads episodes in pages of up to 100, with carousel and all-episodes views. Home uses landscape viewing and pinned rows, series-level deduplication, and poster catalogue rows. Title pages display logo, season/episode art, cast and watched metadata when exposed by the server. Pin shows from the title page; pins are stored locally per server/profile (not synced with TiVi or Performance). Pinned cards do not yet expose release countdown or ready counts. The original custom player controls, embedded Tiviate Live TV, other custom rows, CSS, settings sync and the in-app updater are still on the existing apps. No server deployment is needed.

## Development

Build from this directory with JDK 17, Gradle 8.11.1 and Android SDK 35. Run `gradle testDebugUnitTest assembleRelease lintRelease` and `gradle connectedDebugAndroidTest` with a connected emulator. The debug build permits local HTTP only for the loopback test fixture. Release connections require HTTPS.

The `tivi-native` branch starts at TiVi 6dfff774. Check upstream changes against the native client and select compatible commits individually. Review changes to authentication, profile permissions, metadata fields and image URLs against the API tests. The existing TiVi and Performance workflows remain separate.

## Alpha 4 — screen parity and VOD preview

Original reference: test/performance at adfca166. Compared source for Home, title details, seasons/episodes, media cards, version selection, search, Discover and settings; physical TV screenshots from earlier alpha builds remain the visual reference. This is not a pixel-level comparison of every original screen.

| Screen | Native implementation | Remaining gaps |
| --- | --- | --- |
| Home and rail | Unbranded hero, landscape viewing rows, poster shelves and configurable rail; cyan outline focus | Artwork-driven colour presets, original icons/animations, smart rows, premiere badges |
| Search | Search field, type filters and poster grid | Predictive suggestions, history, people, voice and link parsing |
| Discover | Catalogue picker, poster grid, pagination, filters over loaded items | Server-side genre/sort/filter parity and cross-catalog discovery |
| Activity and Library | Existing viewing rows, favourites and catalogue access | Full history/activity management, lists and alternate layouts |
| Title and episodes | Play/resume action, favourite, explicit watched state, long-press episode confirmation, cast, metadata and related titles | Trailer, rating-provider badges, drop/rate, full context menu, cross-season next-up resolution |
| Collection | Paginated child titles | Original collection grid/filtering |
| Versions | Authenticated PlaybackInfo, formatter text, badges, filter, refresh, two-card carousel/list | Advanced quick filters, last-played indicator, notices placement, full formatter badge rules |
| Player | Native Media3 direct HTTPS playback, resume, seek, pause and progress reporting | Custom AIO player UI, custom codecs, subtitles from addons, passthrough, autoplay, failover, required headers, torrent/usenet engines, Live TV |
| Settings | Existing two-pane categories plus version layout, skip length and controls timeout | Unsupported options remain unavailable |
| Login and profiles | Existing secure session restoration, Quick Connect and profile selection | Original artwork, full sign-in visual parity and physical validation |

### Test on a physical TV

- Open a movie, select Play, verify formatted version names, filtering, refresh, list/carousel, and return with Back.
- Start a compatible direct HTTPS version, pause, seek, resume, and return to the version list; verify playback reporting on the server. This first preview does not advertise support for addon-required headers, local torrent/usenet engines or YouTube resolution. Some server-resolved streams may still work. The native player uses the standard Media3 controls, not the original custom UI.
- Verify favourite updates on the server and long-press an episode to confirm watched/unwatched changes.
- Open a related title or collection, navigate back, and verify search/Discover grid focus and pagination. Discover watch-state filters apply to loaded cards only.
- Check settings changes for version layout, seek length and auto-hide. Test against a non-sensitive test title first; real playback and server state changes require physical validation.

## Alpha 5 — playback and TV interface

This pass adds a custom Compose VOD overlay (Media3 remains the engine), green played/red buffered progress, time/ends-at display, focusable transport controls, audio and subtitle track menus, supported server-hosted external text subtitles, and session diagnostics. Required HTTP headers are restricted to the selected HTTPS origin; no server tokens or stream URLs appear in diagnostics. Local torrent, native usenet, mpv, custom audio codecs and advanced passthrough are not ported. Compatibility of individual server-resolved streams remains a physical-device test.

Failover is bounded to three source attempts per selection and retains the position. Autoplay resolves a subsequent numbered episode, rejects known future releases, and starts only a playable version. At the end of a movie or the available episodes, browsing is restored. Last-played source IDs and recent searches are stored per server/profile on this device. Release countdowns come from returned premiere dates; "Airs today" is not a guarantee of stream availability. Long-press on Home, Search or Discover cards opens an action menu. Search suggestions are the first five results from a debounced search, not a separate autocomplete service. Home has artwork fades, row snap, vector rail icons and slide animation. Settings use switches and discrete sliders, with actual playback toggles. Login cards include available profile artwork and numeric PIN input.

### Alpha 5 physical checks

- Confirm cold sign-in, Quick Connect, protected profile selection, and navigation rail/focus restoration.
- Confirm search suggestions, recent searches and clear history, long-press context menu, pinned countdowns, artwork fades and row snapping.
- Test direct VOD and HLS; check the custom progress bar, ends-at time, seek, audio tracks, subtitle tracks, pause and Back. Verify actual session tracking and the last-played version badge.
- Trigger a failed source and verify bounded fallback without endless retries. Check next episode across seasons, known future releases, and the final available episode. Verify all changes in server watch state against actual playback.
- Test the native settings switches and sliders, including failover/auto-next, row snap and control timeout. Profile-local preferences are not synced with the existing apps.
- Full original player/carousel visual parity, subtitle addon variants, Live TV, QR pairing, additional settings sync and release availability counts remain future work.

## Alpha 6 — Nuvio-informed native refinement

Reference reviewed: [NuvioTV dev at 32b3eabe](https://github.com/NuvioMedia/NuvioTV/tree/32b3eabe29e4d49f58d9c75aa5d55b0ff8c8a4db), GPLv3. AIOtivi retains the existing AGPLv3 project and AIOStreams API. The changes below are independently implemented adaptations of general architecture patterns; no Nuvio code, assets, branding, account backend or proprietary playback extensions were imported.

| Reference | AIOtivi adaptation |
| --- | --- |
| [Player runtime initialization](https://github.com/NuvioMedia/NuvioTV/blob/32b3eabe29e4d49f58d9c75aa5d55b0ff8c8a4db/app/src/main/java/com/nuvio/tv/ui/screens/player/PlayerRuntimeControllerInitialization.kt) | Separate, tested buffer policy, stock Media3 load control, device RAM tiers, audio focus, noisy-audio handling, bounded stall recovery |
| [Player screen](https://github.com/NuvioMedia/NuvioTV/blob/32b3eabe29e4d49f58d9c75aa5d55b0ff8c8a4db/app/src/main/java/com/nuvio/tv/ui/screens/player/PlayerScreen.kt) | Layer-aware Back behavior, pause/lifecycle handling, explicit focus and seek-bar controls |
| [Navigation host](https://github.com/NuvioMedia/NuvioTV/blob/32b3eabe29e4d49f58d9c75aa5d55b0ff8c8a4db/app/src/main/java/com/nuvio/tv/ui/navigation/NuvioNavHost.kt) | Restore the selected version or episode instead of resetting navigation to the start |
| [Grid content card](https://github.com/NuvioMedia/NuvioTV/blob/32b3eabe29e4d49f58d9c75aa5d55b0ff8c8a4db/app/src/main/java/com/nuvio/tv/ui/components/GridContentCard.kt) | Dimension-aware artwork requests and cancellable directional prefetch of at most three nearby cards |
| [Pause overlay](https://github.com/NuvioMedia/NuvioTV/blob/32b3eabe29e4d49f58d9c75aa5d55b0ff8c8a4db/app/src/main/java/com/nuvio/tv/ui/screens/player/PauseOverlay.kt) | Optional title/episode synopsis while paused |

The VOD buffer profile offers Fast start, Balanced and Stable with device-based byte targets (32/64/96 MiB). These are allocator targets, not hard total process-memory limits; Media3 may exceed the byte target to meet its minimum buffered time. The default stall threshold is 45 seconds and configurable from 30 to 90 seconds. Next Episode is displayed only after a subsequent episode and compatible version listing are returned. Automatic progression prefers the previous release/service where present; the same version is not guaranteed. Audio/subtitle language (including subtitles off) is saved per server/profile/title. Exact track identity, custom renderers, full Nuvio engine integrations and Live TV remain outside this pass.

Physical checks: long VOD startup, pause/resume, D-pad seek, first Back hides controls and second exits, a failed source and bounded failover, end of final episode, returning to the same version and episode, language persistence, rapid directional browsing, and player buffer settings on the Google TV Streamer. Existing automated regression gates and signing remain unchanged. See PlaybackPolicyTest for buffer, seek and source-ranking coverage.
