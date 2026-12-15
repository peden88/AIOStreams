# Hybrid Android: consolidation audit (2026-12-15)

## Known-good baseline

- Branch: AIOS_hybrid; source 4962d0d98ec597e33114af967b08aab5d5b53ec1.
- Signed Android baseline run 49630874327 succeeded. The separate visual comparison run 49630874280 was cancelled; do not treat it as a pass.
- Source rollback: rollback/AIOS_hybrid-pre-consolidation-20261215. Earlier pre-Tiviate rollback remains separate.
- Keep the Hybrid package, signing certificate and android-hybrid feed. A rollback for installed devices must be rebuilt with a new, higher Android versionCode rather than assuming an old APK can be installed over a newer version.
- Changes are app-only; no server or API migration, no upstream branch merges.

## Renderer ownership and handoff

The WebView remains authoritative for sessions, settings, watch state, query cache, navigation and playback selection. Native Home owns only a bounded display window and remote input. The embedded Tiviate activity owns its own local playlists and its decoder lifecycle; opening it does not implicitly copy playlist data from a separately installed Tivi APK. Its pinned source and playback patches are unchanged.

The consolidation establishes a guide-open/closed bridge event, blocks native Home restoration and speculative queue work during IPTV, preserves the existing release-before-return playback patch, resynchronises Native Home after app resume, and falls back to the standard Home if the native opening handshake fails. Late request-specific row messages cannot target a replacement dialog. Quick-browse cancellation clears pending selection. The animation indicator is removed on route/dialog readiness or its bounded timeout and its animation is cancelled.

## Performance and parity

- Reuse the standard profile-scoped query keys and snapshot store. The four-row native foreground window stays bounded. Offscreen library rows can warm metadata through the serial idle queue, without creating native cards; cold rows and explicitly invalidated first pages only. Expanded rows are never speculatively replaced. Artwork decoding is still demand-driven. Resource limits, cache settings and existing idle gates remain authoritative.
- Native D-pad movement notifies the existing Home idle and compositor schedulers at most once per 100ms. Cached row refresh waits for focus to settle; explicit pagination remains responsive.
- Incremental RecyclerView changes preserve unaffected tiles; identical artwork identities do not reload on badge/progress changes. Landscape and portrait decode dimensions differ. Native surface cleanup is idempotent and disposes pending hero jobs, child dialogs, scroll animations and visible/recycled artwork. Scope changes clear anchors and warm snapshots; retained focus positions are bounded.
- Restore Upcoming and server Live TV rows in the configured Home order. Local Tiviate channels remain inside Tiviate; server channel cards keep the original AIOStreams player and channel lineup. Native Live TV menu follows the same placement/availability policy as standard navigation.
- Native long-press pin/unpin and move-to-front use the existing profile store. Pinned versions target the currently ready episode; unavailable episodes do not open a speculative picker. Preserve the Home shelf when visiting compact native pages.

## Remaining limits / verification

- Full parity is not claimed. Compact native search/discover/title pages intentionally remain simplified; standard routes retain filters, full details and context menus. Native pinned return-to-first-after-catch-up logic, next-episode watched actions, complete server-channel logo treatment, native profile-switch menu parity and catalogue landscape-shape parity require follow-up verification/implementation.
- Offscreen snapshot warming covers library metadata, not every personalised row or predecoded poster. Native image disk cache is separate from WebView artwork; do not merge caches without analysing authentication, keys and invalidation.
- No change to stable M3U/Xtream transport, Tiviate player engine or credentials. Physical provider tests are mandatory; a signed build is not proof of stream playback.
- Native visual CI now runs when relevant UI changes, with superseded runs cancelled. It uses synthetic data and a debug-only build without Tiviate; it is not an IPTV test.

## Physical acceptance (Google TV Streamer 4K)

1. Update over the baseline without data loss. Confirm Hybrid package and updater.
2. Cold and warm launch; navigate rapidly through all rows. Verify no reload flicker on countdown/watch-state updates.
3. Switch Home -> standard Settings/Search/Details -> Home, including repeated Back; confirm exact last shelf/card when appropriate. Test compact native Search/Discover and return.
4. Open a versions picker, cancel, resume, finish playback and return. Confirm native Home never overlays the player or picker.
5. Native Home and standard Home -> Tiviate -> Back; repeat rapidly and after standby. Verify no double activity, duplicate audio or stalled native window.
6. Tiviate M3U and Xtream: cold tune, channel switching, preview/fullscreen, errors and recovery, exit/re-enter. Verify provider connection released. Test original AIOStreams guide and server channel cards separately.
7. Native Upcoming, Live TV, pinned rows and watch-state indicators; hide/reorder rows, pin/unpin and choose versions; compare with standard.
8. Test snapshot counts, manual refresh, profile switching, offline recovery, cache disabled and large catalogues. Check no cross-profile artwork/metadata leakage.
9. Compare cold/warm Home readiness, D-pad frame pacing, memory pressure and provider handoff using existing diagnostics. Report measured results, not estimated performance gains.
