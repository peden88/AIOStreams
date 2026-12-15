package io.github.viren070.aiostreams

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import io.github.viren070.aiostreams.playback.LoadRequest

/** Only the Tivi build calls remember. Never persists or logs the live request. */
internal object TiviReference {
    private const val TTL = 5 * 60 * 1000L
    private val handler = Handler(Looper.getMainLooper())
    private var request: LoadRequest? = null
    private var recorded = 0L
    private val expire = Runnable { request = null }

    fun remember(value: LoadRequest) {
        if (!value.live) return
        request = value
        recorded = SystemClock.elapsedRealtime()
        handler.removeCallbacks(expire)
        handler.postDelayed(expire, TTL)
    }

    fun current(): LoadRequest? =
        request?.takeIf { SystemClock.elapsedRealtime() - recorded < TTL }
}
