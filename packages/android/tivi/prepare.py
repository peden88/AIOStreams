"""Turn a disposable, verified Tiviate checkout into two local Maven modules."""
import shutil
import subprocess
import sys
from pathlib import Path
from xml.etree import ElementTree as ET

PIN = "594ab916ada79d17cce0952a1a7a64304b30dfb1"
if __name__ == "__main__" and sys.argv[1:] == ["--pin"]:
    print(PIN)
    sys.exit()

root = Path(sys.argv[1]).resolve()
def git(*args):
    return subprocess.check_output(["git", "-C", root, *args], text=True).strip()

if git("rev-parse", "HEAD") != PIN or git("status", "--porcelain"):
    sys.exit("Pass a clean disposable checkout of Tiviate at " + PIN)

main = root / "app/src/main"
src = main / "java/app/tiviate"
def replace(path, old, new):
    text = path.read_text()
    if text.count(old) != 1:
        sys.exit(f"Unexpected source in {path.name} for {old!r}")
    path.write_text(text.replace(old, new))

# Keep upstream's version catalog, Compose compiler and Room/KSP toolchain.
# Publish with Gradle module metadata so the outer app resolves a single Media3,
# Kotlin and OkHttp graph. Neither Gradle build needs the other's plugins.
replace(root / "build.gradle.kts", "alias(libs.plugins.android.application)", 'id("com.android.library") version "8.13.2"')
publish = """
group = "app.tiviate.embedded"
version = "0.9.0-aio1"
publishing {
    publications {
        register<MavenPublication>("embedded") {
            afterEvaluate { from(components["COMPONENT"]) }
        }
    }
    repositories { maven { url = uri(rootProject.file("embedded-repo")) } }
}
"""
core = root / "core/build.gradle.kts"
replace(core, 'plugins {', 'plugins {\n    `maven-publish`')
core.write_text(core.read_text() + publish.replace("COMPONENT", "java"))
app = root / "app/build.gradle.kts"
upstream = app.read_text()
deps = upstream[upstream.index("dependencies {"):].split("    debugImplementation(")[0]
# The shell's Application extends the Coil factory provided by TiviateApp.
deps = deps.replace("implementation(libs.coil.compose)", "api(libs.coil.compose)")
deps = deps.replace("    androidTestImplementation(libs.room.testing)", "")
app.write_text(r'''plugins {
    id("com.android.library")
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.ksp)
    `maven-publish`
}

android {
    namespace = "app.tiviate"
    compileSdk = 36
    defaultConfig {
        minSdk = 24
        buildConfigField("String", "VERSION_NAME", "\"0.9.0 (AIOStreams Tivi)\"")
        buildConfigField("boolean", "SELF_UPDATE", "false")
        buildConfigField("boolean", "PLAY", "false")
        consumerProguardFiles("proguard-rules.pro")
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
    publishing { singleVariant("release") }
}
kotlin { jvmToolchain(17) }
ksp {
    arg("room.generateKotlin", "true")
    arg("room.schemaLocation", "$projectDir/schemas")
}
''' + deps + "}\n" + publish.replace("COMPONENT", "release"))

# AIOStreams alone owns launch, deep links, updates, boot and the app theme.
# Keep the recorder, reminders and background media support. Only the in-app
# bridge and explicit in-package PendingIntents can start the guide.
android = "{http://schemas.android.com/apk/res/android}"
ET.register_namespace("android", android[1:-1])
ET.register_namespace("tools", "http://schemas.android.com/tools")
manifest = main / "AndroidManifest.xml"
manifest_tree = ET.parse(manifest)
doc = manifest_tree.getroot()
for node in doc.findall("uses-permission"):
    if node.get(android+"name") in {"android.permission.SYSTEM_ALERT_WINDOW",
            "android.permission.RECEIVE_BOOT_COMPLETED", "android.permission.REQUEST_INSTALL_PACKAGES",
            "com.android.providers.tv.permission.WRITE_EPG_DATA"}:
        doc.remove(node)
application = doc.find("application")
application.attrib.clear()
for element in list(application):
    if element.tag not in {"activity", "service", "provider"}:
        application.remove(element)
activity = application.find("activity")
assert activity.get(android+"name") == ".TiviateActivity"
for element in list(activity):
    activity.remove(element)
activity.attrib.pop(android+"banner")
for key, value in dict(exported="false", launchMode="singleTop", theme="@style/Theme.Tiviate",
                       enableOnBackInvokedCallback="false").items():
    activity.set(android+key, value)
ET.indent(manifest_tree)
manifest_tree.write(manifest, encoding="utf-8", xml_declaration=True)

replace(src/"TiviateApp.kt", "class TiviateApp :", "open class TiviateApp :")
replace(src/"TiviateApp.kt", "        app.tiviate.data.Logs.keepCrashes(this)\n", "")
replace(src/"data/Reports.kt", 'const val RELAY = "https://tiviate-reports.tiviate-report-relay.workers.dev"', 'const val RELAY = ""')
screen = src / "ui/settings/SettingsScreen.kt"
for first, following in [
    ("        // Google Play builds leave out starting", "        TvTextField(t(\"Default User-Agent"),
    ("        // The Play build has its own single icon", "        Folded(t(\"Clock\")"),
    ("        ToggleRow(t(\"Continue watching on the TV", "        ToggleRow(t(\"Show Favorites only"),
    ('        ActionButton(t("Send logs")', '        // Owner (4 Dec 2026)'),
]:
    content = screen.read_text()
    start = content.index(first)
    screen.write_text(content[:start] + content[content.index(following, start):])
replace(screen, '        Heading("${app.tiviate.APP_NAME} ${BuildConfig.VERSION_NAME}")',
        '''        Heading("${app.tiviate.APP_NAME} ${BuildConfig.VERSION_NAME}")
        Caption("Modified for AIOStreams Tivi · 12 December 2026 · github.com/peden88/AIOStreams/tree/tivi")''')
replace(screen, 'tf("Source code and updates: %s", PROJECT_URL)', 'tf("Source code: %s", PROJECT_URL)')
activity = src / "MainActivity.kt"
replace(activity, "        super.onPause()\n        val player = graph.player", "        super.onPause()\n        val player = graph.player\n        // The host may resume before this activity reaches onStop. Close any\n        // provider stream and release its decoder before returning to AIOStreams.\n        if (isFinishing && !isChangingConfigurations) {\n            app.tiviate.player.BackgroundPlayback.stop(this)\n            playingInBackground = false\n            player.onAppHidden(resumeLater = false)\n            player.release()\n            return\n        }")
replace(activity, '        HomeChannels.start(this, graph)\n', '')
replace(activity, 'if (!isChangingConfigurations && !app.tiviate.player.ExternalPlayer.handedOff', 'if (!isFinishing && !isChangingConfigurations && !app.tiviate.player.ExternalPlayer.handedOff')
replace(activity, 'graph.player.onAppHidden()', 'graph.player.onAppHidden(resumeLater = !isFinishing)')
replace(activity, '        if (!isChangingConfigurations && AppIcons.pending(this) != null && tiviateOnTop()) AppIcons.applyPending(this)', '')
replace(src / "player/BackgroundPlayback.kt", 'packageManager.getLaunchIntentForPackage(packageName)', 'Intent(this, app.tiviate.TiviateActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP)')
# Keep the upstream licence and attribution in the installed APK.
for filename in ("LICENSE", "NOTICE", "PRIVACY.md"):
    shutil.copyfile(root / filename, main / "assets" / ("tiviate-" + filename))

# The pinned repository mixes CRLF and LF files. Normalise only the files touched
# by this patch, leaving upstream's original archive and the host player intact.
playback = Path(__file__).resolve().parent / "playback"
for patch in (playback / "embedded.patch", playback.parent / "navigation.patch"):
    for line in patch.read_text().splitlines():
        if line.startswith("--- a/"):
            target = root / line.removeprefix("--- a/")
            target.write_text(target.read_text())
    git("apply", str(patch))
shutil.copyfile(playback / "LiveStartup.kt", src / "player/LiveStartup.kt")
for source_set, filename in [("main", "M3uPlayback.kt"), ("test", "M3uPlaybackTest.kt")]:
    shutil.copyfile(playback / filename, root / "core/src" / source_set / "kotlin/app/tiviate/core/m3u" / filename)
# Diagnostic activity is host-only; register it through the embedded manifest.
diagnostic = ET.SubElement(application, "activity")
diagnostic.set(android+"name", "io.github.viren070.aiostreams.TiviDiagnosticActivity")
diagnostic.set(android+"exported", "false")
diagnostic.set(android+"theme", "@android:style/Theme.Material.NoActionBar.Fullscreen")
ET.indent(manifest_tree)
manifest_tree.write(manifest, encoding="utf-8", xml_declaration=True)
shutil.copyfile(playback / "TiviDiagnosticBridge.kt", src / "player/TiviDiagnosticBridge.kt")
replace(src / "player/PlayerController.kt", "    private fun headers(channel: ChannelEntity) = buildMap { channel.referrer?.let { put(\"Referer\", it) } }", "    fun diagnoseLive(activity: android.app.Activity, channel: ChannelEntity, playlistUserAgent: String?) {\n        if (!foreground || DrmSupport.of(channel) != null) return\n        if (needsPin(channel) { diagnoseLive(activity, channel, playlistUserAgent) }) return\n        val link = app.tiviate.core.m3u.M3uPlayback.parse(channel.streamUrl)\n        if (!link.url.startsWith(\"http://\", true) && !link.url.startsWith(\"https://\", true)) return\n        val agent = link.userAgent(userAgent(channel, playlistUserAgent))\n        val requestHeaders = link.headers(headers(channel)).toMutableMap()\n        if (agent.isNotBlank() && agent != HttpClients.defaultUserAgent) requestHeaders[\"User-Agent\"] = agent\n        foreground = false\n        stop()\n        if (!TiviDiagnosticBridge.open(activity, TiviDiagnosticInput(link.url, requestHeaders, settings, http))) foreground = true\n    }\n\n    private fun headers(channel: ChannelEntity) = buildMap { channel.referrer?.let { put(\"Referer\", it) } }")
replace(src / "ui/guide/GuideViewModel.kt", "    fun tune(channel: ChannelEntity) = graph.player.tune(channel, playlistOf(channel)?.userAgent)", "    fun tune(channel: ChannelEntity) = graph.player.tune(channel, playlistOf(channel)?.userAgent)\n\n    fun diagnoseLive(activity: android.app.Activity, channel: ChannelEntity) =\n        graph.player.diagnoseLive(activity, channel, playlistOf(channel)?.userAgent)")
replace(src / "ui/guide/GuideScreen.kt", "            onProgrammes = t.channel?.let { c -> { tabsFocused = false; openList(c) } },", "            onProgrammes = t.channel?.let { c -> { tabsFocused = false; openList(c) } },\n            onDiagnostic = if (activity != null && !kids) t.channel?.let { c -> { vm.diagnoseLive(activity, c) } } else null,")
replace(src / "ui/organise/ContextSheet.kt", "    onProgrammes: (() -> Unit)? = null,", "    onProgrammes: (() -> Unit)? = null,\n    onDiagnostic: (() -> Unit)? = null,")
replace(src / "ui/organise/ContextSheet.kt", "            if (onProgrammes != null) add(SheetItem.Row(\"sheet_programmes\", t(\"Programmes\")) { onClose(); onProgrammes() })", "            if (onProgrammes != null) add(SheetItem.Row(\"sheet_programmes\", t(\"Programmes\")) { onClose(); onProgrammes() })\n            if (onDiagnostic != null && !kids && app.tiviate.player.DrmSupport.of(ch) == null &&\n                (ch.streamUrl.startsWith(\"http://\", true) || ch.streamUrl.startsWith(\"https://\", true)))\n                add(SheetItem.Row(\"sheet_diagnostic\", \"Compare live playback engines\") { onClose(); onDiagnostic() })")
# The release job publishes :core and :app. Check stream handling before publishing.
with core.open("a") as output:
    output.write('\ntasks.named("publish") { dependsOn("test") }\n')
