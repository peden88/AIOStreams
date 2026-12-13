package stream.aiotivi

import android.app.Application
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.compose.runtime.*
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.*
import org.json.JSONObject
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

// One device-bound session. Passwords, PINs and Quick Connect secrets never go to disk.
private class Vault(app: Application) {
    private val prefs = app.getSharedPreferences("session", 0)
    private val alias = "aiotivi-session"
    val device = prefs.getString("device", null) ?: UUID.randomUUID().toString().also {
        prefs.edit().putString("device", it).apply()
    }
    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(alias, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance("AES", "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }
    @Synchronized fun save(a: Account?) {
        if (a == null) {
            prefs.edit().remove("saved").commit()
            return
        }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val data = JSONObject().put("base", a.base).put("token", a.token).put("id", a.user.id)
        val bytes = cipher.iv + cipher.doFinal(data.toString().toByteArray())
        check(prefs.edit().putString("saved", Base64.encodeToString(bytes, Base64.NO_WRAP)).commit())
    }
    @Synchronized fun read(): Account? {
        val raw = prefs.getString("saved", null) ?: return null
        val bytes = Base64.decode(raw, Base64.NO_WRAP)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, 12))
        val data = JSONObject(String(cipher.doFinal(bytes, 12, bytes.size - 12)))
        return Account(address(data.getString("base"), BuildConfig.DEBUG), data.getString("token"),
            Profile(data.getString("id"), "Viewer"))
    }
}

fun Exception.explain() = when (this) {
    is Problem -> hint
    is java.net.SocketTimeoutException -> "The server timed out. Try again."
    is javax.net.ssl.SSLException -> "Check the server’s HTTPS certificate."
    is java.io.IOException -> "Could not reach the server. Check the address and connection."
    is org.json.JSONException -> "Unexpected response. Check your Jellyfin API address."
    else -> "Unable to finish. Please retry."
}

class Session(app: Application) : AndroidViewModel(app) {
    private val vault = Vault(app)
    private val preferences = app.getSharedPreferences("native-library", 0)
    private var askProfileState by mutableStateOf(preferences.getBoolean("askProfile", true))
    val askProfile: Boolean get() = askProfileState
    fun setAskProfile(value: Boolean) {
        askProfileState = value
        preferences.edit().putBoolean("askProfile", value).apply()
    }
    var checkingSession by mutableStateOf(true)
        private set
    private var job: Job? = null
    var busy by mutableStateOf(false)
        private set
    var error by mutableStateOf("")
        private set
    var pairing by mutableStateOf("")
        private set
    var picking by mutableStateOf<List<Profile>>(emptyList())
        private set
    var home by mutableStateOf<Browser?>(null)
        private set
    var restoreFailed by mutableStateOf(false)
        private set
    var server by mutableStateOf("")
        private set
    private var proof: Api? = null

    init { restore() }

    private fun runTask(action: suspend () -> Unit) {
        job?.cancel()
        error = ""
        busy = true
        job = viewModelScope.launch {
            try { action() }
            catch (e: CancellationException) { throw e }
            catch (e: Exception) { error = e.explain() }
            finally {
                if (isActive) { busy = false; pairing = "" }
            }
        }
    }
    fun cancelPair() {
        job?.cancel()
        busy = false
        pairing = ""
    }

    fun restore() = runTask {
        checkingSession = true
        restoreFailed = false
        try {
            val a = withContext(Dispatchers.IO) { vault.read() } ?: return@runTask
            server = a.base
            val u = Api(a.base, vault.device, a).me()
            if (u.id != a.user.id) throw Problem("Please sign in again.", 401)
            enter(Account(a.base, a.token, u), checkProfiles = askProfile, restored = true)
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            if (e is Problem && e.status == 401) withContext(Dispatchers.IO) { vault.save(null) }
            else restoreFailed = true
            throw e
        } finally { checkingSession = false }
    }
    private fun anon(host: String): Api {
        server = address(host, BuildConfig.DEBUG)
        return Api(server, vault.device)
    }
    fun login(host: String, name: String, password: String) = runTask {
        if (name.isBlank()) throw Problem("Enter your username, alias or UUID.")
        val a = anon(host).login(name, password)
        enter(a, checkProfiles = askProfile)
    }
    fun pair(host: String) = runTask {
        val api = anon(host)
        val challenge = api.beginPair()
        pairing = challenge.getString("Code")
        val secret = challenge.getString("Secret")
        repeat(90) {
            delay(2500)
            val a = api.poll(secret)
            if (a != null) { enter(a, checkProfiles = askProfile); return@runTask }
        }
        throw Problem("The code expired. Request another code.")
    }

    private suspend fun enter(a: Account, checkProfiles: Boolean, restored: Boolean = false) {
        val api = Api(a.base, vault.device, a)
        val choices = if (checkProfiles) api.profiles() else emptyList()
        val needsPicker = choices.size > 1 ||
            (choices.size == 1 && (choices.first().id != a.user.id || restored && choices.first().needs.isNotEmpty()))
        if (!restored) withContext(Dispatchers.IO) { vault.save(a) }
        proof = api
        if (needsPicker) {
            picking = choices
            return
        }
        picking = emptyList()
        home?.close()
        home = Browser(api, preferences)
    }
    fun choose(user: Profile, secret: String) = runTask {
        val current = requireNotNull(proof)
        if (current.account?.user?.id == user.id && user.needs.isEmpty()) {
            if (home != null) { picking=emptyList(); return@runTask }
            enter(requireNotNull(current.account), false)
        } else enter(current.select(user.id, secret), false)
    }
    fun profiles() = runTask {
        val available = requireNotNull(proof).profiles()
        if (available.isEmpty()) throw Problem("This server has no other profiles.")
        picking = available
    }
    fun cancelProfiles() {
        if (busy) return
        if (home != null) { picking=emptyList(); error="" }
        else logout()
    }
    fun logout() {
        val previous = proof
        proof = null
        home?.close()
        home = null
        picking = emptyList()
        restoreFailed = false
        checkingSession = false
        runTask {
            withContext(NonCancellable + Dispatchers.IO) { vault.save(null) }
            if (previous != null) viewModelScope.launch { runCatching { previous.logout() } }
        }
    }
    override fun onCleared() { home?.close() }
}
