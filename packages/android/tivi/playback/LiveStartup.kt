package app.tiviate.player

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MimeTypes
import androidx.media3.common.ParserException
import androidx.media3.common.util.UnstableApi
import app.tiviate.core.m3u.LivePayload
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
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
    @Volatile var status = "Connecting"
        private set
    @Volatile var refused = false
        private set

    fun report(): String {
        val stack = if (alternate) "OkHttp" else "Android"
        val format = when (expected) {
            MimeTypes.APPLICATION_M3U8 -> "HLS"
            MimeTypes.VIDEO_MP2T -> "TS"
            else -> "Auto"
        }
        return "$stack · $format · $status"
    }

    // Inspect bytes already being delivered to the player, without opening a second connection.
    fun observe(factory: HttpDataSource.Factory): DataSource.Factory = DataSource.Factory {
        val source = factory.createDataSource()
        object : DataSource by source {
            private var inspect = false
            private var count = 0
            private val prefix by lazy { ByteArray(384) }

            override fun open(dataSpec: DataSpec): Long {
                inspect = first.compareAndSet(true, false)
                if (!inspect) return source.open(dataSpec)
                status = "Waiting for response"
                try {
                    val length = source.open(dataSpec)
                    val redirected = if (source.uri != dataSpec.uri) "Redirect · " else ""
                    status = "${redirected}HTTP ${source.responseCode} · waiting for data"
                    return length
                } catch (e: HttpDataSource.InvalidResponseCodeException) {
                    refused = true
                    status = "HTTP ${e.responseCode}"
                    throw e
                } catch (e: IOException) {
                    status = if (timedOut(e)) "Opening timed out" else "Open failed"
                    throw e
                }
            }

            override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
                val n = try {
                    source.read(buffer, offset, length)
                } catch (e: IOException) {
                    if (timedOut(e)) status = "Read timed out"
                    throw e
                }
                if (inspect && n > 0) {
                    val take = minOf(n, prefix.size - count)
                    buffer.copyInto(prefix, count, offset, offset + take)
                    count += take
                    if (count >= 189 || (count >= 7 && prefix[0] == '#'.code.toByte())) {
                        val kind = LivePayload.detect(prefix.copyOf(count), null)
                        if (kind != LivePayload.UNKNOWN || count == prefix.size) {
                            inspect = false
                            status = status.substringBefore("waiting for data") + kind.label
                            checkType(kind)
                        }
                    }
                }
                return n
            }
        }
    }

    private fun timedOut(e: IOException) =
        generateSequence<Throwable>(e) { it.cause }.any { it is java.net.SocketTimeoutException }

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
            checkType(kind)
            return response
        } catch (error: Throwable) {
            response.close()
            throw error
        }
    }

    private fun checkType(kind: LivePayload) {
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
    }

    // Media3 treats parser failures as non-retriable. The owner can promptly rebuild the
    // correct media source at the original address instead of repeatedly loading the wrong one.
    class ChangeType(val mime: String) : ParserException("Live stream type changed", null, false, C.DATA_TYPE_MEDIA)
    class WebPage : ParserException("Expected video but received HTML", null, true, C.DATA_TYPE_MEDIA)
}
