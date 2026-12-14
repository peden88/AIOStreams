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
