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
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject

/** The renderer can replace or forget a credential, never read it back.
 * Only Movie release dates and IMDb-to-movie lookups can leave the device. */
class MovieDates(context: Context) {
    private val vault = context.getSharedPreferences("movie-dates", Context.MODE_PRIVATE)
    private val workers = Executors.newFixedThreadPool(2)
    private val http = OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
        .retryOnConnectionFailure(false).callTimeout(8, TimeUnit.SECONDS).build()
    private val alias = "performance.tmdb.v1"
    @Volatile private var retryAfter = 0L

    @Synchronized private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(alias, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance("AES", "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }

    private fun save(value: String) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val bytes = cipher.iv + cipher.doFinal(value.toByteArray())
        check(vault.edit().putString("credential", Base64.encodeToString(bytes, Base64.NO_WRAP)).commit())
    }

    private fun read(): String? {
        val data = vault.getString("credential", null) ?: return null
        val bytes = Base64.decode(data, Base64.NO_WRAP)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, 12))
        return String(cipher.doFinal(bytes, 12, bytes.size - 12), Charsets.UTF_8)
    }

    private class Failure(val status: Int) : Exception()

    private fun get(path: String, credential: String): JSONObject {
        if (System.currentTimeMillis() < retryAfter) throw Failure(429)
        val auth = credential.matches(Regex("[0-9a-fA-F]{32}"))
        val suffix = if (auth) (if ('?' in path) "&" else "?") + "api_key=$credential" else ""
        val request = Request.Builder().url("https://api.themoviedb.org/3/$path$suffix")
        if (!auth) request.header("Authorization", "Bearer $credential")
        http.newCall(request.build()).execute().use { response ->
            if (response.code == 429) retryAfter = System.currentTimeMillis() +
                (response.header("Retry-After")?.toLongOrNull() ?: 60).coerceIn(5, 3600) * 1000
            if (!response.isSuccessful) throw Failure(response.code)
            return JSONObject(response.body.string())
        }
    }

    private fun dates(id: String, credential: String): JsonArray {
        require(id.matches(Regex("(tt)?[0-9]{1,12}")))
        val movie = if (id.startsWith("tt")) {
            val matches = get("find/$id?external_source=imdb_id", credential).getJSONArray("movie_results")
            if (matches.length() != 1) throw Failure(404)
            matches.getJSONObject(0).getLong("id").toString()
        } else id
        val countries = get("movie/$movie/release_dates", credential).getJSONArray("results")
        return buildJsonArray {
            for (i in 0 until countries.length()) {
                val country = countries.getJSONObject(i)
                val region = country.getString("iso_3166_1")
                val dates = country.getJSONArray("release_dates")
                for (j in 0 until dates.length()) {
                    val entry = dates.getJSONObject(j)
                    val kind = entry.optInt("type")
                    if (kind in 2..6) add(JsonPrimitive("$region:$kind:" + entry.optString("release_date").take(10)))
                }
            }
        }
    }

    fun handle(message: JsonObject, reply: (JsonObject) -> Unit) {
        workers.execute {
            val response = buildJsonObject {
                put("type", "movie-dates-result")
                put("request", message["request"]?.jsonPrimitive?.contentOrNull.orEmpty())
                try {
                    when (message["action"]?.jsonPrimitive?.content) {
                        "save" -> {
                            val value = message.getValue("credential").jsonPrimitive.content.trim()
                            if (!value.matches(Regex("[a-fA-F0-9]{32}|[A-Za-z0-9_.-]{60,2048}"))) throw Failure(401)
                            get("authentication", value)
                            save(value)
                        }
                        "clear" -> check(vault.edit().clear().commit())
                        "status" -> Unit
                        "lookup" -> put("dates", dates(message.getValue("id").jsonPrimitive.content, read() ?: throw Failure(401)))
                        else -> throw Failure(400)
                    }
                    put("status", 200)
                } catch (error: Exception) {
                    // Network exceptions can contain a request URL. Never forward or log them.
                    put("status", (error as? Failure)?.status ?: 0)
                }
                put("configured", vault.contains("credential"))
            }
            reply(response)
        }
    }

    fun close() {
        http.dispatcher.cancelAll()
        workers.shutdownNow()
    }
}
