package app.tiviate.player

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MimeTypes
import androidx.media3.common.ParserException
import androidx.media3.common.util.UnstableApi
import app.tiviate.core.m3u.LivePayload
import okhttp3.Interceptor
import okhttp3.Response
import java.io.IOException
import java.util.concurrent.atomic.AtomicBoolean

/** Private to one preparation. Replacing a channel also discards its observations. */
@OptIn(UnstableApi::class)
internal class LiveStartup(
    val startedMs: Long,
    private val expected: String?,
    private val allowCorrection: Boolean,
    val alternate: Boolean,
) : Interceptor {
    private val first = AtomicBoolean(true)
    @Volatile var status = if (alternate) "Android HTTP" else "Connecting"
        private set
    @Volatile var refused = false
        private set

    override fun intercept(chain: Interceptor.Chain): Response {
        // An application interceptor sees the final response after redirects.
        // The remaining requests can be HLS variants, segments or keys.
        val initial = first.compareAndSet(true, false)
        val response = try {
            chain.proceed(chain.request())
        } catch (e: IOException) {
            if (initial) status = when (e) {
                is java.net.UnknownHostException -> "DNS failure"
                is javax.net.ssl.SSLException -> "TLS failure"
                is java.net.SocketTimeoutException -> "Connection timed out"
                else -> "Connection failed"
            }
            throw e
        }
        if (!response.isSuccessful) {
            refused = true
            status = "HTTP ${response.code}"
            return response
        }
        if (!initial) return response
        status = "HTTP ${response.code} · waiting for data"
        try {
            // Peek leaves the stream untouched and adds no probe request or second provider connection.
            val kind = LivePayload.detect(response.peekBody(384).bytes(), response.header("Content-Type"))
            status = "HTTP ${response.code} · ${kind.label}"
            if (kind == LivePayload.HTML) throw WebPage()
            val actual = when (kind) {
                LivePayload.HLS -> MimeTypes.APPLICATION_M3U8
                LivePayload.DASH -> MimeTypes.APPLICATION_MPD
                LivePayload.TS -> MimeTypes.VIDEO_MP2T
                else -> null
            }
            if (allowCorrection && actual != null && actual != (expected ?: MimeTypes.VIDEO_MP2T)) {
                throw ChangeType(actual)
            }
            return response
        } catch (error: Throwable) {
            response.close()
            throw error
        }
    }

    // Media3 treats parser failures as non-retriable. The owner can promptly rebuild the
    // correct media source at the original address instead of repeatedly loading the wrong one.
    class ChangeType(val mime: String) : ParserException("Live stream type changed", null, false, C.DATA_TYPE_MEDIA)
    class WebPage : ParserException("Expected video but received HTML", null, true, C.DATA_TYPE_MEDIA)
}
