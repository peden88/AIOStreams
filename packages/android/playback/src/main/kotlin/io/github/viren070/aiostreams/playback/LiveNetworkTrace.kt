package io.github.viren070.aiostreams.playback

import android.os.SystemClock
import java.net.URI
import java.util.Locale

/** Bounded in-memory diagnostic. Never stores a URL path, query, header value or raw exception. */
object LiveNetworkTrace {
    private val events = ArrayDeque<String>()
    private var start = 0L
    private var session = 0L

    @Synchronized fun begin(): Long {
        events.clear()
        start = SystemClock.elapsedRealtime()
        return ++session
    }

    @Synchronized fun current(): Long = session

    @Synchronized fun note(id: Long, value: String) {
        if (id == 0L || id != session) return
        if (events.size >= 40) events.removeFirst()
        events.addLast("${SystemClock.elapsedRealtime() - start}ms $value")
    }

    @Synchronized fun snapshot(): List<String> = events.toList()

    fun origin(raw: String): String = runCatching {
        val uri = URI(raw)
        val scheme = uri.scheme?.lowercase(Locale.ROOT)
        val host = uri.host ?: return@runCatching "unknown origin"
        if (scheme != "http" && scheme != "https") return@runCatching "non-HTTP source"
        val port = if (uri.port >= 0) uri.port else if (scheme == "https") 443 else 80
        "$scheme://$host:$port"
    }.getOrDefault("unknown origin")

    fun headerNames(headers: Iterable<String>) = headers.map { it.lowercase(Locale.ROOT) }
        .filter { it.matches(Regex("[a-z0-9!#$%&'*+.^_`|~-]{1,80}")) }
        .distinct().sorted().joinToString(",").ifBlank { "(none)" }

    fun format(raw: String): String = runCatching {
        val path = URI(raw).path.orEmpty().lowercase(Locale.ROOT)
        when {
            path.endsWith(".m3u8") -> "HLS suffix"
            path.endsWith(".ts") -> "TS suffix"
            path.endsWith(".mpd") -> "DASH suffix"
            else -> "other / extensionless"
        }
    }.getOrDefault("unknown")
}
