package stream.aiotivi

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.core.tween
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import coil.request.ImageRequest
import coil.imageLoader
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.itemsIndexed
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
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
    var contextCard by remember { mutableStateOf<Pair<String,Media>?>(null) }
    var quickVersion by remember { mutableStateOf<Media?>(null) }
    val scope=rememberCoroutineScope()
    var contextError by remember { mutableStateOf("") }
    var contextBusy by remember { mutableStateOf(false) }
    var page by remember { mutableStateOf("Home") }
    var menu by remember { mutableStateOf(false) }
    var term by remember { mutableStateOf("") }
    var results by remember { mutableStateOf<List<Media>>(emptyList()) }
    var restore by remember { mutableStateOf<Pair<String,String>?>(null) }
    var last by remember { mutableStateOf<Pair<String,String>?>(null) }
    var focusCycle by remember { mutableIntStateOf(0) }
    val states = rememberSaveableStateHolder()
    val p = browser.settings
    val docked = p.flag("dockedRail",false)
    fun closeMenu() { menu=false; restore=last; focusCycle++ }
    fun navigate(to: String) {
        if (to != page) { page=to; last=null; restore=null } else restore=last
        menu=false
        focusCycle++
    }
    val open: (String, Media) -> Unit = { row, card ->
        restore = row to card.id
        last = restore
        detail = card
    }
    val hold:(String,Media)->Unit={ row,card -> last=row to card.id; contextCard=row to card; contextError="" }
    BackHandler {
        when {
            quickVersion!=null -> { quickVersion=null; restore=last; focusCycle++ }
            contextCard!=null -> { contextCard=null; restore=last; focusCycle++ }
            detail != null -> { detail=null; focusCycle++ }
            menu -> closeMenu()
            page != "Home" -> navigate("Home")
            else -> menu=true
        }
    }
    val quick=quickVersion
    if(quick!=null) { VersionPicker(browser,quick) { quickVersion=null; restore=last; focusCycle++ }; return }
    val target = detail
    if (target != null) {
        Details(browser, target) { detail = null; focusCycle++ }
        return
    }
    Box(Modifier.fillMaxSize().background(Ink)) {
        Row(Modifier.fillMaxSize()) {
            if (docked) Rail(p,page,menu,{ closeMenu() },{ navigate(it) })
            Box(Modifier.weight(1f).fillMaxHeight()) {
                when(page) {
                    "Settings" -> NativeSettings(session,browser) { navigate("Home") }
                    "Search" -> states.SaveableStateProvider("search") {
                        Search(browser,term,{term=it},results,{results=it},restore,{restore=null},
                            open,{navigate("Home")},{menu=true},p,focusCycle,menu,hold)
                    }
                    "Discover" -> states.SaveableStateProvider("discover") {
                        Discover(browser,restore,{restore=null},open,{menu=true},focusCycle,menu,hold)
                    }
                    "Live TV" -> Box(Modifier.fillMaxSize().padding(36.dp),contentAlignment=Alignment.Center) {
                        Column(verticalArrangement=Arrangement.spacedBy(16.dp),horizontalAlignment=Alignment.CenterHorizontally) {
                            Text("Live TV",fontSize=28.sp,fontWeight=FontWeight.Bold)
                            Text("Native Live TV playback has not yet been ported.",color=Muted)
                            val back = remember { FocusRequester() }
                            Action("Navigation",Modifier.focusRequester(back)) { menu=true }
                            LaunchedEffect(focusCycle) { if(!menu) back.requestFocus() }
                        }
                    }
                    else -> states.SaveableStateProvider(page) {
                        Home(session,browser,page,restore,{restore=null},open,{menu=true},
                            {last=it},menu,focusCycle,hold)
                    }
                }
            }
        }
        if(menu && !docked) Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha=.12f)))
        AnimatedVisibility(visible=menu&&!docked,modifier=Modifier.align(Alignment.CenterStart),
            enter=slideInHorizontally(tween(150)) { -it },exit=slideOutHorizontally(tween(120)) { -it }) {
            Rail(p,page,menu,{closeMenu()},{navigate(it)})
        }
    }
    val held=contextCard
    if(held!=null) {
        val (row,card)=held
        val first=remember { FocusRequester() }
        fun dismiss() { contextCard=null; restore=last; focusCycle++ }
        AlertDialog(onDismissRequest={if(!contextBusy) dismiss()},title={Text(card.name)},text={
            Column(verticalArrangement=Arrangement.spacedBy(8.dp)) {
                Action("Details",Modifier.focusRequester(first),enabled=!contextBusy) { dismiss(); open(row,card) }
                if(card.type=="Movie" || card.type=="Episode") Action("Versions",enabled=!contextBusy) { dismiss(); quickVersion=card }
                if(card.type=="Series") Action(if(browser.isPinned(card)) "Unpin show" else "Pin show",enabled=!contextBusy) { browser.togglePin(card); dismiss() }
                if(card.type=="Movie" || card.type=="Series" || card.type=="Episode") {
                    if(card.type!="Episode") Action(if(card.favourite) "Remove favourite" else "Add favourite",enabled=!contextBusy) {
                        contextBusy=true
                        scope.launch {
                            try { browser.api.setFavourite(card.id,!card.favourite); browser.updateMedia(card.copy(favourite=!card.favourite)); dismiss() }
                            catch(e:CancellationException) { throw e } catch(e:Exception) { contextError=e.explain() }
                            finally { contextBusy=false }
                        }
                    }
                    if(card.type!="Series") Action(if(card.played) "Mark unwatched" else "Mark watched",enabled=!contextBusy) {
                        contextBusy=true
                        scope.launch {
                            try { browser.api.setWatched(card.id,!card.played); browser.updateMedia(card.copy(played=!card.played,progress=0f,positionMs=0)); dismiss() }
                            catch(e:CancellationException) { throw e } catch(e:Exception) { contextError=e.explain() }
                            finally { contextBusy=false }
                        }
                    }
                }
                if(contextError.isNotBlank()) Text(contextError,color=Warning)
            }
        },confirmButton={Action("Close",enabled=!contextBusy) { dismiss() }})
        LaunchedEffect(held) { withFrameNanos {}; first.requestFocus() }
    }
}

@Composable private fun Rail(p: NativePreferences, page: String, active: Boolean, close: () -> Unit,
                             navigate: (String) -> Unit, modifier: Modifier = Modifier) {
    val entries = listOf("Home") + p.navigation.filterNot { it in p.hidden } + "Settings"
    val entry = remember(page) { FocusRequester() }
    val chosen = page.takeIf { it in entries } ?: "Home"
    val labels = p.flag("navLabels",false)
    Column(modifier.width(if(labels) 154.dp else 54.dp).fillMaxHeight().padding(vertical=18.dp),
        verticalArrangement=Arrangement.Center,horizontalAlignment=Alignment.CenterHorizontally) {
        Column(Modifier.clip(RoundedCornerShape(topEnd=30.dp,bottomEnd=30.dp))
            .background(Brush.horizontalGradient(listOf(Color.Black.copy(alpha=.70f),Color.Black.copy(alpha=.20f))))
            .padding(horizontal=4.dp,vertical=8.dp)
            .onPreviewKeyEvent {
                if(it.key==Key.DirectionRight && it.type==KeyEventType.KeyDown) { close(); true } else false
            },verticalArrangement=Arrangement.spacedBy(5.dp)) {
            // Settings stays at the top of the original rail.
            (listOf("Settings")+entries.filterNot { it=="Settings" }).forEach { name ->
                var focused by remember(name) { mutableStateOf(false) }
                Row(Modifier.fillMaxWidth().height(40.dp)
                    .then(if(name==chosen) Modifier.focusRequester(entry) else Modifier)
                    .semantics { contentDescription=name }
                    .onFocusChanged { focused=it.isFocused }
                    .clip(RoundedCornerShape(22.dp))
                    .border(2.dp,if(focused) Mint else Color.Transparent,RoundedCornerShape(22.dp))
                    .background(if(name==page) Panel.copy(alpha=.8f) else Color.Transparent)
                    .clickable { navigate(name) }.padding(horizontal=7.dp),
                    verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(7.dp)) {
                    RailIcon(name,if(focused) Mint else Color.White)
                    if(labels) Text(name,fontSize=13.sp,maxLines=1,overflow=TextOverflow.Ellipsis)
                }
            }
        }
    }
    LaunchedEffect(active,page) { if(active) { withFrameNanos {}; entry.requestFocus() } }
}

@Composable private fun Home(session: Session, browser: Browser, page: String, restore: Pair<String,String>?,
                             restored: () -> Unit, open: (String,Media) -> Unit, onMenu: () -> Unit,
                             onFocus: (Pair<String,String>) -> Unit, menuOpen: Boolean, focusCycle: Int, hold:(String,Media)->Unit) {
    val input = LocalInputModeManager.current
    val vertical = key(browser.generation) { rememberLazyListState() }
    var pending by remember(browser.generation,page) { mutableStateOf<Pair<String,String>?>(null) }
    var initialDone by remember(browser.generation,page,focusCycle) { mutableStateOf(false) }
    val p = browser.settings
    val fav = browser.favourites
    LaunchedEffect(page,fav) { if(page=="Library" && fav.offset==0 && fav.items.isEmpty()) browser.load(fav) }
    val rows = when(page) {
        "Library" -> listOf(fav)+browser.rows.filter { it.shelf != RESUME && it.shelf != NEXT && it.shelf != PINNED }
        "Discover" -> browser.rows.filter { it.shelf != RESUME && it.shelf != NEXT && it.shelf != PINNED }
        "Activity" -> browser.rows.filter { it.shelf == RESUME || it.shelf == NEXT || it.shelf == PINNED }
        else -> browser.rows.filter {
            when(it.shelf) {
                RESUME -> p.flag("resumeRow",true)
                NEXT -> p.flag("nextRow",true)
                PINNED -> p.flag("pinnedRow",true)
                else -> true
            }
        }
    }
    val visible = rows.filter { it.items.isNotEmpty() || it.error.isNotEmpty() || it.offset != null || it.loading }
    fun cards(row: RowState) = if(page=="Library" && p.flag("hideWatched",false)) row.items.filterNot { it.played } else row.items
    val destination = pending ?: restore
    var focusedRow by remember(page) { mutableStateOf<String?>(null) }
    LaunchedEffect(focusedRow) {
        if(p.flag("rowSnap",true)) {
            val index=visible.indexOfFirst { it.shelf.id==focusedRow }
            if(index>=0) vertical.scrollToItem(index+if(browser.libraryError.isEmpty()) 0 else 1)
        }
    }
    LaunchedEffect(menuOpen,focusCycle,visible.map { it.items.size },restore) {
        if(!menuOpen && !initialDone) {
            input.requestInputMode(InputMode.Keyboard)
            val row=visible.firstOrNull { cards(it).isNotEmpty() }
            if(row!=null) {
                if(restore==null || visible.none { it.shelf.id==restore.first && cards(it).any { c -> c.id==restore.second } })
                    pending=row.shelf.id to cards(row).first().id
                initialDone=true
            }
        }
    }
    LaunchedEffect(destination,visible) {
        val index = visible.indexOfFirst { it.shelf.id == destination?.first }
        if (index >= 0) {
            val absolute = index + if (browser.libraryError.isEmpty()) 0 else 1
            if (vertical.layoutInfo.visibleItemsInfo.none { it.index == absolute }) vertical.scrollToItem(absolute)
        }
    }
    Column(Modifier.fillMaxSize().padding(top=12.dp)) {
        if (session.error.isNotEmpty() || session.busy) Box(Modifier.padding(horizontal=32.dp)) { Prompt(session) }
        BoxWithConstraints(Modifier.weight(1f)) {
            val hero = maxHeight * .52f
            val rowHeight = maxHeight - hero
            Column {
                Hero(browser.preview,browser.selected,Modifier.height(hero),p.flag("heroArt",true),p.flag("heroFade",true))
                key(browser.generation) {
                    LazyColumn(Modifier.fillMaxSize().clipToBounds(),state=vertical) {
                        if (browser.libraryError.isNotEmpty()) item {
                            Row(Modifier.padding(32.dp),horizontalArrangement=Arrangement.spacedBy(12.dp)) {
                                Text(browser.libraryError,color=Warning)
                                Action("Refresh") { browser.refresh() }
                            }
                        }
                        items(visible,key={it.shelf.id}) { row ->
                            LaunchedEffect(row,p.lookahead) { browser.near(row) }
                            val shown=cards(row)
                            when {
                                shown.isNotEmpty() -> Strip(row.shelf,shown,destination,{pending=null; restored()},{index,media ->
                                    browser.focus(media)
                                    onFocus(row.shelf.id to media.id)
                                    focusedRow=row.shelf.id
                                    if(index>=shown.size-6 && row.error.isEmpty() && row.shelf!=PINNED) browser.load(row)
                                },open,row.error,{browser.load(row)},rowHeight,p,onMenu,hold)
                                row.error.isNotEmpty() -> Row(Modifier.padding(32.dp),verticalAlignment=Alignment.CenterVertically) {
                                    Action("Retry "+row.shelf.name) { browser.load(row) }
                                    Text(row.error,Modifier.padding(start=12.dp),color=Warning)
                                }
                                row.loading || row.items.isEmpty() -> Column(Modifier.height(rowHeight).padding(start=32.dp)) {
                                    Label(row.shelf.name)
                                    if(row.loading || row.offset!=null) LinearProgressIndicator(Modifier.width(120.dp),color=Mint)
                                    else Text("No titles",color=Muted)
                                }
                                else -> Box(Modifier.padding(32.dp)) { Text("No unwatched titles in "+row.shelf.name,color=Muted) }
                            }
                        }
                        if(visible.isEmpty() && !browser.loading && browser.libraryError.isEmpty()) item {
                            Action("No titles · Open navigation",Modifier.padding(32.dp),onClick=onMenu)
                        }
                    }
                }
            }
        }
    }
}

@Composable fun TitleLogo(media: Media?, modifier: Modifier = Modifier, fontSize: Int = 27) {
    val logo = media?.logo
    var failed by remember(logo) { mutableStateOf(false) }
    if (logo != null && !failed) {
        AsyncImage(logo, media?.name, modifier.fillMaxWidth().height(78.dp),
            contentScale = ContentScale.Fit, alignment = Alignment.CenterStart,
            onError = { failed = true })
    } else {
        Text(media?.name ?: "Your library", modifier, fontSize = fontSize.sp,
            fontWeight = FontWeight.Bold, maxLines = 2, overflow = TextOverflow.Ellipsis)
    }
}

@Composable private fun Hero(data: Media?, card: Media?, modifier: Modifier, showArt: Boolean = true, fade:Boolean=true) {
    Box(modifier.fillMaxWidth().background(Ink)) {
        val image = data?.backdrop ?: card?.backdrop
        if (showArt && image != null) {
            val context=LocalContext.current
            val request=remember(image,fade) { ImageRequest.Builder(context).data(image).crossfade(if(fade) 160 else 0).build() }
            AsyncImage(request,null,Modifier.fillMaxSize(),contentScale=ContentScale.Crop,alignment=Alignment.CenterEnd)
        }
        Box(Modifier.matchParentSize().background(Brush.horizontalGradient(
            0f to Ink, .38f to Ink.copy(alpha = .96f), .70f to Ink.copy(alpha = .35f), 1f to Color.Transparent
        )).background(Brush.verticalGradient(0f to Ink.copy(alpha = .26f), .55f to Color.Transparent, 1f to Ink)))
        Column(Modifier.align(Alignment.CenterStart).fillMaxWidth(.46f).padding(start = 34.dp, end = 12.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)) {
            TitleLogo(data ?: card, fontSize = 27)
            val line = data?.info?.ifBlank { card?.info.orEmpty() } ?: card?.info.orEmpty()
            if (line.isNotBlank()) Text(line, fontSize = 12.sp, fontWeight = FontWeight.Medium,
                color = Color.White, maxLines = 2, overflow = TextOverflow.Ellipsis)
            val episode = card?.episodeLabel.orEmpty()
            if (episode.isNotBlank()) Text(episode, fontSize = 12.sp, color = Muted,
                maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(data?.overview?.ifBlank { card?.overview.orEmpty() } ?: card?.overview.orEmpty(),
                fontSize = 14.sp, lineHeight = 19.sp, maxLines = 3, color = Color.White,
                overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable private fun Label(text: String) {
    Text(text, Modifier.padding(top = 4.dp, bottom = 6.dp), fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
}

@OptIn(ExperimentalFoundationApi::class)
@Composable private fun Strip(shelf: Shelf, cards: List<Media>, restore: Pair<String,String>?,
                              restored: () -> Unit, focused: (Int,Media) -> Unit, open: (String,Media) -> Unit,
                              error: String = "", retry: () -> Unit = {}, rowHeight: androidx.compose.ui.unit.Dp = 0.dp,
                              prefs: NativePreferences? = null, onMenu: () -> Unit = {}, hold:(String,Media)->Unit={_,_->}) {
    val landscape = shelf == RESUME || shelf == NEXT || shelf == PINNED
    BoxWithConstraints(Modifier.fillMaxWidth().heightIn(min = rowHeight)) {
        val count = if(landscape) prefs?.landscape ?: 3 else prefs?.posters ?: 8
        val width = ((maxWidth - 60.dp - (8*(count-1)).dp) / count).coerceAtLeast(56.dp)
        val artHeight = if (landscape) width * .5625f else width * 1.48f
        val context=LocalContext.current
        val density=LocalDensity.current
        val widthPx=with(density) { (width-6.dp).roundToPx().coerceAtLeast(1) }
        val heightPx=with(density) { (artHeight-6.dp).roundToPx().coerceAtLeast(1) }
        var cardIndex by remember(shelf.id) { mutableIntStateOf(-1) }
        var direction by remember(shelf.id) { mutableIntStateOf(1) }
        fun artwork(m:Media):String? = if(landscape) m.thumbnail?.takeIf { m.type=="Episode" } ?: m.backdrop ?: m.poster else m.poster
        LaunchedEffect(cardIndex,cards.size,widthPx,heightPx,prefs?.flag("artPrefetch",true)) {
            if(cardIndex>=0 && prefs?.flag("artPrefetch",true)!=false) {
                delay(140)
                val indexes=(1..3).map { cardIndex+it*direction }.filter { it in cards.indices }
                for(index in indexes) {
                    val art=artwork(cards[index]) ?: continue
                    context.imageLoader.execute(ImageRequest.Builder(context).data(art).size(widthPx,heightPx).build())
                }
            }
        }
        Column(Modifier.align(Alignment.CenterStart).fillMaxWidth().padding(bottom = 12.dp)) {
            Box(Modifier.padding(start = 34.dp)) { Label(shelf.name) }
            val state = rememberLazyListState()
            val target = restore?.takeIf { it.first == shelf.id }?.second
            LaunchedEffect(target) {
                if (target != null) {
                    val index = cards.indexOfFirst { it.id == target }
                    if (index >= 0 && state.layoutInfo.visibleItemsInfo.none { it.index == index }) state.scrollToItem(index)
                }
            }
            LazyRow(modifier=Modifier.padding(horizontal=30.dp).clipToBounds(),state = state, contentPadding = PaddingValues(vertical = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                itemsIndexed(cards, key = { _, media -> media.id }) { i, media ->
                    val requester = remember { FocusRequester() }
                    var active by remember { mutableStateOf(false) }
                    val shape = RoundedCornerShape(7.dp)
                    Column(Modifier.width(width).focusRequester(requester).onFocusChanged {
                        active = it.isFocused
                        if (active) {
                            if(cardIndex!=i) { direction=if(i<cardIndex) -1 else 1; cardIndex=i }
                            focused(i, media)
                        }
                    }.onPreviewKeyEvent { event ->
                        if(i==0 && event.key==Key.DirectionLeft && event.type==KeyEventType.KeyDown) {onMenu();true} else false
                    }.combinedClickable(onClick={open(shelf.id,media)},onLongClick={hold(shelf.id,media)}) ) {
                        Box(Modifier.fillMaxWidth().height(artHeight)
                            .border(2.dp, if (active) Mint else Color.Transparent, shape)
                            .padding(3.dp).clip(RoundedCornerShape(5.dp)).background(Panel)) {
                            val art = artwork(media)
                            if (art == null && !landscape) Text(media.name, Modifier.align(Alignment.Center).padding(8.dp),
                                color = Muted, maxLines = 4, overflow = TextOverflow.Ellipsis, fontSize = 13.sp)
                            if (art != null) {
                                val request=remember(art,widthPx,heightPx) { ImageRequest.Builder(context).data(art).size(widthPx,heightPx).build() }
                                AsyncImage(request, null, Modifier.matchParentSize(), contentScale = ContentScale.Crop)
                            }
                            if (landscape) {
                                Box(Modifier.matchParentSize().background(Brush.verticalGradient(
                                    .38f to Color.Transparent, 1f to Color.Black.copy(alpha = .88f))))
                                Column(Modifier.align(Alignment.BottomStart).padding(start = 9.dp, end = 9.dp, bottom = 10.dp)) {
                                    Text(media.name, fontWeight = FontWeight.Bold, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    if (media.episodeLabel.isNotBlank()) Text(media.episodeLabel, fontSize = 11.sp,
                                        maxLines = 1, overflow = TextOverflow.Ellipsis, color = Muted)
                                }
                                val badge = when {
                                    shelf == PINNED -> if(prefs?.flag("pinCountdown",true)!=false) releaseLabel(media.nextAirDate) ?: "Pinned" else "Pinned"
                                    shelf == RESUME -> "Resume"
                                    else -> "Up next"
                                }
                                Text(badge, Modifier.align(Alignment.TopEnd).padding(6.dp)
                                    .clip(RoundedCornerShape(4.dp)).background(Color.Black.copy(alpha = .72f))
                                    .padding(horizontal = 7.dp, vertical = 4.dp), fontSize = 11.sp, color = Color.White)
                            }
                            if (media.progress > 0f && prefs?.flag("progress",true)!=false) Box(Modifier.align(Alignment.BottomStart).height(4.dp)
                                .fillMaxWidth(media.progress).background(Mint))
                            if (media.played && !landscape && prefs?.flag("watched",true)!=false) Text("✓", Modifier.align(Alignment.TopEnd).padding(5.dp)
                                .clip(RoundedCornerShape(20.dp)).background(Mint).padding(horizontal = 6.dp, vertical = 2.dp),
                                color = Ink, fontSize = 12.sp)
                        }
                        if (!landscape && prefs?.flag("posterNames",true)!=false) Text(media.name, Modifier.padding(horizontal = 3.dp), color = Color.White,
                            fontSize = 12.sp, lineHeight = 16.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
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
}

@Composable private fun Search(browser: Browser, term: String, edit: (String) -> Unit, results: List<Media>,
                                set: (List<Media>) -> Unit, restore: Pair<String,String>?, restored: () -> Unit,
                                open: (String, Media) -> Unit, back: () -> Unit, onMenu: () -> Unit, prefs: NativePreferences, focusCycle: Int, menuOpen: Boolean,hold:(String,Media)->Unit) {
    val field = remember { FocusRequester() }
    var message by remember { mutableStateOf("") }
    var kind by remember { mutableStateOf("All") }
    var suggestions by remember { mutableStateOf<List<Media>>(emptyList()) }
    LaunchedEffect(focusCycle,menuOpen) { if (!menuOpen && restore == null) field.requestFocus() }
    LaunchedEffect(term) {
        suggestions=emptyList()
        if (term.isBlank()) { set(emptyList()); message = ""; return@LaunchedEffect }
        if (restore != null) return@LaunchedEffect
        set(emptyList())
        message = "Searching…"
        delay(350)
        try {
            val cards = withContext(Dispatchers.IO) { browser.api.search(term.trim()) }
            suggestions=cards.take(5)
            set(cards)
            message = if (cards.isEmpty()) "No matches" else ""
        } catch (e: CancellationException) { throw e }
        catch (e: Exception) { message = e.explain() }
    }
    Column(Modifier.fillMaxSize().padding(vertical = 8.dp)) {
        Row(Modifier.padding(horizontal = 32.dp), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(20.dp)) {
            Text("Search",fontSize=26.sp,fontWeight=FontWeight.Bold)
            Field("Movies and series", term, modifier = Modifier.weight(1f).focusRequester(field), edit = edit)
            Action("Navigation", onClick = onMenu)
        }
        Row(Modifier.padding(horizontal=32.dp,vertical=10.dp),horizontalArrangement=Arrangement.spacedBy(8.dp)) {
            listOf("All","Movies","Shows").forEach { value -> Action(value,selected=kind==value) { kind=value } }
        }
        if(term.isBlank() && browser.searches.isNotEmpty()) {
            Row(Modifier.padding(horizontal=32.dp),verticalAlignment=Alignment.CenterVertically) {
                Text("Recent searches",fontWeight=FontWeight.SemiBold); Spacer(Modifier.weight(1f)); Action("Clear") { browser.clearSearches() }
            }
            LazyRow(contentPadding=PaddingValues(horizontal=32.dp),horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                items(browser.searches) { value -> Action(value) { edit(value) } }
            }
        }
        if(suggestions.isNotEmpty() && term.isNotBlank()) LazyRow(contentPadding=PaddingValues(horizontal=32.dp),horizontalArrangement=Arrangement.spacedBy(8.dp)) {
            items(suggestions,key={it.id}) { m -> Action(m.name) { browser.rememberSearch(term); open("search",m) } }
        }
        if (message.isNotEmpty()) Text(message, Modifier.padding(32.dp), color = Muted)
        if (results.isNotEmpty()) {
            val shown=results.filter { kind=="All" || kind=="Movies" && it.type=="Movie" || kind=="Shows" && it.type=="Series" }
            Text("${shown.size} results",Modifier.padding(horizontal=34.dp),color=Muted,fontSize=13.sp)
            PosterGrid(shown,prefs,restore?.takeIf { it.first=="search" }?.second,restored,{ _, m -> browser.rememberSearch(term); open("search",m) },onMenu,hold={m->hold("search",m)})
        }
    }
}

@Composable private fun Discover(browser:Browser, restore:Pair<String,String>?,restored:()->Unit,
    open:(String,Media)->Unit,onMenu:()->Unit,focusCycle:Int,menuOpen:Boolean,hold:(String,Media)->Unit) {
    val rows=browser.rows.filter { it.shelf!=RESUME && it.shelf!=NEXT && it.shelf!=PINNED }
    var catalogue by remember { mutableStateOf(restore?.first.orEmpty()) }
    var kind by remember { mutableStateOf("All") }
    val row=rows.firstOrNull { it.shelf.id==catalogue } ?: rows.firstOrNull()
    val first=remember { FocusRequester() }
    LaunchedEffect(row) { if(row!=null && row.offset==0 && row.items.isEmpty()) browser.load(row) }
    LaunchedEffect(focusCycle,menuOpen) { if(!menuOpen && restore==null) first.requestFocus() }
    Column(Modifier.fillMaxSize().padding(vertical=18.dp),verticalArrangement=Arrangement.spacedBy(10.dp)) {
        Row(Modifier.fillMaxWidth().padding(horizontal=32.dp),verticalAlignment=Alignment.CenterVertically) {
            Text("Discover",fontSize=27.sp,fontWeight=FontWeight.Bold)
            Spacer(Modifier.weight(1f))
            Action("Navigation",Modifier.focusRequester(first),onClick=onMenu)
        }
        LazyRow(contentPadding=PaddingValues(horizontal=32.dp),horizontalArrangement=Arrangement.spacedBy(8.dp)) {
            items(rows,key={it.shelf.id}) { option -> Action(option.shelf.name,selected=option==row) { catalogue=option.shelf.id; kind="All" } }
        }
        Row(Modifier.padding(horizontal=32.dp),horizontalArrangement=Arrangement.spacedBy(8.dp)) {
            listOf("All","Unwatched","Watched","Favourites").forEach { value -> Action(value,selected=kind==value) { kind=value } }
        }
        if(row!=null) {
            val shown=row.items.filter {
                when(kind) { "Unwatched" -> !it.played; "Watched" -> it.played; "Favourites" -> it.favourite; else -> true }
            }
            if(row.loading) LinearProgressIndicator(Modifier.padding(horizontal=32.dp).width(130.dp),color=Mint)
            if(row.error.isNotBlank()) Action("Retry",Modifier.padding(start=32.dp)) { browser.load(row) }
            Text(if(kind=="All") row.shelf.name else row.shelf.name+" · "+kind+" (loaded titles)",Modifier.padding(horizontal=34.dp),color=Muted)
            if(row.offset!=null && !row.loading && kind!="All") Action("Load more",Modifier.padding(start=32.dp)) { browser.load(row) }
            key(row.shelf.id,kind) {
                PosterGrid(shown,browser.settings,restore?.takeIf { it.first==row.shelf.id }?.second,restored,
                    { index,m -> open(row.shelf.id,m) },onMenu,
                    { index -> if(index>=shown.size-6 && row.error.isEmpty() && kind=="All") browser.load(row) },hold={m->hold(row.shelf.id,m)})
            }
        } else if(!browser.loading) Text("No catalogues available",Modifier.padding(32.dp),color=Muted)
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable private fun PosterGrid(cards:List<Media>,prefs:NativePreferences,target:String?,restored:()->Unit,
    open:(Int,Media)->Unit,onMenu:()->Unit,near:(Int)->Unit={},hold:(Media)->Unit={}) {
    val state=rememberLazyGridState()
    val columns=prefs.posters
    LaunchedEffect(target,cards.size) {
        val index=cards.indexOfFirst { it.id==target }
        if(index>=0 && state.layoutInfo.visibleItemsInfo.none { it.index==index }) state.scrollToItem(index)
    }
    LazyVerticalGrid(columns=GridCells.Fixed(columns),state=state,contentPadding=PaddingValues(horizontal=30.dp,vertical=8.dp),
        horizontalArrangement=Arrangement.spacedBy(8.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
        itemsIndexed(cards,key={_,m->m.id}) { index,m ->
            val focus=remember { FocusRequester() }
            var active by remember { mutableStateOf(false) }
            Column(Modifier.focusRequester(focus).onFocusChanged { active=it.isFocused; if(active) near(index) }
                .onPreviewKeyEvent { event ->
                    if(index%columns==0 && event.key==Key.DirectionLeft && event.type==KeyEventType.KeyDown) { onMenu();true } else false
                }.combinedClickable(onClick={open(index,m)},onLongClick={hold(m)})) {
                Box(Modifier.fillMaxWidth().aspectRatio(.67f)
                    .border(2.dp,if(active) Mint else Color.Transparent,RoundedCornerShape(7.dp))
                    .padding(3.dp).clip(RoundedCornerShape(5.dp)).background(Panel)) {
                    if(m.poster!=null) AsyncImage(m.poster,null,Modifier.matchParentSize(),contentScale=ContentScale.Crop)
                    else Text(m.name,Modifier.align(Alignment.Center).padding(5.dp),fontSize=12.sp,maxLines=3)
                    if(m.played && prefs.flag("watched",true)) Text("✓",Modifier.align(Alignment.TopEnd).padding(5.dp)
                        .background(Mint,RoundedCornerShape(20.dp)).padding(4.dp),color=Ink,fontSize=12.sp)
                    if(m.progress>0f && prefs.flag("progress",true)) Box(Modifier.align(Alignment.BottomStart).height(4.dp).fillMaxWidth(m.progress).background(Mint))
                }
                if(prefs.flag("posterNames",true)) Text(m.name,fontSize=12.sp,maxLines=1,overflow=TextOverflow.Ellipsis)
            }
            LaunchedEffect(target) { if(m.id==target) { withFrameNanos {}; focus.requestFocus(); restored() } }
        }
    }
}

internal fun releaseLabel(date:String,today:java.time.LocalDate=java.time.LocalDate.now()):String? {
    val days=runCatching { java.time.temporal.ChronoUnit.DAYS.between(today,java.time.LocalDate.parse(date)) }.getOrNull() ?: return null
    return when { days<0 -> null; days==0L -> "Airs today"; days==1L -> "Tomorrow"; else -> "${days}d" }
}

@Composable private fun RailIcon(name:String,color:Color) {
    Canvas(Modifier.size(27.dp)) {
        val w=size.width; val h=size.height
        fun p(x:Float,y:Float)=Offset(w*x,h*y)
        fun line(x:Float,y:Float,x2:Float,y2:Float)=drawLine(color,p(x,y),p(x2,y2),strokeWidth=w*.065f,cap=StrokeCap.Round)
        fun circle(x:Float,y:Float,r:Float)=drawCircle(color,w*r,p(x,y),style=Stroke(w*.065f))
        fun rect(x:Float,y:Float,x2:Float,y2:Float)=drawRect(color,p(x,y),Size(w*(x2-x),h*(y2-y)),style=Stroke(w*.065f))
        when(name) {
            "Home" -> { line(.12f,.48f,.5f,.15f); line(.5f,.15f,.88f,.48f); line(.25f,.4f,.25f,.85f); line(.75f,.4f,.75f,.85f); line(.25f,.85f,.75f,.85f); rect(.43f,.6f,.57f,.85f) }
            "Search" -> { circle(.42f,.42f,.26f); line(.62f,.62f,.84f,.84f) }
            "Live TV" -> { rect(.12f,.26f,.88f,.78f); line(.34f,.13f,.5f,.26f); line(.66f,.13f,.5f,.26f); line(.38f,.89f,.62f,.89f) }
            "Discover" -> { circle(.5f,.5f,.36f); line(.33f,.67f,.67f,.33f); line(.67f,.33f,.59f,.59f); line(.59f,.59f,.33f,.67f); line(.33f,.67f,.41f,.41f); line(.41f,.41f,.67f,.33f) }
            "Activity" -> { circle(.5f,.5f,.36f); line(.5f,.25f,.5f,.5f); line(.5f,.5f,.68f,.62f) }
            "Library" -> { rect(.15f,.2f,.32f,.82f); rect(.4f,.2f,.57f,.82f); line(.66f,.25f,.86f,.81f); line(.76f,.21f,.95f,.77f) }
            else -> { circle(.5f,.5f,.26f); circle(.5f,.5f,.1f); for(i in 0..7) { val a=i*Math.PI/4; val x=kotlin.math.cos(a).toFloat(); val y=kotlin.math.sin(a).toFloat(); line(.5f+x*.27f,.5f+y*.27f,.5f+x*.42f,.5f+y*.42f) } }
        }
    }
}
