package io.github.viren070.aiostreams

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import io.github.viren070.aiostreams.playback.LiveNetworkTrace
import okhttp3.Call
import okhttp3.Dns
import okhttp3.EventListener
import okhttp3.Handshake
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import java.io.IOException
import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.UnknownHostException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.Locale

/** Explicit diagnostic only. Never changes the normal player's DNS, sockets, headers or retry policy. */
class LiveNetworkActivity : Activity() {
    private enum class Mode(val label: String, val seconds: Long) {
        DEFAULT("Default", 10), IPV4("IPv4 entry", 10), IPV6("IPv6 preferred", 10), LONG("Long timeout", 30)
    }

    private lateinit var report: TextView
    private lateinit var scroll: ScrollView
    private lateinit var cancel: Button
    private val buttons = mutableListOf<Button>()
    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()
    private var source: LiveDiagnosticSource.Source? = null
    private var active: Call? = null
    private var busy = false
    private var serial = 0
    private var visible = false
    private var initialTrace = emptyList<String>()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        source = pending.also { pending = null } ?: LiveDiagnosticSource.current()
        initialTrace = LiveNetworkTrace.snapshot()
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(24, 12, 24, 12)
            setBackgroundColor(Color.BLACK)
        }
        root.addView(TextView(this).apply {
            text = "Live network diagnostics · " + packageName.substringAfterLast('.')
            textSize = 21f
            setTextColor(Color.WHITE)
        })
        val row = LinearLayout(this)
        root.addView(row)
        fun button(label: String, action: () -> Unit) = Button(this).apply {
            text = label; isAllCaps = false
            setOnClickListener { action() }
            row.addView(this, LinearLayout.LayoutParams(0, -2, 1f))
        }
        buttons += button("Playback trace") { showTrace() }
        for (mode in Mode.entries) buttons += button(mode.label) { probe(mode) }
        cancel = button("Cancel") { cancelProbe() }
        scroll = ScrollView(this).apply { isFocusable = true; isFillViewport = true }
        report = TextView(this).apply { textSize = 15f; setTextColor(Color.WHITE); setPadding(8, 8, 8, 8) }
        scroll.addView(report)
        root.addView(scroll, LinearLayout.LayoutParams(-1, 0, 1f))
        setContentView(root)
        showTrace()
        controls()
        buttons.first().requestFocus()
    }

    override fun onResume() { super.onResume(); visible = true }

    private fun network(): String = runCatching {
        val cm = getSystemService(ConnectivityManager::class.java)
        val net = cm.activeNetwork
        val caps = cm.getNetworkCapabilities(net)
        val props = cm.getLinkProperties(net)
        val bound = cm.boundNetworkForProcess
        val transports = listOf(
            NetworkCapabilities.TRANSPORT_ETHERNET to "Ethernet",
            NetworkCapabilities.TRANSPORT_WIFI to "Wi-Fi",
            NetworkCapabilities.TRANSPORT_VPN to "VPN",
            NetworkCapabilities.TRANSPORT_CELLULAR to "cellular"
        ).filter { caps?.hasTransport(it.first) == true }.joinToString("+").ifBlank { "unknown" }
        "Active network: $transports · interface=${props?.interfaceName ?: "unknown"} · process bound=${bound != null}" +
            " · bound equals active=${bound != null && bound == net} · system proxy=${cm.defaultProxy != null}"
    }.getOrDefault("Network metadata unavailable")

    private fun heading(): String {
        val s = source ?: return "No recent live source. Attempt a channel, stop it, and reopen diagnostics within five minutes.\n"
        return "${s.label}\n${LiveNetworkTrace.origin(s.url)} · ${LiveNetworkTrace.format(s.url)}\n" +
            "Explicit header names: ${LiveNetworkTrace.headerNames(s.headers.keys)}\n${network()}\n"
    }

    private fun showTrace() {
        report.text = heading() + "\nActual AIOStreams ExoPlayer trace (most recent host load):\n" +
            initialTrace.joinToString("\n").ifBlank { "No ExoPlayer transfer recorded. Select ExoPlayer for the baseline." } +
            "\n\nProbes open a new GET only when selected; stop all other playback first."
        scroll.scrollTo(0, 0)
    }

    private fun controls() {
        buttons.forEachIndexed { i, b -> b.isEnabled = !busy && (i == 0 || source != null) }
        cancel.isEnabled = busy
    }

    private fun probe(mode: Mode) {
        val s = source ?: return
        if (busy || !visible) return
        val request = runCatching {
            Request.Builder().url(s.url).apply { s.headers.forEach { (name, value) -> header(name, value) } }.build()
        }.getOrElse { report.text = heading() + "\nInvalid URL or headers"; return }
        val id = ++serial
        busy = true
        controls()
        cancel.requestFocus()
        val start = SystemClock.elapsedRealtime()
        val lines = mutableListOf<String>()
        val prefix = heading() + "\nProbe: ${mode.label} · timeout ${mode.seconds}s\n"
        report.text = prefix + "Opening…"
        fun note(value: String) {
            val snapshot = synchronized(lines) {
                if (lines.size >= 60) lines.removeAt(0)
                lines.add("${SystemClock.elapsedRealtime() - start}ms $value")
                lines.joinToString("\n")
            }
            main.post { if (visible && serial == id) report.text = prefix + snapshot }
        }
        val entry = request.url.host
        val dns = Dns { name ->
            val addresses = Dns.SYSTEM.lookup(name)
            val ordered = if (!name.equals(entry, true)) addresses else when (mode) {
                Mode.IPV4 -> addresses.filterIsInstance<Inet4Address>()
                Mode.IPV6 -> addresses.sortedBy { if (it is Inet6Address) 0 else 1 }
                else -> addresses
            }
            if (ordered.isEmpty()) throw UnknownHostException("No address for selected family")
            ordered
        }
        val client = OkHttpClient.Builder()
            .dns(dns)
            .connectTimeout(mode.seconds, TimeUnit.SECONDS)
            .readTimeout(mode.seconds, TimeUnit.SECONDS)
            .callTimeout(if (mode == Mode.LONG) 65 else 30, TimeUnit.SECONDS)
            .retryOnConnectionFailure(false)
            .followRedirects(true).followSslRedirects(true)
            .eventListener(object : EventListener() {
                override fun dnsStart(call: Call, domainName: String) { note("DNS $domainName") }
                override fun dnsEnd(call: Call, domainName: String, inetAddressList: List<InetAddress>) {
                    note("Resolved: " + inetAddressList.joinToString(", ") { it.hostAddress.orEmpty() })
                }
                override fun connectStart(call: Call, inetSocketAddress: InetSocketAddress, proxy: Proxy) {
                    note("TCP ${inetSocketAddress.address?.hostAddress ?: "unresolved"}:${inetSocketAddress.port} · proxy=${proxy.type()}")
                }
                override fun secureConnectStart(call: Call) { note("TLS start") }
                override fun secureConnectEnd(call: Call, handshake: Handshake?) { note("TLS ready") }
                override fun connectEnd(call: Call, inetSocketAddress: InetSocketAddress, proxy: Proxy, protocol: Protocol?) {
                    note("Connected: ${protocol ?: "TCP"}")
                }
                override fun connectFailed(call: Call, inetSocketAddress: InetSocketAddress, proxy: Proxy, protocol: Protocol?, ioe: IOException) {
                    note("TCP failed: ${ioe.javaClass.simpleName}")
                }
                override fun requestHeadersEnd(call: Call, request: Request) {
                    note("GET ${LiveNetworkTrace.origin(request.url.toString())} · headers: ${LiveNetworkTrace.headerNames(request.headers.names())}")
                }
                override fun responseHeadersEnd(call: Call, response: Response) {
                    note("HTTP ${response.code} at ${LiveNetworkTrace.origin(response.request.url.toString())}")
                    response.header("Location")?.let { location ->
                        response.request.url.resolve(location)?.let { next -> note("Redirect → ${LiveNetworkTrace.origin(next.toString())} · ${LiveNetworkTrace.format(next.toString())}") }
                    }
                }
            }).build()
        val call = client.newCall(request)
        active = call
        worker.execute {
            try {
                call.execute().use { response ->
                    if (response.isSuccessful) {
                        val bytes = ByteArray(512)
                        val n = response.body?.byteStream()?.read(bytes) ?: -1
                        val head = if (n > 0) String(bytes, 0, n, Charsets.UTF_8).trimStart('\uFEFF', ' ', '\r', '\n', '\t') else ""
                        val kind = when {
                            head.startsWith("#EXTM3U") -> "HLS"
                            head.startsWith("<MPD") -> "DASH"
                            n > 188 && bytes[0] == 0x47.toByte() && bytes[188] == bytes[0] -> "MPEG-TS"
                            head.startsWith("<html", true) || head.startsWith("<!doctype", true) -> "HTML"
                            n > 0 -> "unclassified"
                            else -> "none"
                        }
                        note("First read: $n bytes · $kind")
                    } else note("Final HTTP response: ${response.code}")
                }
                note("Closed")
            } catch (e: Exception) {
                note(if (call.isCanceled()) "Cancelled" else "Failed: ${e.javaClass.simpleName}")
            } finally {
                client.connectionPool.evictAll()
                client.dispatcher.executorService.shutdown()
                main.post {
                    if (serial == id) {
                        active = null
                        busy = false
                        if (visible) { controls(); buttons[1].requestFocus() }
                    }
                }
            }
        }
    }

    private fun cancelProbe() {
        active?.cancel()
        cancel.isEnabled = false
    }

    override fun onPause() {
        visible = false
        cancelProbe()
        super.onPause()
    }

    override fun onDestroy() {
        active?.cancel()
        ++serial
        worker.shutdownNow()
        main.removeCallbacksAndMessages(null)
        super.onDestroy()
    }

    companion object {
        private var pending: LiveDiagnosticSource.Source? = null
        internal fun open(activity: Activity, source: LiveDiagnosticSource.Source? = null) {
            pending = source
            try {
                activity.startActivity(Intent(activity, LiveNetworkActivity::class.java))
            } catch (e: Exception) {
                pending = null
                throw e
            }
        }
    }
}
