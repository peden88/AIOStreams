package stream.aiotivi

import androidx.compose.runtime.*
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit

class RowState(val shelf: Shelf) {
    var items by mutableStateOf<List<Media>>(emptyList())
    var offset by mutableStateOf<Int?>(0)
    var loading by mutableStateOf(false)
    var error by mutableStateOf("")
}

fun mergePage(before: List<Media>, next: Batch): Batch {
    val unique = (before + next.cards).distinctBy { it.id }
    return Batch(unique, if (unique.size == before.size) null else next.next)
}

/** All state belongs to one profile. Catalogue work never occupies the detail slots. */
class Browser(val api: Api) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val slots = Semaphore(3)
    private val details = object : LinkedHashMap<String, Media>(64, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Media>?) = size > 64
    }
    private var previewJob: Job? = null
    private var listing: Job? = null
    var rows by mutableStateOf<List<RowState>>(emptyList())
    var libraryError by mutableStateOf("")
    var loading by mutableStateOf(true)
    var selected by mutableStateOf<Media?>(null)
    var preview by mutableStateOf<Media?>(null)
    var generation by mutableIntStateOf(0)

    init { refresh() }
    fun close() { scope.cancel() }
    fun refresh() {
        scope.coroutineContext.cancelChildren()
        generation++
        preview = null
        selected = null
        details.clear()
        rows = listOf(RowState(RESUME), RowState(NEXT))
        rows.forEach { load(it) }
        libraryError = ""
        loading = true
        listing = scope.launch {
            try {
                val libraries = withContext(Dispatchers.IO) { api.libraries() }
                rows = rows + libraries.map(::RowState)
                rows.drop(2).take(3).forEach { load(it) }
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) { libraryError = e.explain() }
            finally { if (isActive) loading = false }
        }
    }
    fun load(row: RowState) {
        val offset = row.offset ?: return
        if (row.loading) return
        row.error = ""
        row.loading = true
        scope.launch {
            try {
                val page = slots.withPermit { withContext(Dispatchers.IO) { api.shelf(row.shelf, offset) } }
                val result = mergePage(row.items, page)
                row.items = result.cards
                row.offset = result.next
                if (selected == null) result.cards.firstOrNull()?.let { focus(it) }
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) { row.error = e.explain() }
            finally { row.loading = false }
        }
    }
    fun near(row: RowState) {
        val start = rows.indexOf(row)
        if (start < 0) return
        for (index in start..minOf(start + 2, rows.lastIndex)) {
            val next = rows[index]
            if (next.offset == 0 && next.error.isEmpty()) load(next)
        }
    }

    private suspend fun info(media: Media): Media {
        details[media.titleId]?.let { return it }
        val value = withContext(Dispatchers.IO) { api.detail(media.titleId) } ?: return media
        details[media.titleId] = value
        return value
    }

    fun focus(media: Media) {
        if (selected == media) return
        previewJob?.cancel()
        selected = media
        preview = details[media.titleId] ?: media
        if (details.containsKey(media.titleId)) return
        previewJob = scope.launch {
            delay(220)
            try {
                val ready = info(media)
                if (selected == media) preview = ready
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) { /* The card still has useful text. */ }
        }
    }
    suspend fun open(media: Media): Media {
        previewJob?.cancel()
        val result = info(media)
        if (selected == media) preview = result
        return result
    }
}
