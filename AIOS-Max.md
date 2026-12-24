# AIOS Max for Android

![The AIOS Max launcher banner](.github/aios-max/banner-preview.png)

The **AIOS-Max** branch is based on [Performance Build C](https://github.com/peden88/AIOStreams/commit/9c8d31098148de0e114cfea85e410cfddfa6cc96). It has a separate app identity and update feed. You can install both apps side by side. They keep separate app data. Settings saved to the same Jellyfin profile can still follow that profile across apps.

| Item | Max configuration |
| --- | --- |
| App drawer | AIOS Max |
| Android application ID | `io.github.peden88.aiosmax` |
| Update manifest | `android-aios-max/update.json` on this fork's GitHub Releases |
| Release tags | `aios-max-<versionCode>` |
| APKs | `AIOS-Max-arm64-v8a.apk`, `AIOS-Max-armeabi-v7a.apk`, `AIOS-Max-x86_64.apk` |
| Version name | [max-version.txt](packages/android/max-version.txt) |
| Signing | `AIOS_MAX_SIGNING` in GitHub Actions |

## First release setup

Run these commands from a trusted Ubuntu machine. You can use the VPS if it is where you normally manage the repo. Install only the tools you need and sign in to GitHub with the account that administers this repository.

```bash
sudo apt-get update
sudo apt-get install -y gh openjdk-21-jre-headless python3
gh auth login --hostname github.com --web
```

Get the [key setup helper](.github/aios-max/setup-key.sh) and run it. If you have the branch checked out you can run `bash .github/aios-max/setup-key.sh` directly.

```bash
gh api -H 'Accept: application/vnd.github.raw+json' \
  'repos/peden88/AIOStreams/contents/.github/aios-max/setup-key.sh?ref=AIOS-Max' \
  > setup-aios-max.sh && bash setup-aios-max.sh
```

The helper prompts for a new keystore password and creates `~/.aios-max/AIOS-Max.p12`. It uses GitHub CLI to store the signing material in a single Actions secret, `AIOS_MAX_SIGNING`. It refuses to overwrite an existing secret and checks the certificate against the last Max release when restoring a missing secret.

**Back up the encrypted keystore and save its password separately.** Restoring the same key preserves in-place updates. Keep the key and password out of the repository, chat and build logs. If a network failure interrupts setup, the helper can reuse the local key.

## What happens when you push

Review and merge the upstream or Performance commits you want into `AIOS-Max` manually. The [Max workflow](.github/workflows/aios-max.yml) has no scheduled merge or dependency on the Performance workflow.

Ordinary pushes run the web and core tests, type checking and the standalone build, then assemble three Android APKs. A separate runner rehearses signing with a temporary certificate and checks each APK's package, version, launcher label, CPU architecture and signature. Only the unsigned intermediate APKs are retained briefly. These are for validation only.

To run the offline release checks on Linux, use `bash .github/aios-max/test.sh` with Bash, Git, Java, Python 3, OpenSSL and jq installed.

## Publish an update

Choose the version in `packages/android/max-version.txt`. Run these commands on a clean, up-to-date checkout after validating the exact changes you want to ship.

```bash
git switch AIOS-Max
git pull --ff-only origin AIOS-Max
git commit --allow-empty -m "Publish AIOS Max $(cat packages/android/max-version.txt)"
git push origin HEAD:AIOS-Max
```

Only the exact release or rollback title on the tip of a push requests publication. Keep the branch unchanged until the release finishes. GitHub Actions uses the permanent Max key for the release, verifies the packages and checks certificate continuity before updating the feed. A successful release publishes the APKs publicly on this fork. It updates the rolling manifest after the versioned assets are in place.

On first install, choose the APK for the device's Android ABI. On later releases open **Settings → Android app → Updates → Check now**. Max checks only the Max feed. Automatic installation defaults to on while idle and can be turned off here. Android may request installation permission.

## Roll back a release

Use the tag of a previous Max release in the commit title, replacing the example number below. GitHub rebuilds that historical source with a higher Android version code and the same Max signing key. The branch retains its current code.

```bash
git switch AIOS-Max
git pull --ff-only origin AIOS-Max
git commit --allow-empty -m "Rollback AIOS Max aios-max-123456789"
git push origin HEAD:AIOS-Max
```

Rollback changes the installed app code. It does not roll back profile or device data. Verify storage compatibility before publishing older code.
