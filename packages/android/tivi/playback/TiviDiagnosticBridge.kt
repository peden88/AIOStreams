package app.tiviate.player

import android.app.Activity
import android.content.Intent
import android.view.View
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.PlayerView
import app.tiviate.data.AppSettings
import app.tiviate.data.sync.HttpClients
import okhttp3.OkHttpClient

/** One-shot, process-local handoff. No provider URL or credentials in an Intent or saved state. */
class TiviDiagnosticInput(
    val url: String, val headers: Map<String, String>, val settings: AppSettings, val http: OkHttpClient,
)

object TiviDiagnosticBridge {
    private var pending: TiviDiagnosticInput? = null

    fun open(activity: Activity, input: TiviDiagnosticInput): Boolean {
        pending = input
        return try {
            activity.startActivity(Intent().setClassName(activity, "io.github.viren070.aiostreams.TiviDiagnosticActivity"))
            true
        } catch (_: android.content.ActivityNotFoundException) {
            pending = null
            false
        }
    }

    fun take(): TiviDiagnosticInput? = pending.also { pending = null }
}

/** The actual Tiviate engine, isolated from the guide's controller for the A/B test. */
@UnstableApi
class TiviDiagnosticNative(activity: Activity, input: TiviDiagnosticInput) {
    private val engine = Media3Engine(activity, input.http, input.settings.copy(liveRewind = false))
    private val playerView = PlayerView(activity).apply { useController = false }
    val view: View get() = playerView

    init { engine.bindView(playerView) }

    fun play(url: String, headers: Map<String, String>) {
        val agent = headers.entries.firstOrNull { it.key.equals("User-Agent", true) }?.value ?: HttpClients.defaultUserAgent
        engine.play(url, headers.filterKeys { !it.equals("User-Agent", true) }, agent, "diagnostic-live")
    }

    fun status(): String {
        val state = engine.state.value
        return when {
            state.isPlaying -> "Playing"
            state.issue != null -> "Failed: " + (state.issueDetail ?: "playback error")
            else -> state.notice ?: if (state.isBuffering) "Buffering" else "Opening"
        }
    }

    fun playing() = engine.state.value.isPlaying
    fun failed() = engine.state.value.issue != null

    fun release() {
        engine.stop()
        playerView.player = null
        engine.release()
    }
}
