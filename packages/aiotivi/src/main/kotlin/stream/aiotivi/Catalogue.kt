package stream.aiotivi

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.input.key.*
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import kotlinx.coroutines.*

@Composable fun Catalogue(session: Session, browser: Browser) {
    var detail by remember { mutableStateOf<Media?>(null) }
    var search by remember { mutableStateOf(false) }
    var term by remember { mutableStateOf("") }
    var results by remember { mutableStateOf<List<Media>>(emptyList()) }
    var restore by remember { mutableStateOf<Pair<String,String>?>(null) }
    val states = rememberSaveableStateHolder()
    val open: (String, Media) -> Unit = { row, card ->
        restore = row to card.id
        detail = card
    }
    BackHandler(detail != null || search) {
        if (detail != null) detail = null else { search = false; restore = null }
    }
    val target = detail
    when {
        target != null -> Details(browser, target) { detail = null }
        search -> states.SaveableStateProvider("search") {
            Search(browser, term, { term = it }, results, { results = it },
                restore, { restore = null }, open) { search = false; restore = null }
        }
        else -> states.SaveableStateProvider("home") {
            Home(session, browser, restore, { restore = null }, open) { search = true }
        }
    }
}

@Composable private fun Home(session: Session, browser: Browser, restore: Pair<String,String>?,
                             restored: () -> Unit, open: (String,Media) -> Unit, search: () -> Unit) {
    val top = remember { FocusRequester() }
    val input = LocalInputModeManager.current
    val vertical = key(browser.generation) { rememberLazyListState() }
    var pending by remember(browser.generation) { mutableStateOf<Pair<String,String>?>(null) }
    val visible = browser.rows.filter { it.items.isNotEmpty() || it.error.isNotEmpty() || it.offset != null }
    val destination = pending ?: restore
    // The hero separates the toolbar from the virtualised rows. Scroll the
    // owning row into composition before handing focus to its selected card.
    LaunchedEffect(destination, visible) {
        val index = visible.indexOfFirst { it.shelf.id == destination?.first }
        if (index >= 0) {
            val absolute = index + if (browser.libraryError.isEmpty()) 0 else 1
            if (vertical.layoutInfo.visibleItemsInfo.none { it.index == absolute }) vertical.scrollToItem(absolute)
        }
    }
    val account = requireNotNull(browser.api.account)
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 30.dp, vertical = 10.dp)
            .onPreviewKeyEvent { event ->
                val row = visible.firstOrNull { it.items.isNotEmpty() }
                if (event.key != Key.DirectionDown || event.type != KeyEventType.KeyDown || row == null) false
                else {
                    val card = row.items.find { it.id == browser.selected?.id } ?: row.items.first()
                    pending = row.shelf.id to card.id
                    true
                }
            }.focusGroup(),
            horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            Brand()
            Text("  /   HOME", fontSize = 12.sp, letterSpacing = 2.sp, color = Mint)
            Spacer(Modifier.weight(1f))
            Action("Search", Modifier.focusRequester(top), onClick = search)
            Action("Refresh") { browser.refresh() }
            Action(account.user.name + "  ·  Profiles", Modifier.widthIn(max = 210.dp), enabled = !session.busy) { session.profiles() }
            Action("Sign out", enabled = !session.busy) { session.logout() }
        }
        if (session.error.isNotEmpty() || session.busy) Box(Modifier.padding(horizontal = 32.dp)) { Prompt(session) }
        BoxWithConstraints(Modifier.weight(1f)) {
            val hero = (maxHeight * 0.40f).coerceAtMost(260.dp)
            Column {
                Hero(browser.preview, browser.selected, Modifier.height(hero))
                key(browser.generation) {
                    LazyColumn(Modifier.fillMaxSize(), state = vertical, contentPadding = PaddingValues(bottom = 32.dp)) {
                        if (browser.libraryError.isNotEmpty()) item {
                            Text(browser.libraryError + "  Select Refresh to retry.", Modifier.padding(horizontal = 32.dp), color = Warning)
                        }
                        items(visible, key = { it.shelf.id }) { row ->
                            LaunchedEffect(row) { browser.near(row) }
                            when {
                                row.items.isNotEmpty() -> {
                                    Strip(row.shelf, row.items, destination, { pending = null; restored() }, { index, media ->
                                        browser.focus(media)
                                        if (index >= row.items.size - 6 && row.error.isEmpty()) browser.load(row)
                                    }, open, row.error, { browser.load(row) })
                                }
                                row.error.isNotEmpty() -> Row(Modifier.padding(horizontal = 32.dp, vertical = 10.dp),
                                    verticalAlignment = Alignment.CenterVertically) {
                                    Action("Retry " + row.shelf.name) { browser.load(row) }
                                    Text(row.error, Modifier.padding(start = 12.dp), color = Warning)
                                }
                                else -> Column(Modifier.height(215.dp).padding(start = 32.dp)) {
                                    Label(row.shelf.name)
                                    LinearProgressIndicator(Modifier.width(120.dp), color = Mint)
                                }
                            }
                        }
                        if (visible.isEmpty() && !browser.loading && browser.libraryError.isEmpty()) item {
                            Text("No titles available for this profile.", Modifier.padding(32.dp), color = Muted)
                        }
                    }
                }
            }
        }
    }
    LaunchedEffect(browser.generation) {
        input.requestInputMode(InputMode.Keyboard)
        if (restore == null) top.requestFocus()
    }
}

@Composable private fun Hero(data: Media?, card: Media?, modifier: Modifier) {
    Box(modifier.fillMaxWidth().background(Ink)) {
        val image = data?.backdrop ?: card?.backdrop
        if (image != null) AsyncImage(image, null, Modifier.fillMaxHeight().fillMaxWidth(0.68f)
            .align(Alignment.CenterEnd), contentScale = ContentScale.Crop)
        Box(Modifier.matchParentSize().background(Brush.horizontalGradient(
            0f to Ink, .34f to Ink, .82f to Color.Transparent
        )).background(Brush.verticalGradient(0f to Ink, .22f to Color.Transparent, .66f to Color.Transparent, 1f to Ink)))
        Column(Modifier.align(Alignment.CenterStart).fillMaxWidth(.64f).padding(start = 32.dp, end = 12.dp),
            verticalArrangement = Arrangement.spacedBy(5.dp)) {
            val line = card?.episodeLabel?.ifBlank { null } ?: data?.info.orEmpty()
            Text(line.ifBlank { data?.type ?: "AIOtivi  /  BROWSE" }, fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold, color = Mint, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(data?.name ?: "Your library", fontSize = 29.sp, lineHeight = 33.sp, fontWeight = FontWeight.Bold,
                maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(data?.overview?.ifBlank { card?.overview.orEmpty() }.orEmpty(),
                fontSize = 14.sp, lineHeight = 19.sp, maxLines = 3, color = Muted, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable private fun Label(text: String) {
    Text(text, Modifier.padding(top = 4.dp, bottom = 7.dp), fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
}

@Composable private fun Strip(shelf: Shelf, cards: List<Media>, restore: Pair<String,String>?,
                              restored: () -> Unit, focused: (Int,Media) -> Unit, open: (String,Media) -> Unit,
                              error: String = "", retry: () -> Unit = {}) {
    Column(Modifier.fillMaxWidth().padding(bottom = 11.dp)) {
        Box(Modifier.padding(start = 32.dp)) { Label(shelf.name) }
        val state = rememberLazyListState()
        val target = restore?.takeIf { it.first == shelf.id }?.second
        LaunchedEffect(target) {
            if (target != null) {
                val index = cards.indexOfFirst { it.id == target }
                if (index >= 0 && state.layoutInfo.visibleItemsInfo.none { it.index == index }) state.scrollToItem(index)
            }
        }
        LazyRow(state = state, contentPadding = PaddingValues(horizontal = 30.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            itemsIndexed(cards, key = { _, media -> media.id }) { i, media ->
                val requester = remember { FocusRequester() }
                var active by remember { mutableStateOf(false) }
                val shape = RoundedCornerShape(9.dp)
                Column(Modifier.width(110.dp).focusRequester(requester).onFocusChanged {
                    active = it.isFocused
                    if (active) focused(i, media)
                }.clickable { open(shelf.id, media) }) {
                    Box(Modifier.fillMaxWidth().height(158.dp)
                        .border(3.dp, if (active) Mint else Color.Transparent, shape)
                        .padding(4.dp).clip(RoundedCornerShape(6.dp)).background(Panel)) {
                        Text(media.name, Modifier.align(Alignment.Center).padding(8.dp), color = Muted, maxLines = 4,
                            overflow = TextOverflow.Ellipsis, fontSize = 13.sp)
                        if (media.poster != null) AsyncImage(media.poster, null, Modifier.matchParentSize(),
                            contentScale = ContentScale.Crop)
                        if (media.progress > 0f) Box(Modifier.align(Alignment.BottomStart).height(4.dp)
                            .fillMaxWidth(media.progress).background(Mint))
                    }
                    Text(media.name, Modifier.padding(horizontal = 4.dp), color = if (active) Mint else Color.White,
                        fontSize = 13.sp, lineHeight = 17.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                LaunchedEffect(target) {
                    if (media.id == target) {
                        withFrameNanos { }
                        requester.requestFocus()
                        restored()
                    }
                }
            }
            if (error.isNotEmpty()) item { Action("Retry", onClick = retry) }
        }
    }
}

@Composable private fun Search(browser: Browser, term: String, edit: (String) -> Unit, results: List<Media>,
                                set: (List<Media>) -> Unit, restore: Pair<String,String>?, restored: () -> Unit,
                                open: (String, Media) -> Unit, back: () -> Unit) {
    val field = remember { FocusRequester() }
    var message by remember { mutableStateOf("") }
    LaunchedEffect(Unit) { if (restore == null) field.requestFocus() }
    LaunchedEffect(term) {
        if (term.isBlank()) { set(emptyList()); message = ""; return@LaunchedEffect }
        if (restore != null) return@LaunchedEffect
        set(emptyList())
        message = "Searching…"
        delay(650)
        try {
            val cards = withContext(Dispatchers.IO) { browser.api.search(term.trim()) }
            set(cards)
            message = if (cards.isEmpty()) "No matches" else ""
        } catch (e: CancellationException) { throw e }
        catch (e: Exception) { message = e.explain() }
    }
    Column(Modifier.fillMaxSize().padding(vertical = 8.dp)) {
        Row(Modifier.padding(horizontal = 32.dp), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(20.dp)) {
            Action("Home", onClick = back)
            Field("Movies and series", term, modifier = Modifier.weight(1f).focusRequester(field), edit = edit)
        }
        if (message.isNotEmpty()) Text(message, Modifier.padding(32.dp), color = Muted)
        if (results.isNotEmpty()) {
            Hero(browser.preview, browser.selected, Modifier.weight(1f))
            Strip(Shelf("search", "Results"), results, restore, restored, { _, card -> browser.focus(card) }, open)
        }
    }
}
