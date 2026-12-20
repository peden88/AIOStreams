package io.github.viren070.aiostreams.renderer

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.core.content.edit
import io.github.aiostreams.renderer.RendererView
import java.io.File
import java.io.IOException

/**
 * Whether our own renderer shows the page in place of the WebView, as it does on a TV able to run it
 * unless turned off. Each keeps the page's storage in a place of its own, so a change takes it along.
 */
class RendererChoice(
    private val context: Context,
    tv: Boolean,
    preferWebView: Boolean = false,
    webViewUsable: () -> Boolean,
) {
    private val saved = context.getSharedPreferences("renderer", Context.MODE_PRIVATE)
    private val handedOver = File(context.filesDir, "page-storage.json")
    private val main = Handler(Looper.getMainLooper())
    private val settled = Runnable(::worked)

    val offered = tv && RendererView.isSupported(context)
    val chosen get() = offered && saved.getBoolean(CHOSEN, false)

    /** The page has run in the WebView with nothing chosen. */
    val moveDue get() = offered && !saved.contains(CHOSEN)

    init {
        if (offered && preferWebView && !saved.getBoolean(WEBVIEW_DEFAULT_APPLIED, false)) {
            // On Performance, move existing TV installs off the experimental renderer once.
            // Keep it available on devices without a compatible WebView or after explicit opt-in.
            if (runCatching(webViewUsable).getOrDefault(false)) {
                try {
                    val storage = if (chosen) RendererView.savedStorage(context) else null
                    saveChoice(false, storage, markWebViewDefault = true)
                } catch (error: IOException) {
                    // Do not strand the existing settings or fail boot if the transfer cannot be saved.
                    Log.w("RendererChoice", "Could not move page storage to WebView", error)
                }
            } else if (moveDue) {
                choose(true, null)
            }
        } else if (moveDue && (!File(context.dataDir, "app_webview").exists() || !webViewUsable())) {
            // Nothing to hand over from a WebView that never ran or can't start.
            choose(true, null)
        }
    }

    /** Whether the last starts all ended within moments, as a crash in native code leaves no other trace. */
    val keepsFailing get() = saved.getInt(STARTS, 0) >= MOST_FAILURES

    /** Takes effect as the next page starts, which is given `storage`. */
    fun choose(own: Boolean, storage: String?) = saveChoice(own, storage)

    private fun saveChoice(own: Boolean, storage: String?, markWebViewDefault: Boolean = false) {
        if (storage != null) handedOver.writeText(storage)
        saved.edit(commit = true) {
            putBoolean(CHOSEN, own)
            if (markWebViewDefault) putBoolean(WEBVIEW_DEFAULT_APPLIED, true)
            remove(STARTS)
        }
    }

    fun giveUp() = choose(false, RendererView.savedStorage(context))

    fun takeStorage(): String? {
        if (!handedOver.exists()) return null
        return handedOver.readText().also { handedOver.delete() }
    }

    /** Counts as a failed start unless the page is still there a little later, or is left before that. */
    fun starting() {
        saved.edit(commit = true) { putInt(STARTS, saved.getInt(STARTS, 0) + 1) }
        main.postDelayed(settled, SETTLED_MS)
    }

    fun worked() {
        main.removeCallbacks(settled)
        saved.edit { remove(STARTS) }
    }

    private companion object {
        const val CHOSEN = "chosen"
        const val WEBVIEW_DEFAULT_APPLIED = "performance_webview_default_1"
        const val STARTS = "starts"
        const val MOST_FAILURES = 2
        const val SETTLED_MS = 60_000L
    }
}
