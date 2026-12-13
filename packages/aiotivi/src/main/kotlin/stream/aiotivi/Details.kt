package stream.aiotivi

import androidx.compose.foundation.background
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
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
    var title by remember { mutableStateOf(card) }
    var seasons by remember { mutableStateOf<List<Shelf>>(emptyList()) }
    var season by remember { mutableStateOf(card.season) }
    var episodes by remember { mutableStateOf<List<Media>>(emptyList()) }
    var picked by remember { mutableStateOf<Media?>(null) }
    var problem by remember { mutableStateOf("") }
    var retry by remember { mutableIntStateOf(0) }
    var waiting by remember { mutableStateOf(true) }
    val show = card.type == "Series" || card.series.isNotEmpty()
    LaunchedEffect(Unit) { initial.requestFocus() }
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
            if (list.none { it.id == season }) season = list.firstOrNull()?.id.orEmpty()
        } catch (e: CancellationException) { throw e }
        catch (e: Exception) { problem = e.explain() }
    }
    var fetching by remember { mutableStateOf(false) }
    LaunchedEffect(retry, season) {
        picked = null
        episodes = emptyList()
        val id = season
        if (id.isEmpty()) return@LaunchedEffect
        fetching = true
        try {
            episodes = withContext(Dispatchers.IO) { browser.api.episodes(card.titleId, id) }
        } catch (e: CancellationException) { throw e }
        catch (e: Exception) { problem = e.explain() }
        finally { fetching = false }
    }
    Box(Modifier.fillMaxSize()) {
        val picture = title.backdrop ?: card.backdrop ?: title.poster
        if (picture != null) AsyncImage(picture, null, Modifier.fillMaxHeight().fillMaxWidth(.60f)
            .align(Alignment.CenterEnd), contentScale = ContentScale.Crop)
        Box(Modifier.matchParentSize().background(Brush.horizontalGradient(
            .4f to Ink, 1f to Ink.copy(alpha = .22f))).background(
            Brush.verticalGradient(0f to Color.Transparent, .92f to Ink)))
        Column(Modifier.fillMaxSize().padding(horizontal = 32.dp, vertical = 20.dp),
            verticalArrangement = Arrangement.spacedBy(9.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
                Action("Back", Modifier.focusRequester(initial), onClick = back)
                Text("AIOtivi    /    Browsing preview", color = Mint, fontSize = 13.sp)
                if (waiting || fetching) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
            }
            Text(title.name, fontWeight = FontWeight.Bold, fontSize = 30.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(picked?.episodeLabel?.ifBlank { null } ?: title.info.ifBlank { title.type },
                color = Mint, fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(picked?.overview?.ifBlank { null } ?: title.overview.ifBlank { card.overview },
                Modifier.fillMaxWidth(.68f).weight(1f).verticalScroll(rememberScrollState()),
                fontSize = 15.sp, lineHeight = 21.sp, color = Muted)
            if (problem.isNotBlank()) Action("Retry  ·  $problem") { retry++ }
            if (seasons.isNotEmpty()) LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(seasons, key = { it.id }) { s ->
                    Action(s.name, selected = s.id == season) { season = s.id; picked = null }
                }
            }
            if (episodes.isNotEmpty()) key(season) {
                val first = episodes.indexOfFirst { it.id == card.id }.coerceAtLeast(0)
                LazyRow(state = rememberLazyListState(first), horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                    items(episodes, key = { it.id }) { episode ->
                        var focused by remember { mutableStateOf(false) }
                        Box(Modifier.width(170.dp).height(68.dp).clip(RoundedCornerShape(10.dp))
                            .background(if (focused) Mint else Panel)
                            .onFocusChanged { focused = it.isFocused; if (focused) picked = episode }
                            .clickable { picked = episode }.padding(10.dp), contentAlignment = Alignment.CenterStart) {
                            Text(episode.episodeLabel.ifBlank { episode.name }, fontSize = 13.sp, lineHeight = 17.sp,
                                color = if (focused) Ink else Color.White, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
            Text("Playback is not included in this alpha.", color = Muted, fontSize = 12.sp)
        }
    }
}
