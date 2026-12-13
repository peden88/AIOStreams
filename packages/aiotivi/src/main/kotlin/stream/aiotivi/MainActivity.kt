package stream.aiotivi

import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import androidx.compose.foundation.*
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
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

val Ink = Color(0xFF080D15)
val Mint = Color(0xFF6CF1C8)
val Muted = Color(0xFFB8C6D6)
val Panel = Color(0xFF172230)
val Warning = Color(0xFFFFBE93)

class MainActivity : ComponentActivity() {
    private val session by viewModels<Session>()
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        setContent {
            MaterialTheme(colorScheme = darkColorScheme(
                background = Ink, surface = Ink, onSurface = Color.White,
                primary = Mint, onPrimary = Ink, outline = Muted
            )) {
                Surface(Modifier.fillMaxSize(), color = Ink) {
                    val home = session.home
                    when {
                        home != null -> key(home) { Catalogue(session, home) }
                        session.picking.isNotEmpty() -> Picker(session)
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
    val bg = when { active -> Mint; selected -> Color(0xFF254D48); else -> Panel }
    Box(modifier.clip(shape).background(bg).clickable(
        enabled = enabled, interactionSource = source, indication = null, onClick = onClick
    ).padding(horizontal = 16.dp, vertical = 10.dp), contentAlignment = Alignment.Center) {
        Text(label, fontSize = 14.sp, lineHeight = 18.sp, fontWeight = FontWeight.SemiBold,
            maxLines = 1, overflow = TextOverflow.Ellipsis,
            color = when { !enabled -> Color.Gray; active -> Ink; else -> Color.White })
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
            secret -> KeyboardType.Password
            label.startsWith("Server") -> KeyboardType.Uri
            else -> KeyboardType.Text
        }, autoCorrectEnabled = false))
}

@Composable private fun Gate(title: String, hint: String, body: @Composable ColumnScope.() -> Unit) {
    Row(Modifier.fillMaxSize().background(Brush.linearGradient(listOf(Color(0xFF103B40), Ink, Ink)))
        .padding(horizontal = 48.dp, vertical = 24.dp), verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(48.dp)) {
        Column(Modifier.weight(0.88f), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Brand()
            Text(title, fontWeight = FontWeight.Bold, fontSize = 35.sp, lineHeight = 40.sp)
            Text(hint, color = Muted, fontSize = 16.sp, lineHeight = 23.sp)
            Text("ANDROID TV   /   ${BuildConfig.VERSION_NAME}", color = Mint, fontSize = 11.sp, letterSpacing = 1.sp)
        }
        Column(Modifier.weight(1.12f).verticalScroll(rememberScrollState()).padding(vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp), content = body)
    }
}

@Composable private fun Login(session: Session) {
    var host by remember { mutableStateOf(session.server) }
    var name by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    val initial = remember { FocusRequester() }
    val code = session.pairing
    when {
        code.isNotEmpty() -> {
            BackHandler { session.cancelPair() }
            Gate("Quick Connect", "Approve this code in Quick Connect on your signed-in device.") {
                Text(code, fontSize = 44.sp, fontWeight = FontWeight.Bold, letterSpacing = 6.sp, color = Mint)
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
        else -> Gate("Your library,\non TV.", "Use your AIOStreams server address. Sign in below or use Quick Connect. This preview supports browsing only.") {
            Field("Server · https://host/jellyfin", host) { host = it }
            Field("UUID, alias or username", name) { name = it }
            Field("Password or PIN", password, true) { password = it }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Action("Sign in", enabled = !session.busy) { session.login(host, name, password) }
                Action("Quick Connect", Modifier.focusRequester(initial), enabled = !session.busy) { session.pair(host) }
            }
            Prompt(session)
            LaunchedEffect(session.busy) {
                if (!session.busy && session.error.isEmpty()) initial.requestFocus()
            }
        }
    }
}

@Composable private fun Picker(session: Session) {
    var chosen by remember { mutableStateOf<Profile?>(null) }
    var secret by remember { mutableStateOf("") }
    val focus = remember { FocusRequester() }
    val target = chosen
    fun back() { secret = ""; chosen = null }
    BackHandler(enabled = target != null) { if (!session.busy) back() }
    Gate("Who’s watching?", "Choose your AIOStreams profile to open its library.") {
        if (target == null) {
            session.picking.forEachIndexed { index, profile ->
                Action(profile.name, Modifier.fillMaxWidth().then(
                    if (index == 0) Modifier.focusRequester(focus) else Modifier), enabled = !session.busy) {
                    if (profile.needs.isEmpty()) session.choose(profile, "") else chosen = profile
                }
            }
            Action("Sign out", enabled = !session.busy) { session.logout() }
        } else {
            Text(target.name, fontSize = 22.sp, fontWeight = FontWeight.Bold)
            Field(when (target.needs) {
                "password-pin" -> "Password/PIN separated by /"
                "password" -> "Password"
                else -> "PIN"
            }, secret, true, Modifier.focusRequester(focus)) { secret = it }
            Action("Open profile", enabled = !session.busy) { session.choose(target, secret) }
            Action("Back", enabled = !session.busy) { back() }
        }
        Prompt(session)
        LaunchedEffect(target, session.busy) { if (!session.busy) focus.requestFocus() }
    }
}
