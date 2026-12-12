package io.github.viren070.aiostreams.exoplayer

import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.TransferListener
import io.github.viren070.aiostreams.playback.LiveNetworkTrace
import java.util.IdentityHashMap

/** Observe actual Media3 transfers; no extra requests and no change to their transport. */
@OptIn(UnstableApi::class)
internal class LiveTransferTrace : TransferListener {
    @Volatile var session = 0L
    private data class Transfer(val session: Long, var first: Boolean = true)
    private val transfers = IdentityHashMap<DataSource, Transfer>()

    @Synchronized override fun onTransferInitializing(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) {
        val id = session
        if (!isNetwork || id == 0L) return
        transfers[source] = Transfer(id)
        LiveNetworkTrace.note(id, "Exo open ${LiveNetworkTrace.origin(dataSpec.uri.toString())} · ${LiveNetworkTrace.format(dataSpec.uri.toString())}")
    }

    @Synchronized override fun onTransferStart(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) {
        val id = transfers[source]?.session ?: return
        LiveNetworkTrace.note(id, "Exo HTTP opened → ${LiveNetworkTrace.origin(source.uri?.toString().orEmpty())}")
    }

    @Synchronized override fun onBytesTransferred(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean, bytesTransferred: Int) {
        val t = transfers[source] ?: return
        if (t.first && bytesTransferred > 0) {
            t.first = false
            LiveNetworkTrace.note(t.session, "Exo first bytes: $bytesTransferred")
        }
    }

    @Synchronized override fun onTransferEnd(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) {
        val t = transfers.remove(source) ?: return
        LiveNetworkTrace.note(t.session, "Exo transfer closed")
    }

    @Synchronized fun reset(id: Long) {
        transfers.clear()
        session = id
    }
}
