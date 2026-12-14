package stream.aiotivi

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import androidx.compose.foundation.*
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.*
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.layout.ContentScale
import coil.compose.AsyncImage

val Ink = Color(0xFF0D1921)
val Mint = Color(0xFF18C8FF)
val Muted = Color(0xFFB8C6D6)
val Panel = Color(0xFF25333D)
val Warning = Color(0xFFFFBE93)

class MainActivity : ComponentActivity() {
    private val session by viewModels<Session>()
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme(colorScheme = darkColorScheme(
                background = Ink, surface = Ink, onSurface = Color.White,
                primary = Mint, onPrimary = Ink, outline = Muted
            )) {
                Surface(Modifier.fillMaxSize(), color = Ink) {
                    val home = session.home
                    when {
                        session.checkingSession -> Box(Modifier.fillMaxSize(),contentAlignment=Alignment.Center) {
                            Column(horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(14.dp)) {
                                CircularProgressIndicator(Modifier.size(28.dp),color=Mint,strokeWidth=3.dp)
                                Text("Restoring session",color=Muted)
                            }
                        }
                        session.picking.isNotEmpty() -> Picker(session)
                        home != null -> key(home) { Catalogue(session, home) }
                        else -> Login(session)
                    }
                }
            }
        }
    }
}

@Composable fun Brand() {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text("AIO", color = Color.White, fontSize = 22.sp, fontWeight = FontWeight.Black)
        Text("tivi", color = Mint, fontSize = 22.sp, fontWeight = FontWeight.Black)
    }
}

@Composable fun Action(label: String, modifier: Modifier = Modifier, enabled: Boolean = true,
                       selected: Boolean = false, onClick: () -> Unit) {
    val source = remember { MutableInteractionSource() }
    val active by source.collectIsFocusedAsState()
    val shape = RoundedCornerShape(20.dp)
    val primary = label.startsWith("▶") || label=="Sign in"
    val bg = when { primary && enabled -> Color.White; active -> Panel.copy(alpha=.92f); selected -> Color(0xFF244957); else -> Panel.copy(alpha=.72f) }
    Box(modifier.border(2.dp,if(active) Mint else Color.Transparent,shape).clip(shape).background(bg).clickable(
        enabled = enabled, interactionSource = source, indication = null, onClick = onClick
    ).padding(horizontal = 16.dp, vertical = 10.dp), contentAlignment = Alignment.Center) {
        Text(label, fontSize = 14.sp, lineHeight = 18.sp, fontWeight = FontWeight.SemiBold,
            maxLines = 1, overflow = TextOverflow.Ellipsis,
            color = when { !enabled -> Color.Gray; primary -> Ink; else -> Color.White })
    }
}

@Composable fun Prompt(session: Session) {
    if (session.busy) LinearProgressIndicator(Modifier.fillMaxWidth(), color = Mint)
    if (session.error.isNotEmpty()) Text(session.error, color = Warning, fontSize = 14.sp)
}

@Composable fun Field(label: String, value: String, secret: Boolean = false,
                      modifier: Modifier = Modifier, edit: (String) -> Unit) {
    OutlinedTextField(value, edit, modifier.fillMaxWidth(), singleLine = true,
        shape = RoundedCornerShape(12.dp), label = { Text(label) },
        visualTransformation = if (secret) PasswordVisualTransformation() else VisualTransformation.None,
        keyboardOptions = KeyboardOptions(keyboardType = when {
            secret && label=="PIN" -> KeyboardType.NumberPassword
            secret -> KeyboardType.Password
            label.startsWith("Server") -> KeyboardType.Uri
            else -> KeyboardType.Text
        }, autoCorrectEnabled = false))
}

@Composable private fun Gate(title: String, hint: String, body: @Composable ColumnScope.() -> Unit) {
    Row(Modifier.fillMaxSize().background(Brush.linearGradient(listOf(Color(0xFF172C38), Ink, Color(0xFF080D13))))
        .padding(horizontal = 48.dp, vertical = 24.dp), verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(48.dp)) {
        Column(Modifier.weight(0.88f), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Brand()
            Text(title, fontWeight = FontWeight.Bold, fontSize = 35.sp, lineHeight = 40.sp)
            Text(hint, color = Muted, fontSize = 16.sp, lineHeight = 23.sp)
            Text("Secure connection · Android TV", color = Muted, fontSize = 11.sp, letterSpacing = .5.sp)
        }
        Column(Modifier.weight(1.12f).verticalScroll(rememberScrollState()).background(Panel.copy(alpha=.42f),RoundedCornerShape(18.dp)).padding(22.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp), content = body)
    }
}

@Composable private fun Login(session: Session) {
    var host by remember(session.server) { mutableStateOf(session.server) }
    var name by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    val initial = remember { FocusRequester() }
    val code = session.pairing
    when {
        code.isNotEmpty() -> {
            BackHandler { session.cancelPair() }
            Gate("Quick Connect", "Approve this code in Quick Connect on your signed-in device.") {
                Text(code, Modifier.background(Color.Black.copy(alpha=.32f),RoundedCornerShape(14.dp)).padding(20.dp), fontSize = 44.sp, fontWeight = FontWeight.Bold, letterSpacing = 6.sp, color = Mint)
                Text("Waiting for approval…",color=Muted,fontSize=14.sp)
                Action("Cancel", Modifier.focusRequester(initial)) { session.cancelPair() }
                LaunchedEffect(Unit) { initial.requestFocus() }
            }
        }
        session.restoreFailed -> Gate("Reconnect", "Your saved session is still on this TV.") {
            Prompt(session)
            Action("Retry", Modifier.focusRequester(initial)) { session.restore() }
            Action("Forget session") { session.logout() }
            LaunchedEffect(Unit) { initial.requestFocus() }
        }
        else -> Gate("Sign in", "Connect to your AIOStreams server using your account credentials or Quick Connect.") {
            Field("Server · https://host/jellyfin", host, modifier=Modifier.focusRequester(initial)) { host = it }
            Field("UUID, alias or username", name) { name = it }
            Field("Password or PIN", password, true) { password = it }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Action("Sign in", enabled = !session.busy) { session.login(host, name, password) }
                Action("Quick Connect", enabled = !session.busy) { session.pair(host) }
            }
            Prompt(session)
            LaunchedEffect(Unit) { initial.requestFocus() }
        }
    }
}

@Composable private fun Picker(session: Session) {
    var chosen by remember { mutableStateOf<Profile?>(null) }
    var secret by remember { mutableStateOf("") }
    var pin by remember { mutableStateOf("") }
    val focus = remember { FocusRequester() }
    val target = chosen
    fun back() {
        if(target != null) { secret=""; pin=""; chosen=null }
        else session.cancelProfiles()
    }
    BackHandler { if(!session.busy) back() }
    Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Ink,Color(0xFF101D26),Ink))),
        contentAlignment=Alignment.Center) {
        if(target==null) {
            Column(Modifier.fillMaxWidth().padding(horizontal=36.dp),horizontalAlignment=Alignment.CenterHorizontally,
                verticalArrangement=Arrangement.spacedBy(22.dp)) {
                Text("Who’s watching?",fontSize=34.sp,fontWeight=FontWeight.Bold)
                LazyRow(contentPadding=PaddingValues(horizontal=12.dp,vertical=8.dp),
                    horizontalArrangement=Arrangement.spacedBy(22.dp)) {
                    itemsIndexed(session.picking,key={_,p->p.id}) { index, profile ->
                        var active by remember { mutableStateOf(false) }
                        val shape=RoundedCornerShape(13.dp)
                        Column(Modifier.width(116.dp)
                            .then(if(index==0) Modifier.focusRequester(focus) else Modifier)
                            .onFocusChanged { active=it.isFocused }
                            .clickable(enabled=!session.busy) {
                                if(profile.needs.isEmpty()) session.choose(profile,"") else chosen=profile
                            },horizontalAlignment=Alignment.CenterHorizontally,
                            verticalArrangement=Arrangement.spacedBy(10.dp)) {
                            Box(Modifier.size(108.dp).border(3.dp,if(active) Mint else Color.Transparent,shape)
                                .padding(5.dp).clip(shape).background(Panel),contentAlignment=Alignment.Center) {
                                Text(profile.name.take(1).uppercase(),fontSize=45.sp,fontWeight=FontWeight.Bold,color=Color.White)
                                if(profile.avatar!=null) AsyncImage(profile.avatar,null,Modifier.matchParentSize(),contentScale=ContentScale.Crop)
                                if(profile.needs.isNotEmpty()) Text("•",Modifier.align(Alignment.BottomEnd).padding(6.dp),color=Mint,fontSize=19.sp)
                            }
                            Text(profile.name,fontSize=16.sp,fontWeight=if(active) FontWeight.Bold else FontWeight.Normal,
                                maxLines=1,overflow=TextOverflow.Ellipsis)
                        }
                    }
                }
                Row(horizontalArrangement=Arrangement.spacedBy(10.dp)) {
                    if(session.home!=null) Action("Back",enabled=!session.busy) { session.cancelProfiles() }
                    Action("Sign out",enabled=!session.busy) { session.logout() }
                }
                Box(Modifier.widthIn(max=450.dp)) { Prompt(session) }
            }
        } else {
            Column(Modifier.widthIn(max=430.dp).padding(24.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
                Text(target.name,fontSize=30.sp,fontWeight=FontWeight.Bold)
                Text(if(target.needs=="pin") "Enter your profile PIN" else "Unlock profile",color=Muted)
                val both=target.needs=="password-pin"
                Field(if(both || target.needs=="password") "Password" else "PIN",secret,true,Modifier.focusRequester(focus)) { secret=it }
                if(both) Field("PIN",pin,true) { pin=it }
                Row(horizontalArrangement=Arrangement.spacedBy(10.dp)) {
                    Action("Open profile",enabled=!session.busy && secret.isNotBlank() && (!both || pin.isNotBlank())) {
                        session.choose(target,if(both) secret+"/"+pin else secret)
                    }
                    Action("Back",enabled=!session.busy) { back() }
                }
                Prompt(session)
            }
        }
    }
    LaunchedEffect(target) { withFrameNanos {}; focus.requestFocus() }
}
