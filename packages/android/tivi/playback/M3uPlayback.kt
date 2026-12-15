package app.tiviate.core.m3u

import java.net.URLDecoder

/** A channel URL may end in Kodi request options. Never decode or rebuild the signed URL itself. */
class M3uPlayback private constructor(val url: String, val options: Map<String, String>) {
    fun headers(defaults: Map<String, String>): Map<String, String> =
        if (options.isEmpty()) defaults else defaults + (options - "User-Agent")

    fun userAgent(default: String): String = options["User-Agent"] ?: default

    companion object {
        // Android ICU rejects the unescaped closing braces accepted by desktop Java.
        // Live placeholders are fixed strings, so no regex needs to run at class load.
        private fun expandTime(url: String, seconds: Long): String {
            if ('{' !in url) return url
            val value = seconds.toString()
            return url.replace("{lutc}", value)
                .replace("\${now}", value)
                .replace("\${timestamp}", value)
        }

        private fun hasOptions(suffix: String): Boolean {
            val key = suffix.substringBefore('=').removePrefix("!")
            return '=' in suffix && key.isNotEmpty() && key.all {
                it in 'a'..'z' || it in 'A'..'Z' || it in '0'..'9' || it == '-' || it == '_'
            }
        }

        fun parse(raw: String, seconds: Long = System.currentTimeMillis() / 1000): M3uPlayback {
            if (!raw.startsWith("http://", true) && !raw.startsWith("https://", true)) return M3uPlayback(raw, emptyMap())
            val suffix = raw.substringAfter('|', "").trim()
            val split = hasOptions(suffix)
            val url = if (split) raw.substringBefore('|').trimEnd() else raw
            return M3uPlayback(
                expandTime(url, seconds),
                if (split) options(suffix) else emptyMap(),
            )
        }

        /** Only supported playback hints, never arbitrary transport headers or CR/LF. */
        fun options(text: String): Map<String, String> = buildMap {
            for (pair in text.split('&', limit = 17).take(16)) {
                val name = when (pair.substringBefore('=').trim().removePrefix("!").lowercase()) {
                    "user-agent", "http-user-agent" -> "User-Agent"
                    "referer", "referrer", "http-referer", "http-referrer" -> "Referer"
                    "origin", "http-origin" -> "Origin"
                    else -> continue
                }
                val raw = pair.substringAfter('=', "")
                val decoded = runCatching { URLDecoder.decode(raw.replace("+", "%2B"), "UTF-8") }.getOrDefault(raw)
                if (decoded.isNotBlank() && decoded.length <= 4096 && decoded.all { it in ' '..'~' }) put(name, decoded.trim())
            }
        }
    }
}

/** Inspect only the beginning of the initial response. Never classify HLS child segments as the channel. */
enum class LivePayload(val label: String) {
    HLS("HLS"), DASH("DASH"), TS("MPEG-TS"), HTML("Web page instead of video"), UNKNOWN("Stream");

    companion object {
        fun detect(bytes: ByteArray, contentType: String?): LivePayload {
            if (bytes.size > 188 && bytes[0] == 0x47.toByte() && bytes[188] == bytes[0]) return TS
            val head = bytes.toString(Charsets.UTF_8).trimStart('\uFEFF', ' ', '\t', '\n', '\r')
            if (head.startsWith("#EXTM3U")) return HLS
            if (head.startsWith("<MPD") || (head.startsWith("<?xml") && "<MPD" in head)) return DASH
            if (head.startsWith("<!doctype html", true) || head.startsWith("<html", true)) return HTML
            return when (contentType?.substringBefore(';')?.trim()?.lowercase()) {
                "application/vnd.apple.mpegurl", "application/x-mpegurl", "audio/mpegurl", "audio/x-mpegurl" -> HLS
                "application/dash+xml" -> DASH
                "video/mp2t" -> TS
                else -> UNKNOWN
            }
        }
    }
}
