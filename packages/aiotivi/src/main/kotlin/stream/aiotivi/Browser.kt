package stream.aiotivi

import androidx.compose.runtime.*
import android.content.SharedPreferences
import org.json.JSONArray
import java.security.MessageDigest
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
class Browser(val api: Api, private val preferences: SharedPreferences? = null) {
    val settings = NativePreferences(preferences)
    var favourites by mutableStateOf(RowState(FAVOURITES))
        private set
    private val pinKey = "pins-" + MessageDigest.getInstance("SHA-256")
        .digest((api.base + "\n" + api.account?.user?.id.orEmpty()).toByteArray()).joinToString("") { "%02x".format(it) }
    private var pinIds by mutableStateOf(runCatching {
        val a = JSONArray(preferences?.getString(pinKey, "[]") ?: "[]")
        (0 until a.length()).map { a.getString(it) }.distinct().take(100)
    }.getOrDefault(emptyList()))
    private var pinJob: Job? = null
    private var releaseJob: Job? = null
    private var releaseLoadingId:String?=null
    private val releaseChecked=mutableSetOf<String>()
    private fun readHistory(): List<String> = runCatching {
        val a=JSONArray(preferences?.getString(pinKey+"-search","[]") ?: "[]")
        (0 until a.length()).map { a.getString(it) }.take(12)
    }.getOrDefault(emptyList())
    var searches by mutableStateOf(readHistory())
        private set
    fun rememberSearch(query:String) {
        val clean=query.trim().take(120)
        if(clean.isBlank()) return
        searches=(listOf(clean)+searches.filterNot { it.equals(clean,true) }).take(12)
        preferences?.edit()?.putString(pinKey+"-search",JSONArray(searches).toString())?.apply()
    }
    fun clearSearches() {
        searches=emptyList()
        preferences?.edit()?.remove(pinKey+"-search")?.apply()
    }
    fun lastVersion(id:String):String = preferences?.getString(pinKey+"-version-"+id,"").orEmpty()
    fun rememberVersion(id:String,version:String) {
        if(version.isNotBlank()) preferences?.edit()?.putString(pinKey+"-version-"+id,version)?.apply()
    }
    fun trackPreference(titleId:String,type:String):String = preferences?.getString(pinKey+"-track-"+type+"-"+titleId,"").orEmpty()
    fun rememberTrack(titleId:String,type:String,language:String) {
        preferences?.edit()?.putString(pinKey+"-track-"+type+"-"+titleId,language.take(32))?.apply()
    }
    var playbackDiagnostics by mutableStateOf("")
        private set
    fun saveDiagnostics(value:String) { playbackDiagnostics=value.take(600) }

    fun isPinned(media: Media) = media.titleId in pinIds
    fun togglePin(media: Media) {
        val id = media.titleId
        val removing = id in pinIds
        if (!removing && pinIds.size >= 100) return
        pinIds = if (removing) pinIds - id else pinIds + id
        preferences?.edit()?.putString(pinKey, JSONArray(pinIds).toString())?.apply()
        if (!removing && media.id == id) details[id] = media
        refreshPins()
    }
    private fun warmRelease(media:Media) {
        if(media.titleId !in pinIds || !settings.flag("pinCountdown",true) || media.titleId in releaseChecked || releaseLoadingId==media.titleId && releaseJob?.isActive==true) return
        releaseJob?.cancel()
        releaseLoadingId=media.titleId
        releaseJob=scope.launch {
            delay(250)
            try {
                val date=detailSlots.withPermit { withContext(Dispatchers.IO) { api.nextReleaseDate(media.titleId) } }
                releaseChecked.add(media.titleId)
                val row=rows.firstOrNull { it.shelf==PINNED } ?: return@launch
                row.items=row.items.map { if(it.titleId==media.titleId) it.copy(nextAirDate=date) else it }
            } catch(e:CancellationException) { throw e } catch(_:Exception) {}
        }
    }
    private fun refreshPins() {
        pinJob?.cancel()
        val existing = rows.firstOrNull { it.shelf == PINNED }
        if (pinIds.isEmpty()) {
            rows = rows.filterNot { it.shelf == PINNED }
            return
        }
        val row = existing ?: RowState(PINNED).also {
            it.offset = null
            rows = rows.take(2) + it + rows.drop(2)
        }
        val ids = pinIds
        val known = (row.items + details.values).associateBy { it.titleId }
        row.items = ids.mapNotNull { known[it] }
        row.error = ""
        row.loading = true
        pinJob = scope.launch {
            val found = mutableListOf<Media>()
            var failed = false
            try {
                for (id in ids) {
                    val media = known[id] ?: try {
                        slots.withPermit { withContext(Dispatchers.IO) { api.detail(id) } }
                    } catch (e: CancellationException) { throw e }
                    catch (_: Exception) { failed = true; null }
                    if (media != null) found.add(media) else failed = true
                }
                if (isActive) {
                    row.items = found
                    found.firstOrNull()?.let { warmRelease(it) }
                    row.error = if (failed) "Some pinned shows could not be loaded." else ""
                }
            } finally { if (isActive) row.loading = false }
        }
    }
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val slots = Semaphore(3)
    private val detailSlots = Semaphore(2)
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
        releaseChecked.clear()
        releaseLoadingId=null
        favourites = RowState(FAVOURITES)
        rows = listOf(RowState(RESUME), RowState(NEXT))
        rows.forEach { load(it) }
        refreshPins()
        libraryError = ""
        loading = true
        listing = scope.launch {
            try {
                val libraries = withContext(Dispatchers.IO) { api.libraries() }
                rows = rows + libraries.map(::RowState)
                rows.filter { it.shelf != RESUME && it.shelf != NEXT && it.shelf != PINNED }.take(3).forEach { load(it) }
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) { libraryError = e.explain() }
            finally { if (isActive) loading = false }
        }
    }
    fun load(row: RowState) {
        if (row.shelf == PINNED) { refreshPins(); return }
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
                if (selected == null && row.shelf != FAVOURITES) result.cards.firstOrNull()?.let { focus(it) }
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) { row.error = e.explain() }
            finally { row.loading = false }
        }
    }
    fun near(row: RowState) {
        val start = rows.indexOf(row)
        if (start < 0) return
        for (index in start..minOf(start + settings.lookahead, rows.lastIndex)) {
            val next = rows[index]
            if (next.offset == 0 && next.error.isEmpty()) load(next)
        }
    }

    private suspend fun info(media: Media): Media {
        details[media.titleId]?.let { return it }
        val value = detailSlots.withPermit { withContext(Dispatchers.IO) { api.detail(media.titleId) } } ?: return media
        details[media.titleId] = value
        return value
    }

    fun focus(media: Media) {
        warmRelease(media)
        if (selected?.id == media.id && selected?.titleId==media.titleId) return
        previewJob?.cancel()
        selected = media
        preview = details[media.titleId] ?: media
        if (details.containsKey(media.titleId) || !settings.flag("prefetch", true)) return
        previewJob = scope.launch {
            delay(settings.focusDelay.toLong())
            try {
                val ready = info(media)
                if (selected == media) preview = ready
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) { /* The card still has useful text. */ }
        }
    }
    fun updateMedia(media: Media) {
        if(media.id==media.titleId) details[media.id]=media else details.remove(media.titleId)
        for(row in rows+favourites) {
            row.items=row.items.map { if(it.id==media.id) media else it }
                .filterNot { (row.shelf==FAVOURITES && it.id==media.id && !media.favourite) ||
                    ((row.shelf==RESUME || row.shelf==NEXT) && it.id==media.id && media.played) }
        }
        if(media.favourite && favourites.items.none { it.id==media.id }) favourites.items=listOf(media)+favourites.items
        if(selected?.id==media.id) selected=media
        if(preview?.id==media.id) preview=media
    }
    suspend fun open(media: Media): Media {
        previewJob?.cancel()
        val result = info(media)
        if (selected == media) preview = result
        return result
    }
}
