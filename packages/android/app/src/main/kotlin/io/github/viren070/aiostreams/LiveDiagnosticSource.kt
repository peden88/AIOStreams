package io.github.viren070.aiostreams

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import io.github.viren070.aiostreams.playback.LiveNetworkTrace
import io.github.viren070.aiostreams.playback.LoadRequest

/** The last attempted live request, only in memory for five minutes. */
internal object LiveDiagnosticSource {
    data class Source(val url: String, val headers: Map<String, String>, val label: String)
    private const val TTL = 300_000L
    private val handler = Handler(Looper.getMainLooper())
    private var recorded = 0L
    private var source: Source? = null
    private val expire = Runnable { source = null }

    fun remember(request: LoadRequest) {
        if (!request.live || request.append) return
        source = Source(request.url, request.headers.toMap(), "Original AIOStreams guide")
        recorded = SystemClock.elapsedRealtime()
        handler.removeCallbacks(expire)
        handler.postDelayed(expire, TTL)
        val id = LiveNetworkTrace.begin()
        LiveNetworkTrace.note(id, "Live load: ${LiveNetworkTrace.origin(request.url)} · ${LiveNetworkTrace.format(request.url)}")
        LiveNetworkTrace.note(id, "Explicit header names: ${LiveNetworkTrace.headerNames(request.headers.keys)}")
    }

    fun current(): Source? = source?.takeIf { SystemClock.elapsedRealtime() - recorded < TTL }
}
