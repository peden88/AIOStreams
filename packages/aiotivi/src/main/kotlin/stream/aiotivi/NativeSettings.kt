package stream.aiotivi

import android.content.SharedPreferences
import androidx.compose.runtime.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.ui.*
import androidx.compose.ui.focus.*
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

// Device preferences are deliberately distinct from shared web settings.
class NativePreferences(private val prefs: SharedPreferences?) {
    private var revision by mutableIntStateOf(0)
    fun flag(key: String, default: Boolean): Boolean { revision; return prefs?.getBoolean(key, default) ?: default }
    fun number(key: String, default: Int): Int { revision; return prefs?.getInt(key, default) ?: default }
    fun string(key: String, default: String): String { revision; return prefs?.getString(key, default) ?: default }
    fun set(key: String, value: Boolean) { prefs?.edit()?.putBoolean(key,value)?.apply(); revision++ }
    fun set(key: String, value: Int) { prefs?.edit()?.putInt(key,value)?.apply(); revision++ }
    fun set(key: String, value: String) { prefs?.edit()?.putString(key,value)?.apply(); revision++ }
    val focusDelay get() = number("focusDelay", 180).coerceIn(0, 650)
    val lookahead get() = number("lookahead", 2).coerceIn(0, 5)
    val posters get() = number("posters", 8).coerceIn(5, 10)
    val landscape get() = number("landscape", 3).coerceIn(2, 4)
    val navigation get() = string("navigation","Search,Live TV,Discover,Activity,Library").split(",")
        .filter { it in navigationOptions }.distinct()
    val hidden get() = string("hiddenNav","").split(",").toSet()
}
private val navigationOptions = listOf("Search","Live TV","Discover","Activity","Library")
private data class Section(val name: String, val description: String, val group: String)
private val sections = listOf(
    Section("Playback","Versions, next episode and skipping","Watching"),
    Section("Player","Playback engine and controls","Watching"),
    Section("Audio","Language and output","Watching"),
    Section("Subtitles","Language and subtitle appearance","Watching"),
    Section("Interface","Navigation and labels","Look and feel"),
    Section("Browsing","Home, posters and episodes","Look and feel"),
    Section("Theme","Colours and artwork","Look and feel"),
    Section("Account","Profiles, sign-in and server","App"),
    Section("Connected devices","Remote control and handoff","App"),
    Section("App Sync & Backup","Cross-device settings","App"),
    Section("Performance","Catalogue and metadata readiness","App"),
    Section("Cache","Saved artwork and metadata","App"),
    Section("Android app","Version and troubleshooting","App"),
    Section("About","Build information","App")
)
@Composable private fun Option(label: String, value: String, action: () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, Modifier.weight(1f).padding(end = 12.dp), fontSize = 15.sp, color = Color.White)
        Action(value, Modifier.widthIn(min = 100.dp), onClick = action)
    }
}
@Composable private fun Toggle(p: NativePreferences, key: String, label: String, default: Boolean) {
    val value = p.flag(key,default)
    var focused by remember { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth().onFocusChanged { focused=it.isFocused }
        .border(1.dp,if(focused) Mint else Color.Transparent,RoundedCornerShape(10.dp))
        .background(Panel.copy(alpha=.45f),RoundedCornerShape(10.dp))
        .clickable { p.set(key,!value) }.padding(horizontal=14.dp,vertical=7.dp),
        verticalAlignment=Alignment.CenterVertically) {
        Text(label,Modifier.weight(1f),fontSize=15.sp)
        Switch(checked=value,onCheckedChange=null)
    }
}
@Composable private fun Choose(p: NativePreferences, key: String, label: String, default: Int, values: List<Int>, suffix: String = "") {
    val value = p.number(key, default)
    Column(Modifier.fillMaxWidth().background(Panel.copy(alpha=.45f),RoundedCornerShape(10.dp)).padding(horizontal=14.dp,vertical=6.dp)) {
        Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically) {
            Text(label,Modifier.weight(1f),fontSize=15.sp)
            Text(value.toString()+suffix,color=Mint,fontSize=13.sp)
        }
        Slider(value=values.indexOf(value).coerceAtLeast(0).toFloat(),onValueChange={ p.set(key,values[kotlin.math.round(it).toInt().coerceIn(0,values.lastIndex)]) },
            valueRange=0f..values.lastIndex.toFloat(),steps=(values.size-2).coerceAtLeast(0))
    }
}
@Composable fun NativeSettings(session: Session, browser: Browser, back: () -> Unit) {
    val p = browser.settings
    var section by remember { mutableStateOf("Interface") }
    var query by remember { mutableStateOf("") }
    val first = remember { FocusRequester() }
    val pane = remember { FocusRequester() }
    var requestedPane by remember { mutableStateOf<String?>(null) }
    val keywords=mapOf("Playback" to "failover automatic next episode version picker", "Player" to "skip length auto-hide diagnostics buffer startup pause info stall", "Browsing" to "poster landscape watched indicators progress pinned", "Interface" to "navigation labels rail menu", "Performance" to "prefetch lookahead focus delay")
    val sectionsShown = sections.filter { query.isBlank() || (it.name+" "+it.description+" "+keywords[it.name].orEmpty()).contains(query,true) }
    Row(Modifier.fillMaxSize().background(Ink).padding(horizontal = 32.dp, vertical = 20.dp),
        horizontalArrangement = Arrangement.spacedBy(28.dp)) {
        Column(Modifier.width(218.dp).fillMaxHeight(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Action("Back", Modifier.focusRequester(first), onClick = back)
                Text("Settings",fontSize=23.sp,fontWeight=FontWeight.Bold)
            }
            Field("Search settings",query) { query=it }
            LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                sectionsShown.groupBy { it.group }.forEach { (group, entries) ->
                    item { Text(group.uppercase(),Modifier.padding(top=10.dp,bottom=4.dp),color=Muted,fontSize=10.sp) }
                    items(entries,key={it.name}) { entry ->
                        var focused by remember { mutableStateOf(false) }
                        Box(Modifier.fillMaxWidth().onFocusChanged {
                            focused=it.isFocused
                            if (it.isFocused) section=entry.name
                        }.onPreviewKeyEvent {
                            if (it.key==Key.DirectionRight && it.type==KeyEventType.KeyDown) {
                                section=entry.name
                                requestedPane=entry.name
                                true
                            } else false
                        }.border(1.dp,if(focused) Mint else Color.Transparent,RoundedCornerShape(7.dp))
                            .background(if(section==entry.name) Panel else Color.Transparent,RoundedCornerShape(7.dp))
                            .clickable { section=entry.name }.padding(12.dp)) {
                            Text(entry.name,fontSize=14.sp,fontWeight=if(section==entry.name) FontWeight.Bold else FontWeight.Normal)
                        }
                    }
                }
            }
        }
        key(section) {
            Column(Modifier.weight(1f).fillMaxHeight().verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(9.dp)) {
                Text(section,fontSize=29.sp,fontWeight=FontWeight.Bold)
                Text(sections.first { it.name==section }.description,color=Muted,fontSize=14.sp)
                Divider(color=Panel)
                // This target is always present and cannot belong to a stale section.
                Action("Back to categories", Modifier.focusRequester(pane)) { first.requestFocus() }
                when(section) {
                    "Playback" -> {
                        Toggle(p,"versionsList","Open version picker as a list",false)
                        Toggle(p,"failover","Automatically try another version",true)
                        Toggle(p,"autoNext","Automatically play next episode",true)
                        Text("Failover tries at most three versions. Skip segments are not ported yet.",color=Muted,fontSize=13.sp)
                    }
                    "Player" -> {
                        Choose(p,"seekSeconds","Skip length",10,listOf(5,10,15,30,60)," s")
                        Choose(p,"controlsSeconds","Controls auto-hide",4,listOf(2,4,6,8,10)," s")
                        Toggle(p,"pauseInfo","Show synopsis when paused",true)
                        Choose(p,"stallSeconds","Playback stall timeout",45,listOf(30,45,60,90)," s")
                        Option("VOD buffering",p.string("bufferMode","Balanced")) {
                            val modes=listOf("Fast start","Balanced","Stable")
                            p.set("bufferMode",modes[(modes.indexOf(p.string("bufferMode","Balanced"))+1).coerceAtLeast(0)%modes.size])
                        }
                        Text("Buffer memory targets adapt to the device. Engine switching and advanced passthrough remain unavailable.",color=Muted,fontSize=13.sp)
                        if(browser.playbackDiagnostics.isNotBlank()) Text(browser.playbackDiagnostics,color=Muted,fontSize=13.sp)
                    }
                    "Audio","Subtitles" -> Text("Select available tracks from the player. The last selected language (or subtitles off) is remembered per title/series on this device. Advanced output settings remain unavailable.",color=Muted,fontSize=14.sp)
                    "Interface" -> {
                        Toggle(p,"navLabels","Navigation labels",false)
                        Toggle(p,"dockedRail","Keep navigation rail visible",false)
                        Text("Navigation menu",fontSize=18.sp,fontWeight=FontWeight.SemiBold)
                        Text("Home and Settings are always available.",color=Muted,fontSize=12.sp)
                        p.navigation.forEachIndexed { i, name ->
                            Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(6.dp)) {
                                Text(name,Modifier.weight(1f),fontSize=14.sp)
                                Action(if(name in p.hidden) "Hidden" else "Shown") {
                                    val next=if(name in p.hidden) p.hidden-name else p.hidden+name
                                    p.set("hiddenNav",next.filter { it.isNotBlank() }.joinToString(","))
                                }
                                Action("↑",enabled=i>0) {
                                    val next=p.navigation.toMutableList(); next.add(i-1,next.removeAt(i)); p.set("navigation",next.joinToString(","))
                                }
                                Action("↓",enabled=i<p.navigation.lastIndex) {
                                    val next=p.navigation.toMutableList(); next.add(i+1,next.removeAt(i)); p.set("navigation",next.joinToString(","))
                                }
                            }
                        }
                    }
                    "Browsing" -> {
                        Toggle(p,"heroArt","Hero background artwork",true)
                        Toggle(p,"heroFade","Fade between hero images",true)
                        Toggle(p,"artPrefetch","Prefetch nearby card artwork",true)
                        Toggle(p,"rowSnap","Snap catalogue rows on focus",true)
                        Toggle(p,"posterNames","Titles under posters",true)
                        Toggle(p,"watched","Watched indicators",true)
                        Toggle(p,"progress","Playback progress indicators",true)
                        Toggle(p,"hideWatched","Hide watched titles in Library",false)
                        Toggle(p,"resumeRow","Continue Watching row",true)
                        Toggle(p,"nextRow","Up Next row",true)
                        Toggle(p,"pinnedRow","Pinned Shows row",true)
                        Toggle(p,"pinCountdown","Pinned release countdowns",true)
                        Choose(p,"posters","Posters per row",8,listOf(5,6,7,8,9,10))
                        Choose(p,"landscape","Landscape cards per row",3,listOf(2,3,4))
                    }
                    "Theme" -> {
                        Toggle(p,"heroArt","Background from artwork",true)
                        Text("Native charcoal theme. Custom CSS applies to the web interface only.",color=Muted,fontSize=14.sp)
                    }
                    "Account" -> {
                        Text(browser.api.account?.user?.name.orEmpty(),fontSize=20.sp)
                        Text(browser.api.base,color=Muted,fontSize=13.sp)
                        Option("Ask who is watching on launch",if(session.askProfile) "On" else "Off") { session.setAskProfile(!session.askProfile) }
                        Action("Switch profile",enabled=!session.busy) { session.profiles() }
                        Action("Change server / Sign out",enabled=!session.busy) { session.logout() }
                        Prompt(session)
                    }
                    "Performance" -> {
                        Option("Performance profile",p.string("preset","Performance")) {
                            val names=listOf("Quality","Balanced","Performance","Ultra")
                            val n=names[(names.indexOf(p.string("preset","Performance"))+1)%names.size]
                            p.set("preset",n); p.set("lookahead",when(n){"Quality"->1;"Balanced"->2;"Ultra"->4;else->3})
                            p.set("focusDelay",when(n){"Quality"->300;"Balanced"->220;"Ultra"->100;else->180})
                        }
                        Choose(p,"lookahead","Catalogue lookahead (rows)",2,listOf(0,1,2,3,4,5))
                        Toggle(p,"prefetch","Prefetch focused titles",true)
                        Choose(p,"focusDelay","Focus delay",180,listOf(0,100,180,220,300,450,650)," ms")
                        Text("Native lazy lists remain enabled. Requests are bounded to three catalogue jobs.",color=Muted,fontSize=13.sp)
                    }
                    "Cache" -> {
                        Text("Clear the current profile’s in-memory catalogue and metadata and reload.",color=Muted,fontSize=14.sp)
                        Action("Clear catalogue cache") { browser.refresh() }
                    }
                    "Android app","About" -> {
                        Text("AIOtivi "+BuildConfig.VERSION_NAME,fontSize=20.sp)
                        Text("Native Kotlin / Jetpack Compose · Android TV",color=Muted,fontSize=14.sp)
                        Text("Signed updates retain the independent native package.",color=Muted,fontSize=13.sp)
                        Action("Refresh library") { browser.refresh() }
                    }
                    else -> Text("Not yet available in the native browsing alpha. This section is reserved for the corresponding feature port.",color=Muted,fontSize=15.sp)
                }
            }
        }
    }
    LaunchedEffect(Unit) { first.requestFocus() }
    LaunchedEffect(section,requestedPane) {
        if(requestedPane==section) {
            withFrameNanos {}
            pane.requestFocus()
            requestedPane=null
        }
    }
}
