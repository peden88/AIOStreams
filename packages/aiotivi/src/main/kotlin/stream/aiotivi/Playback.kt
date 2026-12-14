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
import androidx.compose.ui.input.key.*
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
import androidx.media3.common.C
import androidx.media3.common.Tracks
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import okhttp3.OkHttpClient
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import java.io.IOException
import java.util.concurrent.TimeUnit
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.common.AudioAttributes
import androidx.media3.ui.PlayerView
import coil.compose.AsyncImage
import kotlinx.coroutines.*

@Composable fun VersionPicker(browser: Browser, media: Media, finished:(()->Unit)?=null, close: () -> Unit) {
    var current by remember(media.id) { mutableStateOf(media) }
    var tried by remember(current.id) { mutableStateOf<Set<String>>(emptySet()) }
    var lastVersion by remember(current.id) { mutableStateOf(browser.lastVersion(current.id)) }
    var autoStart by remember { mutableStateOf(false) }
    var previousVersion by remember { mutableStateOf<Version?>(null) }
    var returnVersion by remember { mutableStateOf("") }
    var versions by remember(current.id) { mutableStateOf<List<Version>>(emptyList()) }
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
    fun completeFlow() { browser.refresh(); (finished ?: close).invoke() }
    BackHandler { if(target!=null) leavePlayer() else close() }
    LaunchedEffect(current.id,refresh) {
        loading=true; problem=""
        try { versions=withContext(Dispatchers.IO) { browser.api.versions(current.id, refresh=refresh>0) }.entries }
        catch(e:CancellationException) { throw e }
        catch(e:Exception) { problem=e.explain() }
        finally { loading=false }
    }
    val shown=remember(versions,filter) {
        val words=filter.trim().split(Regex("\\s+")).filter(String::isNotBlank)
        versions.filter { v -> v.notice || words.all { (v.name+" "+v.description+" "+v.tags.joinToString(" ")).contains(it,true) } }
    }
    suspend fun prepare(v:Version,position:Long?=null):PlayTarget {
        tried=tried+v.id
        returnVersion=v.id
        val ready=withContext(Dispatchers.IO) { browser.api.preparePlay(current,v,restart) }
        return if(position!=null) ready.copy(startMs=position.coerceAtLeast(0)) else ready
    }
    fun open(v:Version) {
        if(opening || loading || v.notice || v.unsupported) return
        opening=true; problem=""; tried=emptySet()
        scope.launch {
            try {
                val choices=listOf(v)+(if(browser.settings.flag("failover",true))
                    versions.filter { it.id!=v.id && !it.notice && !it.unsupported }.take(2) else emptyList())
                for(candidate in choices) {
                    try { target=prepare(candidate); problem=""; break }
                    catch(e:CancellationException) { throw e }
                    catch(e:Exception) { problem=e.explain() }
                }
            } finally { opening=false }
        }
    }
    LaunchedEffect(current.id,loading,autoStart) {
        if(!loading && autoStart) {
            autoStart=false
            val first=rankedVersions(versions,previousVersion).firstOrNull()
            if(first!=null) open(first) else completeFlow()
        }
    }
    val play=target
    if(play!=null) {
        key(play) {
            NativePlayer(browser,current,play,browser.settings,
                onStarted={
                    previousVersion=versions.firstOrNull { it.id==play.sourceId }
                    browser.rememberVersion(current.id,play.sourceId)
                    lastVersion=play.sourceId
                },
                finish={reason,position ->
                    target=null
                    opening=true
                    scope.launch {
                        try {
                            when(reason) {
                                "error" -> {
                                    problem="Playback failed. Select another version."
                                    if(browser.settings.flag("failover",true)) {
                                        for(candidate in rankedVersions(versions,previousVersion).filter { it.id !in tried }.take((3-tried.size).coerceAtLeast(0))) {
                                            try { target=prepare(candidate,position); problem=""; break }
                                            catch(e:CancellationException) { throw e } catch(_:Exception) {}
                                        }
                                    }
                                }
                                "ended", "next" -> {
                                    if((reason=="next" || browser.settings.flag("autoNext",true)) && current.type=="Episode") {
                                        val next=withContext(Dispatchers.IO) { browser.api.nextEpisode(current) }
                                        if(next!=null) {
                                            versions=emptyList(); filter=""; restart=false; loading=true
                                            current=next; autoStart=true
                                        } else completeFlow()
                                    } else completeFlow()
                                }
                                else -> { current=current.copy(positionMs=position); browser.updateMedia(current) }
                            }
                        } catch(e:CancellationException) { throw e }
                        catch(e:Exception) { problem=e.explain() }
                        finally { opening=false }
                    }
                })
        }
        return
    }
    BoxWithConstraints(Modifier.fillMaxSize().background(Ink)) {
        val art=current.backdrop
        if(art!=null) AsyncImage(art,null,Modifier.matchParentSize(),contentScale=ContentScale.Crop)
        Box(Modifier.matchParentSize().background(Brush.verticalGradient(listOf(Ink.copy(alpha=.65f),Ink,Ink))))
        val width=((maxWidth-76.dp)/2).coerceAtLeast(200.dp)
        val returnFocus=remember { FocusRequester() }
        val restoreIndex=shown.indexOfFirst { it.id==returnVersion && !it.notice && !it.unsupported }
        val rowState=rememberLazyListState()
        val columnState=rememberLazyListState()
        LaunchedEffect(restoreIndex,listMode,opening) {
            if(restoreIndex>=0 && !opening) {
                if(listMode) columnState.scrollToItem(restoreIndex) else rowState.scrollToItem(restoreIndex)
                withFrameNanos {}
                runCatching { returnFocus.requestFocus() }
            }
        }
        Column(Modifier.fillMaxSize().padding(horizontal=32.dp,vertical=18.dp),
            verticalArrangement=Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)) {
                Action("Back",Modifier.focusRequester(back),onClick=close)
                Text("Versions",fontSize=26.sp,fontWeight=FontWeight.Bold)
                Spacer(Modifier.weight(1f))
                Action(if(listMode) "Carousel" else "List") { listMode=!listMode }
                Action("Refresh",enabled=!loading&&!opening) { refresh++ }
            }
            TitleLogo(current,Modifier.widthIn(max=300.dp),fontSize=24)
            if(current.episodeLabel.isNotBlank()) Text(current.episodeLabel,fontSize=14.sp,color=Muted)
            Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(12.dp)) {
                Field("Filter versions",filter,modifier=Modifier.weight(1f)) { filter=it }
                if(current.positionMs>0) Action(if(restart) "Start from beginning" else "Resume",selected=restart,enabled=!opening) { restart=!restart }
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
                if(listMode) LazyColumn(Modifier.weight(1f),state=columnState,verticalArrangement=Arrangement.spacedBy(8.dp)) {
                    itemsIndexed(shown) { i, v -> VersionTile(v,Modifier.fillMaxWidth().then(if(i==restoreIndex) Modifier.focusRequester(returnFocus) else Modifier),!opening,v.id==lastVersion) { open(v) } }
                } else LazyRow(Modifier.weight(1f),state=rowState,horizontalArrangement=Arrangement.spacedBy(10.dp),
                    contentPadding=PaddingValues(vertical=4.dp)) {
                    itemsIndexed(shown) { i, v -> VersionTile(v,Modifier.width(width).fillMaxHeight(.94f).then(if(i==restoreIndex) Modifier.focusRequester(returnFocus) else Modifier),!opening,v.id==lastVersion) { open(v) } }
                }
            }
        }
    }
    LaunchedEffect(target) { if(target==null && returnVersion.isBlank()) { withFrameNanos {}; back.requestFocus() } }
}

@Composable private fun VersionTile(v:Version,modifier:Modifier,enabled:Boolean,last:Boolean,open:()->Unit) {
    var focused by remember { mutableStateOf(false) }
    val shape=RoundedCornerShape(10.dp)
    Column(modifier.onFocusChanged { focused=it.isFocused }
        .border(2.dp,if(focused) Mint else Color.White.copy(alpha=.12f),shape)
        .clip(shape).background(Panel.copy(alpha=.88f))
        .clickable(enabled=enabled&&!v.notice&&!v.unsupported,onClick=open)
        .padding(14.dp),verticalArrangement=Arrangement.spacedBy(7.dp)) {
        Row(verticalAlignment=Alignment.CenterVertically) {
            Text(v.name,Modifier.weight(1f),fontWeight=FontWeight.SemiBold,fontSize=16.sp,maxLines=4,overflow=TextOverflow.Ellipsis)
            if(last) Text("Last played",Modifier.background(Mint.copy(alpha=.16f),RoundedCornerShape(5.dp)).padding(5.dp),color=Mint,fontSize=10.sp)
        }
        if(v.description.isNotBlank()) Text(v.description,fontSize=13.sp,color=Muted,maxLines=7,overflow=TextOverflow.Ellipsis)
        if(v.tags.isNotEmpty()) Text(v.tags.joinToString("  ·  "),fontSize=12.sp,color=Mint,maxLines=3,overflow=TextOverflow.Ellipsis)
        if(v.unsupported) Text("Requires an unsupported playback engine",fontSize=12.sp,color=Warning)
        if(v.notice) Text("Addon notice",fontSize=12.sp,color=Muted)
    }
}

private fun clock(ms:Long):String {
    val seconds=(ms.coerceAtLeast(0)/1000)
    return if(seconds>=3600) "%d:%02d:%02d".format(seconds/3600,seconds/60%60,seconds%60)
        else "%02d:%02d".format(seconds/60,seconds%60)
}

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
private fun playbackFactory(context:android.content.Context,target:PlayTarget):DefaultMediaSourceFactory {
    val origin=target.url.toHttpUrlOrNull()
    val http=OkHttpClient.Builder().followSslRedirects(false).connectTimeout(15,TimeUnit.SECONDS)
        .readTimeout(25,TimeUnit.SECONDS).addNetworkInterceptor { chain ->
            val request=chain.request()
            if(!request.url.isHttps) throw IOException("Insecure playback redirect")
            val same=origin!=null && request.url.host==origin.host && request.url.port==origin.port
            val builder=request.newBuilder()
            target.headers.keys.forEach { builder.removeHeader(it) }
            if(same) target.headers.forEach { (key,value) -> builder.header(key,value) }
            chain.proceed(builder.build())
        }.build()
    return DefaultMediaSourceFactory(DefaultDataSource.Factory(context,OkHttpDataSource.Factory(http)))
}

/** Native controls; one player and reporting session per selected source. */
@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
@Composable private fun NativePlayer(browser:Browser,media:Media,target:PlayTarget,prefs:NativePreferences,
    onStarted:()->Unit,finish:(String,Long)->Unit) {
    val context=LocalContext.current
    val scope=rememberCoroutineScope()
    val api=browser.api
    val lifecycle=(context as? ComponentActivity)?.lifecycle
    val plan=remember(target) {
        val manager=context.getSystemService(android.content.Context.ACTIVITY_SERVICE) as android.app.ActivityManager
        val memory=android.app.ActivityManager.MemoryInfo().also { manager.getMemoryInfo(it) }
        vodBufferPlan(memory.totalMem/1048576L,manager.isLowRamDevice,prefs.string("bufferMode","Balanced"))
    }
    val player=remember(target) {
        val load=DefaultLoadControl.Builder().setBufferDurationsMs(plan.minimumMs,plan.maximumMs,plan.startupMs,plan.rebufferMs)
            .setTargetBufferBytes(plan.bytes).setPrioritizeTimeOverSizeThresholds(true).setBackBuffer(plan.backMs,true).build()
        ExoPlayer.Builder(context).setMediaSourceFactory(playbackFactory(context,target)).setLoadControl(load)
            .setSeekBackIncrementMs(prefs.number("seekSeconds",10).coerceIn(5,60)*1000L)
            .setSeekForwardIncrementMs(prefs.number("seekSeconds",10).coerceIn(5,60)*1000L)
            .build().apply {
                val item=MediaItem.Builder().setUri(target.url)
                target.mime?.let { item.setMimeType(it) }
                item.setSubtitleConfigurations(target.subtitles.map { sub ->
                    MediaItem.SubtitleConfiguration.Builder(android.net.Uri.parse(sub.url)).setMimeType(sub.mime)
                        .setLanguage(sub.language.ifBlank { "und" }).setLabel(sub.label.ifBlank { sub.language }).build()
                })
                setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(),true)
                setHandleAudioBecomingNoisy(true)
                val audio=browser.trackPreference(media.titleId,"audio")
                val text=browser.trackPreference(media.titleId,"text")
                trackSelectionParameters=trackSelectionParameters.buildUpon().apply {
                    if(audio.isNotBlank()) setPreferredAudioLanguage(audio)
                    if(text=="off") setTrackTypeDisabled(C.TRACK_TYPE_TEXT,true)
                    else if(text.isNotBlank()) setPreferredTextLanguage(text)
                }.build()
                setMediaItem(item.build()); seekTo(target.startMs); prepare(); playWhenReady=true
            }
    }
    var problem by remember { mutableStateOf("") }
    var buffering by remember { mutableStateOf(true) }
    var started by remember { mutableStateOf(player.isPlaying) }
    var ended by remember { mutableStateOf(false) }
    var playing by remember { mutableStateOf(player.isPlaying) }
    var position by remember { mutableLongStateOf(target.startMs) }
    var duration by remember { mutableLongStateOf(0L) }
    var buffered by remember { mutableLongStateOf(0L) }
    var tracks by remember { mutableStateOf(player.currentTracks) }
    var controls by remember { mutableStateOf(true) }
    var touch by remember { mutableIntStateOf(0) }
    var panel by remember { mutableStateOf("") }
    var finishing by remember { mutableStateOf(false) }
    var nextAvailable by remember(media.id) { mutableStateOf(false) }
    var visibleSpinner by remember { mutableStateOf(false) }
    val seekFocus=remember { FocusRequester() }
    val latestFinish by rememberUpdatedState(finish)
    val latestStart by rememberUpdatedState(onStarted)
    val activity=context as? ComponentActivity
    var reportJob by remember { mutableStateOf<Job?>(null) }
    val playFocus=remember { FocusRequester() }
    val hiddenFocus=remember { FocusRequester() }
    fun diagnostics():String {
        val video=player.videoFormat
        val audio=player.audioFormat
        return listOf(
            "Video: "+(video?.let { "${it.width} × ${it.height} · ${it.codecs ?: it.sampleMimeType.orEmpty()}" } ?: "Unknown"),
            "Audio: "+(audio?.let { "${it.channelCount} ch · ${it.codecs ?: it.sampleMimeType.orEmpty()}" } ?: "Unknown"),
            "Bitrate: "+(video?.bitrate?.takeIf { it>0 }?.let { "${it/1000} kbps" } ?: "Unknown"),
            "Dropped frames: "+(player.videoDecoderCounters?.droppedBufferCount ?: 0),
            "Buffer profile: "+prefs.string("bufferMode","Balanced")+" · "+(plan.bytes/1048576)+" MiB target",
            "Buffered: "+clock(buffered), "Position: "+clock(position)
        ).joinToString("\n")
    }
    fun leave(reason:String) {
        if(finishing) return
        finishing=true
        position=player.currentPosition.coerceAtLeast(0)
        browser.saveDiagnostics(diagnostics())
        player.pause()
        scope.launch {
            reportJob?.cancelAndJoin()
            latestFinish(reason,position)
        }
    }
    DisposableEffect(player) {
        val listener=object:Player.Listener {
            override fun onPlayerError(error:PlaybackException) { problem="Playback failed ("+error.errorCodeName+")."; buffering=false }
            override fun onPlaybackStateChanged(state:Int) {
                buffering=state==Player.STATE_BUFFERING
                if(state==Player.STATE_ENDED) ended=true
            }
            override fun onIsPlayingChanged(value:Boolean) { playing=value; if(value) started=true }
            override fun onTracksChanged(value:Tracks) { tracks=value }
        }
        player.addListener(listener)
        val observer=LifecycleEventObserver { _,event -> if(event==Lifecycle.Event.ON_PAUSE || event==Lifecycle.Event.ON_STOP) player.pause() }
        lifecycle?.addObserver(observer)
        activity?.window?.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        onDispose {
            position=player.currentPosition.coerceAtLeast(0)
            lifecycle?.removeObserver(observer)
            activity?.window?.clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            player.removeListener(listener); player.release()
        }
    }
    LaunchedEffect(player) {
        while(isActive) {
            position=player.currentPosition.coerceAtLeast(0)
            duration=player.duration.coerceAtLeast(0)
            buffered=player.bufferedPosition.coerceAtLeast(0)
            delay(400)
        }
    }
    LaunchedEffect(started) {
        if(started) {
            latestStart()
            reportJob=scope.launch {
                var reported=false
                try {
                    withTimeoutOrNull(8000) {
                        try { api.reportPlayback("/Sessions/Playing",media.id,target,position,false); reported=true }
                        catch(e:CancellationException) { throw e } catch(_:Exception) {}
                    }
                    while(isActive) {
                        delay(5000)
                        if(reported) withTimeoutOrNull(5000) {
                            try { api.reportPlayback("/Sessions/Playing/Progress",media.id,target,position,!playing) }
                            catch(e:CancellationException) { throw e } catch(_:Exception) {}
                        }
                    }
                } finally {
                    if(reported) withContext(NonCancellable) {
                        withTimeoutOrNull(5000) {
                            try { api.reportPlayback("/Sessions/Playing/Stopped",media.id,target,position,true) }
                            catch(e:CancellationException) { throw e } catch(_:Exception) {}
                        }
                    }
                }
            }
        }
    }
    LaunchedEffect(media.id,started) {
        if(started && media.type=="Episode") {
            delay(2500)
            try {
                val next=withContext(Dispatchers.IO) { api.nextEpisode(media) }
                nextAvailable=next!=null && withTimeoutOrNull(20_000) { withContext(Dispatchers.IO) { api.versions(next.id).entries.any { !it.notice && !it.unsupported } } }==true
            } catch(e:CancellationException) { throw e } catch(_:Exception) {}
        }
    }
    LaunchedEffect(buffering,playing,finishing) {
        visibleSpinner=false
        if(buffering && !finishing) {
            delay(if(started) 350L else 0L); visibleSpinner=true
            if(player.playWhenReady) {
                delay((prefs.number("stallSeconds",45).coerceIn(30,90)*1000L)-(if(started) 350L else 0L))
                if(player.playbackState==Player.STATE_BUFFERING && player.playWhenReady) problem="Playback stalled."
            }
        }
    }
    LaunchedEffect(ended) { if(ended) leave("ended") }
    LaunchedEffect(problem) {
        if(problem.isNotBlank()) {
            controls=true
            if(prefs.flag("failover",true)) leave("error")
        }
    }
    LaunchedEffect(controls,playing,touch,panel,problem,finishing) {
        if(controls && playing && panel.isEmpty() && problem.isEmpty() && !finishing) {
            delay(prefs.number("controlsSeconds",4).coerceIn(2,10)*1000L)
            controls=false
        }
    }
    LaunchedEffect(controls,panel) {
        withFrameNanos {}
        if(panel.isEmpty() && !finishing) { runCatching { if(controls) playFocus.requestFocus() else hiddenFocus.requestFocus() } }
    }
    BackHandler {
        if(panel.isNotEmpty()) panel=""
        else if(controls && problem.isBlank() && !finishing) controls=false
        else leave("back")
    }
    Box(Modifier.fillMaxSize().background(Color.Black).onPreviewKeyEvent { event ->
        if(event.type==KeyEventType.KeyDown) {
            touch++
            if(!controls && event.key in listOf(Key.DirectionUp,Key.DirectionDown,Key.DirectionLeft,Key.DirectionRight,Key.DirectionCenter,Key.Enter)) {
                controls=true; true
            } else if(event.key==Key.MediaPlayPause) {
                if(player.isPlaying) player.pause() else player.play(); controls=true; true
            } else false
        } else false
    }) {
        AndroidView(factory={ ctx -> PlayerView(ctx).apply {
            layoutParams=ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT)
            this.player=player; useController=false; isFocusable=false; isFocusableInTouchMode=false
        } },modifier=Modifier.fillMaxSize(),update={ it.player=player })
        if(!controls) Box(Modifier.fillMaxSize().focusRequester(hiddenFocus).focusable())
        if(visibleSpinner && problem.isEmpty()) CircularProgressIndicator(Modifier.align(Alignment.Center).size(28.dp),color=Mint)
        if(controls) {
            Box(Modifier.matchParentSize().background(Brush.verticalGradient(0f to Color.Black.copy(alpha=.66f),.28f to Color.Transparent,.64f to Color.Transparent,1f to Color.Black.copy(alpha=.92f))))
            Column(Modifier.align(Alignment.TopStart).padding(34.dp)) {
                TitleLogo(media,Modifier.widthIn(max=300.dp),26)
                if(media.episodeLabel.isNotBlank()) Text(media.episodeLabel,color=Color.White,fontSize=15.sp)
                if(!playing && !buffering && prefs.flag("pauseInfo",true)) {
                    Text(media.info,color=Muted,fontSize=13.sp)
                    Text(media.overview,Modifier.widthIn(max=480.dp),fontSize=13.sp,maxLines=4,overflow=TextOverflow.Ellipsis)
                }
            }
            Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(horizontal=34.dp,vertical=24.dp),
                verticalArrangement=Arrangement.spacedBy(10.dp)) {
                val total=duration.coerceAtLeast(1L)
                var seekFocused by remember { mutableStateOf(false) }
                Box(Modifier.fillMaxWidth().height(18.dp).focusRequester(seekFocus).onFocusChanged { seekFocused=it.isFocused }
                    .onPreviewKeyEvent { event ->
                        if(event.type==KeyEventType.KeyDown && event.key in listOf(Key.DirectionLeft,Key.DirectionRight)) {
                            val delta=prefs.number("seekSeconds",10)*1000L*(if(event.key==Key.DirectionLeft) -1 else 1)
                            if(player.isCurrentMediaItemSeekable) player.seekTo(seekPosition(player.currentPosition,duration,delta))
                            touch++; true
                        } else false
                    }.focusable().padding(vertical=5.dp).background(Color.White.copy(alpha=.22f),RoundedCornerShape(4.dp))
                    .border(1.dp,if(seekFocused) Color.White else Color.Transparent,RoundedCornerShape(4.dp))) {
                    Box(Modifier.fillMaxWidth((buffered.toFloat()/total).coerceIn(0f,1f)).fillMaxHeight().background(Color(0xFFB33A42)))
                    Box(Modifier.fillMaxWidth((position.toFloat()/total).coerceIn(0f,1f)).fillMaxHeight().background(Color(0xFF30C76B)))
                }
                Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
                    Text(clock(position),fontSize=13.sp,color=Color.White)
                    Spacer(Modifier.weight(1f))
                    Text(clock(position)+" / "+clock(duration),Modifier.background(Color.Black.copy(alpha=.55f),RoundedCornerShape(20.dp)).padding(horizontal=12.dp,vertical=5.dp),fontSize=13.sp)
                    Spacer(Modifier.weight(1f))
                    Text(if(duration>0) "Ends "+java.time.LocalTime.now().plusSeconds(((duration-position).coerceAtLeast(0))/1000).format(java.time.format.DateTimeFormatter.ofPattern("HH:mm")) else "",fontSize=13.sp,color=Muted)
                }
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.Center,verticalAlignment=Alignment.CenterVertically) {
                    Action("−"+prefs.number("seekSeconds",10)+"s") { player.seekBack(); touch++ }
                    Action(if(playing) "Pause" else "Play",Modifier.focusRequester(playFocus),enabled=!finishing) { if(playing) player.pause() else player.play(); touch++ }
                    Action("+"+prefs.number("seekSeconds",10)+"s") { player.seekForward(); touch++ }
                    Action("Audio") { panel="Audio" }
                    Action("Subtitles") { panel="Subtitles" }
                    Action("Stats") { panel="Statistics" }
                    Action("Versions") { leave("back") }
                    if(nextAvailable) Action("Next") { leave("next") }
                }
                if(problem.isNotBlank()) Text(problem,color=Warning,fontSize=13.sp)
                if(finishing) Text("Finishing playback…",color=Muted,fontSize=12.sp)
            }
        }
    }
    if(panel.isNotEmpty()) {
        val focus=remember { FocusRequester() }
        val type=if(panel=="Audio") C.TRACK_TYPE_AUDIO else C.TRACK_TYPE_TEXT
        AlertDialog(onDismissRequest={panel=""},title={Text(panel)},text={
            Column(Modifier.heightIn(max=300.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(6.dp)) {
                if(panel=="Statistics") Text(diagnostics(),fontSize=14.sp)
                else {
                    Action(if(type==C.TRACK_TYPE_TEXT) "Off" else "Automatic") {
                        player.trackSelectionParameters=player.trackSelectionParameters.buildUpon().clearOverridesOfType(type)
                            .setTrackTypeDisabled(type,type==C.TRACK_TYPE_TEXT).build()
                        browser.rememberTrack(media.titleId,if(type==C.TRACK_TYPE_TEXT) "text" else "audio",if(type==C.TRACK_TYPE_TEXT) "off" else "")
                        panel=""
                    }
                    tracks.groups.filter { it.type==type }.forEach { group ->
                        for(i in 0 until group.length) {
                            val format=group.getTrackFormat(i)
                            val name=listOfNotNull(format.label,format.language,format.codecs).distinct().joinToString(" · ").ifBlank { "Track "+(i+1) }
                            Action(name,enabled=group.isTrackSupported(i),selected=group.isTrackSelected(i)) {
                                player.trackSelectionParameters=player.trackSelectionParameters.buildUpon().setTrackTypeDisabled(type,false)
                                    .setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup,i)).build()
                                browser.rememberTrack(media.titleId,if(type==C.TRACK_TYPE_TEXT) "text" else "audio",format.language.orEmpty())
                                panel=""
                            }
                        }
                    }
                }
            }
        },confirmButton={Action("Close",Modifier.focusRequester(focus)) { panel="" }})
        LaunchedEffect(panel) { withFrameNanos {}; focus.requestFocus() }
    }
}
