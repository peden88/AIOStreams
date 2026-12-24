# AIOS Max 1.2 factory policy

The Max native bridge records a fresh-install cohort once. Existing Max installations keep their previous implicit and explicit defaults. The original preference codecs and shared Jellyfin profile format remain unchanged. For fresh installs, explicit device, migrated, inherited and profile values win over the Max defaults. An explicit choice of the original synced default can still be encoded using the existing built-in sentinel.

The policy changes only values that differ from the standard defaults. Values already matching the approved configuration, dynamic fallbacks (HDR subtitle brightness, automatic passthrough, streaming/cache sizes, hardware output, download location), and unchanged empty lists/configurations retain their source implementation.

English is encoded as en, artwork disabled as none, booleans as the existing flag wire representation and numeric device options as numbers. Auto-hide is TV-only; minimise is used only on non-TV devices when the native bridge advertises miniPlayer. The existing TV layout explicitly disallows minimisation. The renderer defaults to native on fresh Max installs, retaining the existing native crash fallback. No mpv configuration, credentials or hardware outputs are seeded.

The approved server audio/subtitle language and track defaults cannot safely be imposed on existing shared Jellyfin users by an APK. Existing server preferences are preserved; an explicit profile provisioning flow is needed for new accounts. Max's automatic app sync starts enabled with all categories for fresh installs; the existing sync protocol requires an explicit publish for an empty remote, and existing remote settings take precedence. Update-channel and Max auto-install keys are excluded from cross-app synchronisation.

The Max signing key, package ID, updater, publication guard and workflows are unchanged. This is a validation commit, not a publication request.
