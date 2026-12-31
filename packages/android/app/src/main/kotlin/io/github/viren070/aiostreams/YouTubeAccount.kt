package io.github.viren070.aiostreams

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlinx.serialization.json.*
import okhttp3.FormBody
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject

/** The refresh token stays in this installation, under the active server/profile pair. */
class YouTubeAccount(context: Context, private val send: (JsonObject) -> Unit) {
    private val prefs = context.getSharedPreferences("youtube-accounts", Context.MODE_PRIVATE)
    private val worker = Executors.newSingleThreadExecutor()
    private val http = OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
        .callTimeout(15, TimeUnit.SECONDS).build()
    private val key: SecretKey by lazy {
        val alias = "performance-youtube-account"
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        store.getKey(alias, null) as? SecretKey ?: KeyGenerator.getInstance("AES", "AndroidKeyStore").run {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
            generateKey()
        }
    }

    private fun seal(value: String): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key)
        return Base64.encodeToString(cipher.iv + cipher.doFinal(value.toByteArray()), Base64.NO_WRAP)
    }

    private fun open(value: String): String {
        val bytes = Base64.decode(value, Base64.NO_WRAP)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, bytes.copyOfRange(0, 12)))
        return String(cipher.doFinal(bytes.copyOfRange(12, bytes.size)), Charsets.UTF_8)
    }

    private fun post(path: String, vararg fields: Pair<String, String>): JSONObject {
        val form = FormBody.Builder().apply { fields.forEach { (k, v) -> add(k, v) } }.build()
        val request = Request.Builder().url("https://oauth2.googleapis.com/" + path).post(form).build()
        return http.newCall(request).execute().use { JSONObject(it.body.string().ifBlank { "{}" }) }
    }

    private val pending = mutableMapOf<String, String>()

    fun handle(message: JsonObject) {
        val scope = message["scope"]?.jsonPrimitive?.contentOrNull ?: return
        val request = message["request"]?.jsonPrimitive?.contentOrNull ?: return
        worker.execute {
            val answer = runCatching {
                require(BuildConfig.YOUTUBE_CLIENT_ID.isNotEmpty() && scope.length in 1..4096)
                val client = "client_id" to BuildConfig.YOUTUBE_CLIENT_ID
                val secret = "client_secret" to BuildConfig.YOUTUBE_CLIENT_SECRET
                when (message["op"]?.jsonPrimitive?.contentOrNull) {
                    "begin" -> {
                        pending.remove(scope)
                        val code = post("device/code", client, "scope" to "https://www.googleapis.com/auth/youtube.readonly")
                        val result = buildJsonObject {
                            put("code", code.getString("user_code"))
                            put("address", code.getString("verification_url"))
                            put("interval", code.optInt("interval", 5))
                            put("expires", code.getInt("expires_in"))
                        }
                        pending[scope] = code.getString("device_code")
                        result
                    }
                    "cancel" -> { pending.remove(scope); buildJsonObject {} }
                    "forget" -> {
                        pending.remove(scope)
                        val old = prefs.getString(scope, null)
                        check(prefs.edit().remove(scope).commit())
                        if (old != null) runCatching { post("revoke", "token" to open(old)) }
                        buildJsonObject {}
                    }
                    "poll", "access" -> {
                        val poll = message["op"]?.jsonPrimitive?.content == "poll"
                        val prior = prefs.getString(scope, null)
                        val token = if (poll) {
                            val device = pending[scope] ?: error("No pending login")
                            post("token", client, secret, "device_code" to device, "grant_type" to "urn:ietf:params:oauth:grant-type:device_code")
                        } else if (prior != null) post("token", client, secret, "refresh_token" to open(prior), "grant_type" to "refresh_token")
                        else JSONObject().put("error", "signed_out")
                        if (token.has("error")) {
                            val error = token.getString("error")
                            if (!poll && error == "invalid_grant") prefs.edit().remove(scope).commit()
                            buildJsonObject { put("status", error) }
                        } else {
                            val access = token.getString("access_token")
                            if (poll || token.has("refresh_token")) check(prefs.edit().putString(scope, seal(token.getString("refresh_token"))).commit())
                            if (poll) pending.remove(scope)
                            buildJsonObject { put("token", access) }
                        }
                    }
                    else -> error("Unknown action")
                }
            }.getOrElse { buildJsonObject { put("status", "failed") } }
            send(buildJsonObject {
                put("type", "youtube-account-result")
                put("request", request)
                for ((name, value) in answer) put(name, value)
            })
        }
    }

    fun release() { http.dispatcher.cancelAll(); worker.shutdownNow() }
}
