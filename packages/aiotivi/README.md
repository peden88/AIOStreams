# AIOtivi 5.0 alpha

A standalone Kotlin and Jetpack Compose Android TV browsing client. The native launcher, sign-in, profile picker, Home, search and details screens run without a WebView. Requires Android 8 or later. The app has a separate installation, login and release tag from TiVi and Performance. Install subsequent signed APKs over this alpha manually.

## Connect

Use your HTTPS AIOStreams server host or the full Jellyfin API base including any account path. Bare hosts use `/jellyfin`. Sign in with the UUID or alias and password, or approve Quick Connect on another signed-in device. For profiles requiring both, enter the password followed by a slash and the PIN. Only the session is saved encrypted with an Android Keystore key. Sign out to forget it.

## Test on Google TV

1. Confirm the launcher says AIOtivi and that TiVi is still installed. Try a wrong PIN, then select the intended profile.
2. Check Continue watching, Up next and catalogue order. Hold Down and reverse quickly. Move right past the twentieth card and check pagination on a longer shelf.
3. Select a movie before the preview finishes. Press Back and check focus. Search for a series and inspect a later season. Check the episode synopsis with Left and Right.
4. Switch profiles and restart. Check that the previous profile’s shelves and artwork do not appear in the next profile. Disconnect the network and try Refresh, then reconnect and retry.
5. Compare cold launch, repeated Home scrolling and selection to the existing TiVi build on the same device and network.

## Scope

This first preview is read-only for media. It shows up to 40 search hits and the first 100 episodes per season. Playback, embedded Tiviate Live TV, custom rows, CSS, settings sync and the in-app updater are still on the existing apps. No server deployment is needed.

## Development

Build from this directory with JDK 17, Gradle 8.11.1 and Android SDK 35. Run `gradle testDebugUnitTest assembleRelease lintRelease` and `gradle connectedDebugAndroidTest` with a connected emulator. The debug build permits local HTTP only for the loopback test fixture. Release connections require HTTPS.

The `tivi-native` branch starts at TiVi 6dfff774. Check upstream changes against the native client and select compatible commits individually. Review changes to authentication, profile permissions, metadata fields and image URLs against the API tests. The existing TiVi and Performance workflows remain separate.
