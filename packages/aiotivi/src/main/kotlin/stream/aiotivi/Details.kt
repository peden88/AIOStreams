package stream.aiotivi

import androidx.compose.foundation.*
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import kotlinx.coroutines.*

@Composable fun Details(browser: Browser, card: Media, back: () -> Unit) {
    val initial = remember { FocusRequester() }
    val scope = rememberCoroutineScope()
    var versionItem by remember { mutableStateOf<Media?>(null) }
    var related by remember { mutableStateOf<List<Media>>(emptyList()) }
    var collectionNext by remember { mutableStateOf<Int?>(null) }
    var collectionOffset by remember { mutableIntStateOf(0) }
    var secondaryProblem by remember { mutableStateOf("") }
    var secondaryLoading by remember { mutableStateOf(false) }
    var editBusy by remember { mutableStateOf(false) }
    var confirmEpisode by remember { mutableStateOf<Media?>(null) }
    var focusAfterVersion by remember { mutableIntStateOf(0) }
    var returnEpisode by remember { mutableStateOf<String?>(null) }
    val detailList=rememberLazyListState()
    var selectedRelated by remember { mutableStateOf<Media?>(null) }
    var title by remember { mutableStateOf(card) }
    var fullSynopsis by remember { mutableStateOf(false) }
    var seasons by remember { mutableStateOf<List<Shelf>>(emptyList()) }
    var season by remember { mutableStateOf(card.season) }
    var episodes by remember { mutableStateOf<List<Media>>(emptyList()) }
    var next by remember { mutableStateOf<Int?>(null) }
    var offset by remember { mutableIntStateOf(0) }
    var expanded by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf("") }
    var episodeProblem by remember { mutableStateOf("") }
    var retry by remember { mutableIntStateOf(0) }
    var pageRetry by remember { mutableIntStateOf(0) }
    var waiting by remember { mutableStateOf(true) }
    var fetching by remember { mutableStateOf(false) }
    val show = card.type == "Series" || card.series.isNotEmpty()
    fun selectSeason(id: String) {
        if (season == id) return
        season = id
        episodes = emptyList()
        next = null
        offset = 0
        episodeProblem = ""
    }
    fun more() {
        val page = next ?: return
        if (!fetching && page != offset) offset = page
    }
    fun changeState(media: Media, favourite: Boolean) {
        if(editBusy) return
        editBusy=true
        problem=""
        scope.launch {
            try {
                withContext(Dispatchers.IO) {
                    if(favourite) browser.api.setFavourite(media.id,!media.favourite)
                    else browser.api.setWatched(media.id,!media.played)
                }
                val updated=if(favourite) media.copy(favourite=!media.favourite) else media.copy(played=!media.played,progress=0f,positionMs=0L)
                if(title.id==media.id) title=updated
                episodes=episodes.map { if(it.id==media.id) updated else it }
                browser.updateMedia(updated)
            } catch(e:CancellationException) { throw e }
            catch(e:Exception) { problem=e.explain() }
            finally { editBusy=false }
        }
    }
    BackHandler {
        when {
            versionItem!=null -> { versionItem=null; focusAfterVersion++ }
            selectedRelated!=null -> { selectedRelated=null; focusAfterVersion++ }
            else -> back()
        }
    }
    LaunchedEffect(focusAfterVersion) {
        withFrameNanos {}
        val index=episodes.indexOfFirst { it.id==returnEpisode }
        if(index>=0) detailList.scrollToItem(3+if(expanded) index/3 else 0)
        else runCatching { initial.requestFocus() }
    }
    LaunchedEffect(card.titleId,collectionOffset,retry) {
        secondaryLoading=true; secondaryProblem=""
        try {
            delay(180)
            if(card.type=="BoxSet") {
                val page=withContext(Dispatchers.IO) { browser.api.collection(card.titleId,collectionOffset) }
                val merged=mergePage(if(collectionOffset==0) emptyList() else related,page)
                related=merged.cards; collectionNext=merged.next
            } else if(show || card.type=="Movie") {
                related=withContext(Dispatchers.IO) { browser.api.similar(card.titleId) }.filterNot { it.id==card.titleId }
            }
        } catch(e:CancellationException) { throw e }
        catch(e:Exception) { secondaryProblem=e.explain() }
        finally { secondaryLoading=false }
    }
    LaunchedEffect(retry) {
        problem = ""
        waiting = true
        try { title = browser.open(card) }
        catch (e: CancellationException) { throw e }
        catch (e: Exception) { problem = e.explain() }
        finally { waiting = false }
    }
    LaunchedEffect(retry, show) {
        if (show) try {
            val list = withContext(Dispatchers.IO) { browser.api.seasons(card.titleId) }
            seasons = list
            if (list.none { it.id == season }) selectSeason(list.firstOrNull()?.id.orEmpty())
        } catch (e: CancellationException) { throw e }
        catch (e: Exception) { problem = e.explain() }
    }
    LaunchedEffect(season, offset, pageRetry) {
        val id = season
        if (id.isEmpty() || !show) return@LaunchedEffect
        fetching = true
        episodeProblem = ""
        try {
            val page = withContext(Dispatchers.IO) { browser.api.episodePage(card.titleId, id, offset) }
            val result = mergePage(if (offset == 0) emptyList() else episodes, page)
            episodes = result.cards
            next = result.next
        } catch (e: CancellationException) { throw e }
        catch (e: Exception) { episodeProblem = e.explain() }
        finally { fetching = false }
    }

    if(fullSynopsis) AlertDialog(onDismissRequest={fullSynopsis=false},title={Text(title.name)},
        text={Text(title.overview.ifBlank { card.overview },Modifier.heightIn(max=340.dp).verticalScroll(rememberScrollState()))},
        confirmButton={Action("Close") { fullSynopsis=false }})
    val pendingEdit=confirmEpisode
    if(pendingEdit!=null) AlertDialog(onDismissRequest={confirmEpisode=null},title={Text(pendingEdit.episodeLabel)},
        text={Text(if(pendingEdit.played) "Mark this episode unwatched?" else "Mark this episode watched?")},
        confirmButton={Action("Confirm") { confirmEpisode=null; changeState(pendingEdit,false) }},
        dismissButton={Action("Cancel") { confirmEpisode=null }})
    val activeRelated=selectedRelated
    if(activeRelated!=null) {
        key(activeRelated.id) { Details(browser,activeRelated) { selectedRelated=null; focusAfterVersion++ } }
        return
    }
    val version=versionItem
    if(version!=null) {
        VersionPicker(browser,version,finished=back) { versionItem=null; focusAfterVersion++ }
        return
    }
    BoxWithConstraints(Modifier.fillMaxSize().background(Ink)) {
        val headerHeight = maxHeight * .82f
        val posterWidth = (maxWidth * .17f).coerceAtMost(180.dp)
        val episodeWidth = ((maxWidth - 78.dp) / 3).coerceAtLeast(160.dp)
        LazyColumn(Modifier.fillMaxSize(),state=detailList, contentPadding = PaddingValues(bottom = 30.dp)) {
            item {
                Box(Modifier.fillMaxWidth().heightIn(min = headerHeight)) {
                    val picture = title.backdrop ?: card.backdrop
                    if (picture != null) AsyncImage(picture, null, Modifier.matchParentSize(), contentScale = ContentScale.Crop)
                    Box(Modifier.matchParentSize().background(Brush.horizontalGradient(
                        0f to Ink.copy(alpha = .92f), .45f to Ink.copy(alpha = .62f), 1f to Color.Transparent
                    )).background(Brush.verticalGradient(
                        0f to Ink.copy(alpha = .38f), .42f to Color.Transparent, 1f to Ink)))
                    Column(Modifier.fillMaxWidth().heightIn(min = headerHeight).padding(horizontal = 34.dp, vertical = 16.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Action("Back", Modifier.focusRequester(initial), onClick = back)
                            if (waiting) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = Mint)
                        }
                        Spacer(Modifier.weight(1f, fill = false))
                        Row(Modifier.fillMaxWidth().padding(top = 24.dp, bottom = 10.dp),
                            verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(22.dp)) {
                            Box(Modifier.width(posterWidth).aspectRatio(.67f).clip(RoundedCornerShape(8.dp)).background(Panel)) {
                                val poster = title.poster ?: card.poster
                                if (poster != null) AsyncImage(poster, null, Modifier.matchParentSize(), contentScale = ContentScale.Crop)
                                else Text(title.name, Modifier.align(Alignment.Center).padding(8.dp), fontWeight = FontWeight.Bold)
                            }
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                                TitleLogo(title, Modifier.fillMaxWidth(.66f), fontSize = 29)
                                Text(listOf(title.info, title.status).filter(String::isNotBlank).joinToString("   ·   ").ifBlank { title.type },
                                    color = Muted, fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                if (title.genres.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    title.genres.take(4).forEach { genre ->
                                        Text(genre, Modifier.border(1.dp, Muted.copy(alpha = .65f), RoundedCornerShape(12.dp))
                                            .padding(horizontal = 8.dp, vertical = 3.dp), fontSize = 11.sp, maxLines = 1)
                                    }
                                }
                                Text(title.overview.ifBlank { card.overview }, Modifier.fillMaxWidth(.92f),
                                    fontSize = 14.sp, lineHeight = 20.sp, maxLines = 5, overflow = TextOverflow.Ellipsis)
                                val playTarget=if(show) episodes.firstOrNull { it.id==card.id && !it.played && !it.isUnaired() }
                                    ?: episodes.firstOrNull { !it.played && !it.isUnaired() } else title.takeIf { it.type=="Movie" }
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                    if(playTarget!=null) Action(if(playTarget.positionMs>0) "▶ Resume" else "▶ Play",
                                        enabled=!waiting) { returnEpisode=null; versionItem=playTarget }
                                    if(title.type=="Movie" || show) {
                                        Action(if(title.favourite) "♥ Favourite" else "♡ Favourite", enabled=!waiting&&!editBusy,
                                            selected=title.favourite) { changeState(title,true) }
                                        if(!show) Action(if(title.played) "✓ Watched" else "Mark watched",enabled=!waiting&&!editBusy) { changeState(title,false) }
                                    }
                                    if(show) Action(if (browser.isPinned(title)) "Unpin show" else "Pin show",
                                        enabled = !waiting && title.id == card.titleId, selected = browser.isPinned(title)) { browser.togglePin(title) }
                                }
                                if(title.overview.length>220) Action("Read synopsis") { fullSynopsis=true }
                            }
                        }
                        Spacer(Modifier.height(12.dp))
                        if (problem.isNotBlank()) Action("Retry  ·  $problem") { retry++ }
                    }
                }
            }
            if (show) {
                item {
                    Text("Episodes", Modifier.padding(start = 34.dp, bottom = 12.dp),
                        fontWeight = FontWeight.SemiBold, fontSize = 20.sp)
                    if (seasons.isNotEmpty()) LazyRow(contentPadding = PaddingValues(horizontal = 32.dp, vertical = 3.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        items(seasons, key = { it.id }) { entry ->
                            var focused by remember { mutableStateOf(false) }
                            Column(Modifier.width(86.dp).onFocusChanged { focused = it.isFocused }.clickable { selectSeason(entry.id) }) {
                                Box(Modifier.fillMaxWidth().aspectRatio(.72f)
                                    .border(2.dp, if (focused) Mint else Color.Transparent, RoundedCornerShape(7.dp))
                                    .padding(3.dp).clip(RoundedCornerShape(5.dp)).background(Panel)) {
                                    val art = entry.poster ?: title.poster
                                    if (art != null) AsyncImage(art, null, Modifier.matchParentSize(), contentScale = ContentScale.Crop)
                                    else Text(entry.name, Modifier.align(Alignment.Center).padding(4.dp), fontSize = 12.sp)
                                }
                                Text(entry.name, Modifier.padding(top = 3.dp), fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Box(Modifier.padding(top = 4.dp).height(2.dp).width(20.dp)
                                    .background(if (season == entry.id) Mint else Color.Transparent))
                            }
                        }
                    }
                }
                item {
                    Row(Modifier.fillMaxWidth().padding(horizontal = 34.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically) {
                        val seasonName = seasons.firstOrNull { it.id == season }?.name.orEmpty()
                        Text(listOf(seasonName, if (episodes.isNotEmpty()) "${episodes.size}${if (next != null) "+" else ""} episodes" else "").filter(String::isNotBlank).joinToString(" · "),
                            fontSize = 13.sp, color = Muted)
                        Spacer(Modifier.weight(1f))
                        if (fetching) CircularProgressIndicator(Modifier.padding(end = 12.dp).size(18.dp), color = Mint, strokeWidth = 2.dp)
                        Action(if (expanded) "Carousel" else "All episodes", enabled = episodes.isNotEmpty()) { expanded = !expanded }
                    }
                }
                if (!expanded) item {
                    key(season) {
                        val listState = rememberLazyListState()
                        LaunchedEffect(card.id, season, episodes.isNotEmpty(),returnEpisode) {
                            val first = episodes.indexOfFirst { it.id == (returnEpisode ?: card.id) }
                            if (first > 0) listState.scrollToItem(first)
                        }
                        LazyRow(state = listState, contentPadding = PaddingValues(horizontal = 32.dp, vertical = 4.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            itemsIndexed(episodes, key = { _, ep -> ep.id }) { index, ep ->
                                EpisodeCard(ep, episodeWidth, { returnEpisode=ep.id; versionItem=ep }, { confirmEpisode=ep }, editBusy, browser.settings,returnEpisode==ep.id,{returnEpisode=null}) { if (index >= episodes.size - 4 && episodeProblem.isEmpty()) more() }
                            }
                            if (next != null && !fetching) item { Action("More episodes") { more() } }
                        }
                    }
                } else {
                    items(episodes.chunked(3), key = { it.first().id }) { group ->
                        Row(Modifier.padding(horizontal = 32.dp, vertical = 5.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            group.forEach { ep ->
                                EpisodeCard(ep, episodeWidth, { returnEpisode=ep.id; versionItem=ep }, { confirmEpisode=ep }, editBusy, browser.settings,returnEpisode==ep.id,{returnEpisode=null}) {
                                    if (episodes.indexOf(ep) >= episodes.size - 4 && episodeProblem.isEmpty()) more()
                                }
                            }
                        }
                    }
                    if (next != null && !fetching) item { Box(Modifier.padding(start = 34.dp)) { Action("More episodes") { more() } } }
                }
                if (episodeProblem.isNotEmpty()) item {
                    Box(Modifier.padding(start = 34.dp)) { Action("Retry episodes · $episodeProblem") { pageRetry++ } }
                }
            }
            if (title.people.isNotEmpty()) item {
                Text("Cast", Modifier.padding(start = 34.dp, top = 24.dp, bottom = 12.dp),
                    fontWeight = FontWeight.SemiBold, fontSize = 20.sp)
                LazyRow(contentPadding = PaddingValues(horizontal = 34.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    items(title.people) { person ->
                        var focused by remember { mutableStateOf(false) }
                        Column(Modifier.width(84.dp).onFocusChanged { focused = it.isFocused }.focusable(),
                            horizontalAlignment = Alignment.CenterHorizontally) {
                            Box(Modifier.size(72.dp).border(2.dp, if (focused) Mint else Color.Transparent, CircleShape)
                                .padding(3.dp).clip(CircleShape).background(Panel)) {
                                if (person.image != null) AsyncImage(person.image, null, Modifier.matchParentSize(), contentScale = ContentScale.Crop)
                                else Text(person.name.take(1), Modifier.align(Alignment.Center), fontSize = 24.sp)
                            }
                            Text(person.name, fontSize = 11.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            if (person.role.isNotBlank()) Text(person.role, fontSize = 10.sp, color = Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
            val metadata=listOf("Studios" to title.studios, (if(show) "First aired" else "Released") to title.airDate, "Country" to title.countries).filter { it.second.isNotBlank() }
            if(metadata.isNotEmpty()) item {
                Column(Modifier.padding(horizontal=34.dp,vertical=20.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
                    Text("Details",fontSize=20.sp,fontWeight=FontWeight.SemiBold)
                    Row(horizontalArrangement=Arrangement.spacedBy(22.dp)) {
                        metadata.forEach { (label,value) ->
                            Column(Modifier.weight(1f)) {
                                Text(label.uppercase(),fontSize=11.sp,color=Muted)
                                Text(value,fontSize=14.sp,maxLines=3,overflow=TextOverflow.Ellipsis)
                            }
                        }
                    }
                }
            }
            if(related.isNotEmpty() || secondaryLoading || secondaryProblem.isNotBlank()) item {
                Column(Modifier.fillMaxWidth().padding(vertical=20.dp)) {
                    Text(if(card.type=="BoxSet") "Collection" else "Similar titles",Modifier.padding(start=34.dp,bottom=12.dp),
                        fontSize=20.sp,fontWeight=FontWeight.SemiBold)
                    LazyRow(contentPadding=PaddingValues(horizontal=32.dp),horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                        items(related,key={it.id}) { m -> RelatedCard(m) { selectedRelated=m } }
                        if(collectionNext!=null && !secondaryLoading) item { Action("More titles") { collectionOffset=collectionNext!! } }
                    }
                    if(secondaryLoading) LinearProgressIndicator(Modifier.padding(34.dp).width(100.dp),color=Mint)
                    if(secondaryProblem.isNotBlank()) Box(Modifier.padding(start=34.dp)) { Action("Retry related titles") { retry++ } }
                }
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable private fun EpisodeCard(episode: Media, width: androidx.compose.ui.unit.Dp, play: () -> Unit, mark: () -> Unit,
    busy:Boolean, prefs:NativePreferences, restore:Boolean=false, restored:()->Unit={}, focused: () -> Unit) {
    val requester=remember { FocusRequester() }
    LaunchedEffect(restore) { if(restore) { withFrameNanos {}; if(runCatching { requester.requestFocus() }.getOrDefault(false)) restored() } }
    var active by remember { mutableStateOf(false) }
    Column(Modifier.width(width).focusRequester(requester).onFocusChanged {
        active = it.isFocused
        if (active) focused()
    }.combinedClickable(enabled=!busy,onClick=play,onLongClick=mark), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f)
            .border(2.dp, if (active) Mint else Color.Transparent, RoundedCornerShape(7.dp))
            .padding(3.dp).clip(RoundedCornerShape(5.dp)).background(Panel)) {
            val art = episode.thumbnail ?: episode.backdrop
            if (art != null) AsyncImage(art, null, Modifier.matchParentSize(), contentScale = ContentScale.Crop)
            else Text(episode.episodeName.ifBlank { episode.name }, Modifier.align(Alignment.Center).padding(8.dp), maxLines = 3)
            if (episode.played && prefs.flag("watched",true)) Text("✓", Modifier.align(Alignment.TopEnd).padding(6.dp)
                .clip(CircleShape).background(Mint).padding(horizontal = 6.dp, vertical = 3.dp), fontSize = 12.sp, color = Ink)
            if (episode.progress > 0f && prefs.flag("progress",true)) Box(Modifier.align(Alignment.BottomStart).fillMaxWidth(episode.progress).height(4.dp).background(Mint))
        }
        Text(episode.episodeLabel.ifBlank { episode.episodeName.ifBlank { episode.name } },
            Modifier.padding(horizontal = 3.dp), fontSize = 13.sp, fontWeight = FontWeight.SemiBold,
            maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(listOf(episode.airDate, episode.minutes.takeIf { it > 0 }?.let { "${it}m" }.orEmpty()).filter(String::isNotBlank).joinToString(" · "),
            Modifier.padding(horizontal = 3.dp), fontSize = 11.sp, color = Muted, maxLines = 1)
        Text(episode.overview, Modifier.padding(horizontal = 3.dp), fontSize = 12.sp,
            lineHeight = 16.sp, minLines = 3, maxLines = 3, overflow = TextOverflow.Ellipsis, color = Muted)
    }
}

private fun Media.isUnaired():Boolean = runCatching {
    airDate.isNotBlank() && java.time.LocalDate.parse(airDate).isAfter(java.time.LocalDate.now())
}.getOrDefault(false)

@Composable private fun RelatedCard(media:Media,open:()->Unit) {
    var active by remember { mutableStateOf(false) }
    Column(Modifier.width(100.dp).onFocusChanged { active=it.isFocused }.clickable(onClick=open)) {
        Box(Modifier.fillMaxWidth().aspectRatio(.67f).border(2.dp,if(active) Mint else Color.Transparent,RoundedCornerShape(7.dp))
            .padding(3.dp).clip(RoundedCornerShape(5.dp)).background(Panel)) {
            if(media.poster!=null) AsyncImage(media.poster,null,Modifier.matchParentSize(),contentScale=ContentScale.Crop)
            else Text(media.name,Modifier.align(Alignment.Center).padding(8.dp),fontSize=12.sp,maxLines=3)
        }
        Text(media.name,fontSize=12.sp,maxLines=1,overflow=TextOverflow.Ellipsis)
    }
}
