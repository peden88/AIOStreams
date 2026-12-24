# AIOS Max 1.2 factory policy

The Max native bridge records a fresh-install cohort once. Existing Max installations keep their previous implicit and explicit defaults. The original preference codecs and shared Jellyfin profile format remain unchanged. For fresh installs, explicit device, migrated, inherited and profile values win over the Max defaults. An explicit choice of the original synced default can still be encoded using the existing built-in sentinel.

The policy changes only values that differ from the standard defaults. Values already matching the approved configuration, dynamic fallbacks (HDR subtitle brightness, automatic passthrough, streaming/cache sizes, hardware output, download location), and unchanged empty lists/configurations retain their source implementation.

English is encoded as en, artwork disabled as none, booleans as the existing flag wire representation and numeric device options as numbers. Auto-hide is TV-only; minimise is used only on non-TV devices when the native bridge advertises miniPlayer. The existing TV layout explicitly disallows minimisation. The renderer defaults to native on fresh Max installs, retaining the existing native crash fallback. No mpv configuration, credentials or hardware outputs are seeded.

The approved server audio/subtitle language and track defaults cannot safely be imposed on existing shared Jellyfin users by an APK. Existing server preferences are preserved automatically. Android app settings now provide an explicit, confirmed account-defaults action; it applies the requested playback profile values only after the user chooses it, uses the single-language fallback on older servers, and cannot be used on locked profiles. Max's automatic app sync starts enabled with all categories for fresh installs; the existing sync protocol requires an explicit publish for an empty remote, and existing remote settings take precedence. Update-channel and Max auto-install keys are excluded from cross-app synchronisation.

The Max signing key, package ID, updater, publication guard and workflows are unchanged. This is a validation commit, not a publication request.

## AIOS Max 1.3 settings mode

The Android app settings contain a local Simple/Advanced selector. It is always visible in both modes, cannot be synced from another device and defaults to Simple. About is removed only for Max; its telemetry control moves to Advanced Android app settings. Advanced-only controls are not rendered, including in search. Downloads, Cache and Shortcuts are Advanced-only sections. Existing platform checks remain in place. The settings toggle does not rewrite user preferences. The new labels are marked for Lingui extraction; translations require the normal localization workflow. Additional Simple browsing and picture controls surface registered home density, library layout, recommendations, watched visibility, Continue Watching action, poster indicators, picture fit and remaining time. Some registry entries are available via runtime menus or not connected to a supported settings control and are not newly surfaced by this pass.

## AIOS Max 1.3.1

The About tab remains excluded for Max in all settings layouts and search. Donation controls and their modal are not rendered in Max Settings. Android app settings contain a confirmed restore action in both Simple and Advanced modes. It applies the registered preference codecs and platform-aware Max defaults to this device and its signed-in profile, even on older installations. Account sign-in, library/history, connection credentials and App Sync setup are not cleared. Shared account playback defaults retain their separately confirmed action. The existing renderer handoff restores the native renderer where available.
