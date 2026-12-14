package stream.aiotivi

import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.*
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import coil.compose.AsyncImage
import kotlinx.coroutines.*

@Composable fun VersionPicker(browser: Browser, media: Media, close: () -> Unit) {
    var versions by remember(media.id) { mutableStateOf<List<Version>>(emptyList()) }
    var filter by remember { mutableStateOf("") }
    var refresh by remember { mutableIntStateOf(0) }
    var loading by remember { mutableStateOf(true) }
    var problem by remember { mutableStateOf("") }
    var target by remember { mutableStateOf<PlayTarget?>(null) }
    var restart by remember { mutableStateOf(false) }
    var listMode by remember { mutableStateOf(browser.settings.flag("versionsList",false)) }
    val scope=rememberCoroutineScope()
    val back=remember { FocusRequester() }
    var opening by remember { mutableStateOf(false) }
    fun leavePlayer() { target=null; opening=false }
    BackHandler { if(target!=null) leavePlayer() else close() }
    LaunchedEffect(media.id,refresh) {
        loading=true; problem=""
        try { versions=withContext(Dispatchers.IO) { browser.api.versions(media.id, refresh=refresh>0) }.entries }
        catch(e:CancellationException) { throw e }
        catch(e:Exception) { problem=e.explain() }
        finally { loading=false }
    }
    val play=target
    if(play!=null) {
        NativePlayer(browser.api,media,play,browser.settings,leave={leavePlayer()})
        return
    }
    val shown=remember(versions,filter) {
        val words=filter.trim().split(Regex("\\s+")).filter(String::isNotBlank)
        versions.filter { v -> v.notice || words.all { (v.name+" "+v.description+" "+v.tags.joinToString(" ")).contains(it,true) } }
    }
    fun open(v: Version) {
        if(opening || loading || v.notice || v.unsupported) return
        opening=true; problem=""
        scope.launch {
            try { target=withContext(Dispatchers.IO) { browser.api.preparePlay(media,v,restart) } }
            catch(e:CancellationException) { throw e }
            catch(e:Exception) { problem=e.explain() }
            finally { opening=false }
        }
    }
    BoxWithConstraints(Modifier.fillMaxSize().background(Ink)) {
        val art=media.backdrop
        if(art!=null) AsyncImage(art,null,Modifier.matchParentSize(),contentScale=ContentScale.Crop)
        Box(Modifier.matchParentSize().background(Brush.verticalGradient(listOf(Ink.copy(alpha=.65f),Ink,Ink))))
        val width=((maxWidth-84.dp)/2).coerceAtLeast(200.dp)
        Column(Modifier.fillMaxSize().padding(horizontal=32.dp,vertical=18.dp),
            verticalArrangement=Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)) {
                Action("Back",Modifier.focusRequester(back),onClick=close)
                Text("Versions",fontSize=26.sp,fontWeight=FontWeight.Bold)
                Spacer(Modifier.weight(1f))
                Action(if(listMode) "Carousel" else "List") { listMode=!listMode }
                Action("Refresh",enabled=!loading&&!opening) { refresh++ }
            }
            TitleLogo(media,Modifier.widthIn(max=300.dp),fontSize=24)
            if(media.episodeLabel.isNotBlank()) Text(media.episodeLabel,fontSize=14.sp,color=Muted)
            Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)) {
                Field("Filter versions",filter,modifier=Modifier.weight(1f)) { filter=it }
                if(media.positionMs>0) Action(if(restart) "Start from beginning" else "Resume",selected=restart,enabled=!opening) { restart=!restart }
            }
            if(loading||opening) {
                Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)) {
                    CircularProgressIndicator(Modifier.size(20.dp),color=Mint,strokeWidth=2.dp)
                    Text(if(opening) "Preparing selected version…" else "Finding versions…",color=Muted)
                }
            }
            if(problem.isNotBlank()) Text(problem,color=Warning,fontSize=14.sp)
            if(!loading) {
                Text("${shown.count { !it.notice }} versions",color=Muted,fontSize=13.sp)
                if(shown.none { !it.notice }) Text("No playable versions found.",fontSize=18.sp)
                if(listMode) LazyColumn(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(8.dp)) {
                    itemsIndexed(shown) { _, v -> VersionTile(v,Modifier.fillMaxWidth(),!opening) { open(v) } }
                } else LazyRow(Modifier.weight(1f),horizontalArrangement=Arrangement.spacedBy(10.dp),
                    contentPadding=PaddingValues(vertical=4.dp)) {
                    itemsIndexed(shown) { _, v -> VersionTile(v,Modifier.width(width).fillMaxHeight(.84f),!opening) { open(v) } }
                }
            }
        }
    }
    LaunchedEffect(target) { if(target==null) { withFrameNanos {}; back.requestFocus() } }
}

@Composable private fun VersionTile(v:Version,modifier:Modifier,enabled:Boolean,open:()->Unit) {
    var focused by remember { mutableStateOf(false) }
    val shape=RoundedCornerShape(10.dp)
    Column(modifier.onFocusChanged { focused=it.isFocused }
        .border(2.dp,if(focused) Mint else Color.White.copy(alpha=.12f),shape)
        .clip(shape).background(Panel.copy(alpha=.88f))
        .clickable(enabled=enabled&&!v.notice&&!v.unsupported,onClick=open)
        .padding(14.dp),verticalArrangement=Arrangement.spacedBy(7.dp)) {
        Text(v.name,fontWeight=FontWeight.SemiBold,fontSize=16.sp,maxLines=4,overflow=TextOverflow.Ellipsis)
        if(v.description.isNotBlank()) Text(v.description,fontSize=13.sp,color=Muted,maxLines=7,overflow=TextOverflow.Ellipsis)
        if(v.tags.isNotEmpty()) Text(v.tags.joinToString("  ·  "),fontSize=12.sp,color=Mint,maxLines=3,overflow=TextOverflow.Ellipsis)
        if(v.unsupported) Text("Requires an unsupported playback engine",fontSize=12.sp,color=Warning)
        if(v.notice) Text("Addon notice",fontSize=12.sp,color=Muted)
    }
}

/** Player owns its surface only while this screen is composed. Never log source URLs. */
@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
@Composable private fun NativePlayer(api:Api,media:Media,target:PlayTarget,prefs:NativePreferences,leave:()->Unit) {
    val context=LocalContext.current
    val player=remember(target) {
        ExoPlayer.Builder(context)
            .setSeekBackIncrementMs(prefs.number("seekSeconds",10).coerceIn(5,60)*1000L)
            .setSeekForwardIncrementMs(prefs.number("seekSeconds",10).coerceIn(5,60)*1000L)
            .build().apply {
            setMediaItem(MediaItem.fromUri(target.url))
            seekTo(target.startMs)
            prepare()
            playWhenReady=true
        }
    }
    var problem by remember { mutableStateOf("") }
    var buffering by remember { mutableStateOf(true) }
    var started by remember { mutableStateOf(player.isPlaying) }
    var lastPosition by remember { mutableLongStateOf(target.startMs) }
    val exit=remember { FocusRequester() }
    DisposableEffect(player) {
        val listener=object:Player.Listener {
            override fun onPlayerError(error:PlaybackException) { problem="Playback failed ("+error.errorCodeName+"). Return to versions and try another."; buffering=false }
            override fun onPlaybackStateChanged(state:Int) { buffering=state==Player.STATE_BUFFERING; if(state==Player.STATE_ENDED) lastPosition=player.currentPosition }
            override fun onIsPlayingChanged(isPlaying:Boolean) { if(isPlaying) started=true }
        }
        player.addListener(listener)
        val activity=context as? ComponentActivity
        val observer=LifecycleEventObserver { _, event -> if(event==Lifecycle.Event.ON_STOP) player.pause() }
        activity?.lifecycle?.addObserver(observer)
        onDispose {
            lastPosition=player.currentPosition.coerceAtLeast(0)
            activity?.lifecycle?.removeObserver(observer)
            player.removeListener(listener)
            player.release()
        }
    }
    LaunchedEffect(player,started) {
        if(!started) return@LaunchedEffect
        var reported=false
        try {
            // Reporting only begins after playback has actually advanced into playing state.
            withTimeoutOrNull(8000) {
                try { api.reportPlayback("/Sessions/Playing",media.id,target,lastPosition,false); reported=true }
                catch(e:CancellationException) { throw e } catch(_:Exception) {}
            }
            while(isActive) {
                delay(5000)
                lastPosition=player.currentPosition.coerceAtLeast(0)
                if(reported) withTimeoutOrNull(5000) {
                    try { api.reportPlayback("/Sessions/Playing/Progress",media.id,target,lastPosition,!player.isPlaying) }
                    catch(e:CancellationException) { throw e } catch(_:Exception) {}
                }
            }
        } finally {
            if(reported) withContext(NonCancellable) {
                withTimeoutOrNull(5000) {
                    try { api.reportPlayback("/Sessions/Playing/Stopped",media.id,target,lastPosition,true) }
                    catch(e:CancellationException) { throw e } catch(_:Exception) {}
                }
            }
        }
    }
    BackHandler { leave() }
    Box(Modifier.fillMaxSize().background(Color.Black)) {
        AndroidView(factory={ ctx -> PlayerView(ctx).apply {
            layoutParams=ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT)
            this.player=player
            useController=true
            controllerShowTimeoutMs=prefs.number("controlsSeconds",4).coerceIn(2,10)*1000
            setShowNextButton(false)
            setShowPreviousButton(false)
            isFocusable=true
            requestFocus()
        } },modifier=Modifier.fillMaxSize(),update={ it.player=player })
        if(buffering&&problem.isEmpty()) CircularProgressIndicator(Modifier.align(Alignment.Center).size(30.dp),color=Mint)
        if(problem.isNotEmpty()) Column(Modifier.align(Alignment.Center).widthIn(max=460.dp)
            .background(Ink,RoundedCornerShape(12.dp)).padding(22.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
            Text(problem,color=Warning)
            Action("Return to versions",Modifier.focusRequester(exit),onClick=leave)
            LaunchedEffect(problem) { exit.requestFocus() }
        }
    }
}
