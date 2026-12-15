package io.github.viren070.aiostreams

import android.app.Activity
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.graphics.Color
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import app.tiviate.player.TiviDiagnosticBridge
import app.tiviate.player.TiviDiagnosticInput
import app.tiviate.player.TiviDiagnosticNative
import io.github.viren070.aiostreams.exoplayer.ExoEngine
import io.github.viren070.aiostreams.mpv.MpvEngine
import io.github.viren070.aiostreams.playback.*
import okhttp3.*
import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.URI
import java.util.concurrent.TimeUnit
import java.util.concurrent.Executors

/** Explicit, non-exported live-only diagnostic. Each test must be stopped before another starts. */
@OptIn(UnstableApi::class)
class TiviDiagnosticActivity : Activity() {
    private data class Source(val url: String, val headers: Map<String, String>)
    private lateinit var input: TiviDiagnosticInput
    private lateinit var imported: Source
    private var reference: Source? = null
    private lateinit var selected: Source
    private lateinit var video: FrameLayout
    private lateinit var status: TextView
    private lateinit var sourceLabel: TextView
    private lateinit var selectButton: Button
    private lateinit var stopButton: Button
    private val startButtons = mutableListOf<Button>()
    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()
    private var host: Engine? = null
    private var native: TiviDiagnosticNative? = null
    private var call: Call? = null
    private var active = false
    private var generation = 0
    private var started = 0L
    private var playable = false
    private var visible = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val supplied = TiviDiagnosticBridge.take() ?: run { finish(); return }
        input = supplied
        imported = Source(input.url, input.headers)
        selected = imported
        reference = TiviReference.current()?.let { Source(it.url, it.headers) }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON or WindowManager.LayoutParams.FLAG_SECURE)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.BLACK)
            setPadding(24, 16, 24, 16)
        }
        fun text(size: Float) = TextView(this).apply { textSize = size; setTextColor(Color.WHITE) }
        root.addView(text(20f).apply { text = "Live playback comparison" })
        sourceLabel = text(15f)
        root.addView(sourceLabel)
        video = FrameLayout(this)
        root.addView(video, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        status = text(16f).apply { maxLines = 5; text = "Choose an engine or run a network probe. No simultaneous streams." }
        root.addView(status)
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER }
        root.addView(row)
        fun button(label: String, action: () -> Unit): Button = Button(this).apply {
            text = label; isAllCaps = false; setOnClickListener { action() }
            row.addView(this, LinearLayout.LayoutParams(0, android.view.ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        }
        selectButton = button("Switch source") {
            val other = reference ?: return@button
            selected = if (selected === imported) other else imported
            describe()
            status.text = "Source selected. Only compare the same channel."
        }
        startButtons += button("Tiviate") { launchNative() }
        startButtons += button("AIO Exo") { launchHost(false) }
        startButtons += button("AIO mpv") { launchHost(true) }
        startButtons += button("Network") {
            if (!active) LiveNetworkActivity.open(this, LiveDiagnosticSource.Source(selected.url, selected.headers,
                if (selected === imported) "Tiviate imported source" else "Original AIOStreams guide"))
        }
        stopButton = button("Stop") { stopTest("Stopped. Choose another test.") }
        setContentView(root)
        describe()
        controls()
        startButtons[1].requestFocus()
    }

    override fun onResume() { super.onResume(); visible = true }

    private fun describe() {
        val other = reference
        val comparison = if (other == null) "No AIOStreams reference. Attempt the same channel in the original guide first if possible."
        else {
            fun origin(url: String) = runCatching { URI(url).let { Triple(it.scheme?.lowercase(), it.host?.lowercase(), if (it.port >= 0) it.port else if (it.scheme.equals("https", true)) 443 else 80) } }.getOrNull()
            fun canonical(headers: Map<String, String>) = headers.entries.associate { it.key.lowercase() to it.value }
            val a = origin(imported.url)
            val b = origin(other.url)
            val sameOrigin = a != null && a == b
            "Reference available — same channel only. Exact URL: " + (if (imported.url == other.url) "same" else "different") +
                " · Origin: " + (if (sameOrigin) "same" else "different") +
                " · Headers: " + (if (canonical(imported.headers) == canonical(other.headers)) "same" else "different")
        }
        sourceLabel.text = (if (selected === imported) "Imported playlist source" else "Last attempted AIOStreams live source") + "\n" + comparison
    }

    private fun controls() {
        selectButton.isEnabled = !active && reference != null
        startButtons.forEach { it.isEnabled = !active }
        stopButton.isEnabled = active
    }

    private fun begin(label: String): Int? {
        if (active || !visible) return null
        active = true
        playable = false
        started = SystemClock.elapsedRealtime()
        status.text = "$label · opening"
        controls()
        stopButton.requestFocus()
        return ++generation
    }

    private fun elapsed() = (SystemClock.elapsedRealtime() - started) / 1000

    private fun show(id: Int, message: String) {
        main.post { if (generation == id && active && visible) status.text = message }
    }

    private fun fail(id: Int, label: String) {
        main.post { if (generation == id && active) stopTest(label) }
    }

    private fun stopTest(message: String) {
        if (!active) return
        ++generation
        main.removeCallbacksAndMessages(null)
        val pending = call
        call = null
        pending?.cancel()
        host?.let { runCatching { it.stop(); it.release() } }
        host = null
        native?.let { runCatching { it.release() } }
        native = null
        video.removeAllViews()
        status.text = message
        // Host release is posted to the main looper. Give it time to close before another test.
        main.postDelayed({
            active = false
            if (visible) { controls(); startButtons[1].requestFocus() }
        }, 1200)
    }

    private fun watchdog(id: Int, label: String) {
        main.postDelayed({
            if (generation != id || !active || playable) return@postDelayed
            stopTest("$label · no playback after 60 s")
        }, 60_000)
    }

    private fun launchHost(mpv: Boolean) {
        val label = if (mpv) "AIO mpv" else "AIO Exo"
        val id = begin(label) ?: return
        val source = selected
        try {
            val engine = if (mpv) MpvEngine(this) else ExoEngine(this)
            host = engine
            video.addView(engine.createView(this), MATCH_PARENT, MATCH_PARENT)
            engine.start(object : Engine.Listener {
                override fun onState(state: PlayerState) {
                    if (state.buffering == true && !playable) show(id, "$label · buffering")
                }
                override fun onTracks(tracks: List<PlayerTrack>) {
                    if (tracks.isNotEmpty() && !playable) show(id, "$label · tracks detected")
                }
                override fun onChapters(chapters: List<PlayerChapter>) {}
                override fun onEvent(name: String) {
                    if (name == "restart") main.post {
                        if (id == generation && active) {
                            playable = true
                            status.text = "$label · playing (ready after ${elapsed()} s)"
                        }
                    } else if (name == "loaded") show(id, "$label · media loaded")
                }
                override fun onEnded(reason: String, error: String?, cause: String?) {
                    if (reason != "stop") {
                        // Never show raw engine errors: they can contain signed URLs.
                        val code = listOfNotNull(error, cause).joinToString(" ").let { Regex("(?i)HTTP(?: error)? ([1-5][0-9]{2})").find(it)?.groupValues?.get(1) }
                        val kind = when {
                            code != null -> "HTTP $code"
                            listOfNotNull(error, cause).any { it.contains("timed out", true) || it.contains("timeout", true) } -> "timeout"
                            else -> "playback ended"
                        }
                        fail(id, "$label · $kind (${elapsed()} s)")
                    }
                }
                override fun onUnplayable(error: String) { fail(id, "$label · unsupported or unplayable media") }
                override fun onSubtitleLines(track: String, lines: List<SubtitleLine>) {}
                override fun onVideo(width: Int?, height: Int?, frameRate: Double?) {}
            })
            engine.setSettings(PlayerSettings())
            engine.setSound(Sound())
            engine.change(Change(paused = false, muted = false, volume = 1.0))
            engine.load(LoadRequest(source.url, source.headers, 0.0, true, false, emptyList(), emptyList(), SubtitleMode.DEFAULT))
            watchdog(id, label)
        } catch (_: Exception) { stopTest("$label · engine startup failed") }
    }

    private fun launchNative() {
        val id = begin("Tiviate") ?: return
        try {
            val engine = TiviDiagnosticNative(this, input)
            native = engine
            video.addView(engine.view, MATCH_PARENT, MATCH_PARENT)
            engine.play(selected.url, selected.headers)
            val poll = object : Runnable {
                override fun run() {
                    if (id != generation || !active) return
                    if (engine.playing()) playable = true
                    val report = "Tiviate · " + engine.status() + " · ${elapsed()} s"
                    if (engine.failed()) stopTest(report)
                    else { status.text = report; main.postDelayed(this, 500) }
                }
            }
            main.post(poll)
            watchdog(id, "Tiviate")
        } catch (_: Exception) { stopTest("Tiviate · engine startup failed") }
    }

    /** Bounded, one-off GET; does not open HLS segments or run concurrently with a player. */
    private fun probe() {
        val id = begin("Network") ?: return
        val source = selected
        val stages = mutableListOf<String>()
        val t0 = SystemClock.elapsedRealtime()
        fun note(value: String) {
            stages.add("${SystemClock.elapsedRealtime() - t0}ms $value")
            show(id, stages.takeLast(7).joinToString(" · "))
        }
        try {
            val client = OkHttpClient.Builder()
                .connectTimeout(10, TimeUnit.SECONDS).readTimeout(15, TimeUnit.SECONDS)
                .callTimeout(25, TimeUnit.SECONDS)
                .retryOnConnectionFailure(false)
                .eventListener(object : EventListener() {
                    override fun dnsStart(call: Call, domainName: String) { note("DNS start") }
                    override fun dnsEnd(call: Call, domainName: String, inetAddressList: List<InetAddress>) {
                        note("DNS ${inetAddressList.count { it.address.size == 4 }} IPv4 / ${inetAddressList.count { it.address.size == 16 }} IPv6")
                    }
                    override fun connectStart(call: Call, inetSocketAddress: InetSocketAddress, proxy: Proxy) {
                        note("TCP ${if (inetSocketAddress.address?.address?.size == 16) "IPv6" else "IPv4"}")
                    }
                    override fun secureConnectStart(call: Call) { note("TLS start") }
                    override fun secureConnectEnd(call: Call, handshake: Handshake?) { note("TLS ready") }
                    override fun connectEnd(call: Call, inetSocketAddress: InetSocketAddress, proxy: Proxy, protocol: Protocol?) { note("connected") }
                    override fun connectFailed(call: Call, inetSocketAddress: InetSocketAddress, proxy: Proxy, protocol: Protocol?, ioe: IOException) { note("connect failed: " + ioe.javaClass.simpleName) }
                    override fun requestHeadersEnd(call: Call, request: Request) { note("GET sent") }
                    override fun responseHeadersEnd(call: Call, response: Response) { note("HTTP ${response.code}") }
                }).build()
            val req = Request.Builder().url(source.url).apply {
                source.headers.forEach { (name, value) -> header(name, value) }
            }.build()
            val probe = client.newCall(req)
            call = probe
            worker.execute {
                var result = ""
                try {
                    probe.execute().use { response ->
                        var redirects = 0
                        var prior = response.priorResponse
                        while (prior != null) { redirects++; prior = prior.priorResponse }
                        val changed = req.url.host != response.request.url.host
                        note("redirects=$redirects, host changed=$changed")
                        if (response.isSuccessful) {
                            val bytes = ByteArray(512)
                            val n = response.body?.byteStream()?.read(bytes) ?: -1
                            val prefix = if (n > 0) String(bytes, 0, n, Charsets.UTF_8).trimStart('\uFEFF', ' ', '\r', '\n', '\t') else ""
                            val kind = when {
                                prefix.startsWith("#EXTM3U") -> "HLS"
                                prefix.startsWith("<MPD") -> "DASH"
                                n > 188 && bytes[0] == 0x47.toByte() && bytes[188] == bytes[0] -> "MPEG-TS"
                                prefix.startsWith("<html", true) || prefix.startsWith("<!doctype", true) -> "HTML"
                                n > 0 -> "unclassified data"
                                else -> "no bytes"
                            }
                            note("first read: $n bytes, $kind")
                        }
                    }
                    result = "Network probe complete"
                } catch (e: Exception) {
                    note("failed: " + e.javaClass.simpleName)
                    result = "Network probe failed"
                } finally {
                    client.connectionPool.evictAll()
                    client.dispatcher.executorService.shutdown()
                }
                val report = result + "\n" + stages.joinToString(" · ")
                main.post {
                    if (id == generation && active && visible) {
                        call = null
                        stopTest(report)
                    }
                }
            }
        } catch (_: Exception) { stopTest("Network probe could not start") }
    }

    override fun onPause() {
        visible = false
        if (::status.isInitialized) stopTest("Stopped on leaving diagnostics.")
        super.onPause()
    }

    override fun onDestroy() {
        if (::status.isInitialized && active) stopTest("Stopped")
        worker.shutdownNow()
        main.removeCallbacksAndMessages(null)
        super.onDestroy()
    }
}
