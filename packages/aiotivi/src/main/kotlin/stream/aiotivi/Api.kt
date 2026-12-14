package stream.aiotivi

import kotlinx.coroutines.*
import okhttp3.*
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

class Problem(val hint: String, val status: Int = 0) : IOException(hint)
data class Profile(val id: String, val name: String, val needs: String = "", val avatar: String? = null)
class Account(val base: String, val token: String, val user: Profile)
data class Shelf(val id: String, val name: String, val types: String = "", val poster: String? = null)
data class Person(val name: String, val role: String, val image: String?)
data class Media(
    val id: String, val name: String, val type: String, val overview: String,
    val info: String, val poster: String?, val backdrop: String?, val progress: Float,
    val series: String, val season: String, val episodeLabel: String,
    val logo: String? = null, val thumbnail: String? = null, val episodeName: String = "",
    val genres: List<String> = emptyList(), val played: Boolean = false, val airDate: String = "",
    val minutes: Long = 0, val people: List<Person> = emptyList(), val status: String = "",
    val favourite: Boolean = false, val positionMs: Long = 0, val studios: String = "", val countries: String = "",
    val seasonNumber: Int = -1, val episodeNumber: Int = -1, val nextAirDate: String = ""
) {
    val titleId get() = series.ifBlank { id }
}
data class Batch(val cards: List<Media>, val next: Int? = null)
data class Version(val id: String, val name: String, val description: String, val tags: List<String>, val notice: Boolean, val path: String? = null, val unsupported: Boolean = false,
    val headers: Map<String,String> = emptyMap(), val release: String = "", val service: String = "", val mime: String? = null, val subtitles: List<ExternalSubtitle> = emptyList())
data class ExternalSubtitle(val url:String,val mime:String,val language:String,val label:String)
data class Versions(val entries: List<Version>, val sessionId: String = "")
data class PlayTarget(val url: String, val sourceId: String, val sessionId: String, val startMs: Long, val headers: Map<String,String> = emptyMap(), val mime: String? = null, val subtitles: List<ExternalSubtitle> = emptyList())

fun address(input: String, localTest: Boolean = false): String {
    val text = input.trim()
    val url = (if ("://" in text) text else "https://$text").toHttpUrlOrNull()
        ?: throw Problem("Enter your AIOStreams server address.")
    if (!url.isHttps && !(localTest && url.host == "127.0.0.1"))
        throw Problem("Use the HTTPS address of your AIOStreams server.")
    if (url.username.isNotEmpty() || url.password.isNotEmpty() || url.query != null ||
        url.fragment != null || url.encodedPath.contains("/stremio/"))
        throw Problem("Use the server address without sign-in details or a manifest.")
    val path = url.encodedPath.trimEnd('/').removeSuffix("/index.html").removeSuffix("/web")
    return url.newBuilder().encodedPath(path.ifBlank { "/jellyfin" }).build().toString().trimEnd('/')
}

private fun JSONObject.str(k: String) = if (isNull(k)) "" else optString(k)
private fun JSONObject.profile(needs: String = "") =
    Profile(getString("Id"), str("Name").ifBlank { "Viewer" }, needs)
private fun JSONArray.objects() = (0 until length()).mapNotNull { optJSONObject(it) }
private fun JSONObject.items() = getJSONArray("Items").objects()
private fun String.segment() = HttpUrl.Builder().scheme("https").host("local")
    .addPathSegment(this).build().encodedPath.removePrefix("/")

class Api(val base: String, private val deviceId: String, val account: Account? = null) {
    companion object {
        private val network = OkHttpClient.Builder().followRedirects(false)
            .connectTimeout(10, TimeUnit.SECONDS).callTimeout(30, TimeUnit.SECONDS).build()
        private val json = "application/json; charset=utf-8".toMediaType()
    }
    init { require(account == null || base == account.base) }

    private fun url(path: String, args: Map<String,String>): String {
        val b = requireNotNull((base + path).toHttpUrlOrNull()).newBuilder()
        args.forEach { (k, v) -> b.addQueryParameter(k, v) }
        return b.build().toString()
    }

    private suspend fun request(path: String, args: Map<String,String> = emptyMap(), body: JSONObject? = null, delete: Boolean = false): String {
        val auth = """MediaBrowser Client="AIOtivi", Device="Android TV", DeviceId="$deviceId", Version="${BuildConfig.VERSION_NAME}"""" +
            (account?.let { """, Token="${it.token}"""" } ?: "")
        val builder = Request.Builder().url(url(path, args)).header("Authorization", auth)
            .header("X-AIOStreams-Client", "AIOtivi").header("X-AIOStreams-Platform", "android")
        if (delete) builder.delete() else if (body != null) builder.post(body.toString().toRequestBody(json))
        return suspendCancellableCoroutine { cont ->
            val call = network.newCall(builder.build())
            cont.invokeOnCancellation { call.cancel() }
            call.enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) { cont.resumeWithException(e) }
                override fun onResponse(call: Call, response: Response) {
                    try {
                        val result = response.use {
                            if (!it.isSuccessful) throw Problem(when (it.code) {
                                401 -> "Check your sign-in, password or PIN."
                                403 -> "Access denied. Check your profile permissions."
                                404 -> "Check the server address or feature availability."
                                429 -> "Too many attempts. Wait a moment before retrying."
                                else -> "The server returned HTTP ${it.code}."
                            }, it.code)
                            it.body?.string().orEmpty()
                        }
                        cont.resume(result)
                    } catch (e: IOException) { cont.resumeWithException(e) }
                }
            })
        }
    }

    private suspend fun post(path: String, body: JSONObject) = JSONObject(request(path, body = body))
    private fun authenticated(raw: JSONObject) = Account(base, raw.getString("AccessToken"),
        raw.getJSONObject("User").profile()).also {
        if (it.token.isBlank() || it.user.id.isBlank()) throw Problem("Sign-in returned an incomplete session.")
    }
    suspend fun login(name: String, password: String) = authenticated(post("/Users/AuthenticateByName",
        JSONObject().put("Username", name.trim()).put("Pw", password)))
    suspend fun beginPair() = post("/QuickConnect/Initiate", JSONObject())
    suspend fun poll(secret: String): Account? {
        val status = JSONObject(request("/QuickConnect/Connect", mapOf("secret" to secret)))
        if (!status.optBoolean("Authenticated")) return null
        return authenticated(post("/Users/AuthenticateWithQuickConnect", JSONObject().put("Secret", secret)))
    }
    suspend fun me() = JSONObject(request("/Users/Me")).profile()
    suspend fun profiles(): List<Profile> = try {
        JSONArray(request("/AIOStreams/Users")).objects().map {
            it.getJSONObject("user").let { user ->
                user.profile(it.str("needs")).copy(avatar = user.str("PrimaryImageTag").takeIf(String::isNotBlank)?.let { tag ->
                    url("/Users/${user.str("Id").segment()}/Images/Primary", mapOf("tag" to tag, "maxWidth" to "240"))
                })
            }
        }
    } catch (e: Problem) {
        if (e.status != 404) throw e
        emptyList()
    }
    suspend fun select(id: String, password: String): Account {
        val body = JSONObject().put("UserId", id)
        if (password.isNotEmpty()) body.put("Pw", password)
        val selected = authenticated(post("/AIOStreams/Token", body))
        if (selected.user.id != id) throw Problem("Profile changed. Please sign in again.")
        return selected
    }
    suspend fun logout() { request("/Sessions/Logout", body = JSONObject()) }

    private suspend fun get(path: String, vararg params: Pair<String,String>) =
        JSONObject(request(path, mapOf("userId" to requireNotNull(account).user.id, *params)))
    suspend fun libraries() = get("/UserViews").items().mapNotNull {
        val types = when (it.str("CollectionType")) {
            "movies" -> "Movie"
            "tvshows" -> "Series"
            "boxsets" -> "BoxSet"
            "mixed", "" -> "Movie,Series"
            else -> return@mapNotNull null
        }
        Shelf(it.getString("Id"), it.getString("Name"), types)
    }.distinctBy { it.id }

    private fun image(id: String, kind: String, tag: String, width: Int): String? {
        if (id.isEmpty() || tag.isEmpty()) return null
        return url("/Items/${id.segment()}/Images/$kind",
            mapOf("tag" to tag, "maxWidth" to width.toString(), "quality" to "88"))
    }
    private fun media(o: JSONObject): Media? {
        val id = o.str("Id").ifEmpty { return null }
        val type = o.str("Type")
        if (type == "TvChannel" || type == "LiveTvProgram") return null
        val series = if (type == "Episode") o.str("SeriesId") else ""
        val tags = o.optJSONObject("ImageTags")
        val poster = image(series, "Primary", o.str("SeriesPrimaryImageTag"), 320)
            ?: image(id, "Primary", tags?.str("Primary").orEmpty(), 320)
        val backdrop = image(id, "Backdrop/0", o.optJSONArray("BackdropImageTags")?.optString(0).orEmpty(), 1280)
            ?: image(o.str("ParentBackdropItemId"), "Backdrop/0",
                o.optJSONArray("ParentBackdropImageTags")?.optString(0).orEmpty(), 1280)
            ?: image(id, "Thumb", tags?.str("Thumb").orEmpty(), 960)
        val name = o.str("Name")
        val ep = if (type == "Episode") listOf(o.str("ParentIndexNumber").let { if (it.isEmpty()) "" else "S$it" },
            o.str("IndexNumber").let { if (it.isEmpty()) "" else "E$it" }, name).filter(String::isNotBlank).joinToString(" ") else ""
        val info = listOf(o.str("ProductionYear"), o.str("OfficialRating"),
            o.optJSONArray("Genres")?.optString(0).orEmpty(), o.str("CommunityRating").take(4).let {
                if (it.isEmpty()) "" else "★ $it"
            }).filter(String::isNotBlank).joinToString("   ·   ")
        val user = o.optJSONObject("UserData")
        val pct = user?.optDouble("PlayedPercentage", 0.0) ?: 0.0
        val logo = image(id, "Logo", tags?.str("Logo").orEmpty(), 640)
            ?: image(o.str("ParentLogoItemId"), "Logo", o.str("ParentLogoImageTag"), 640)
        val thumbnail = image(id, "Primary", tags?.str("Primary").orEmpty(), 640)
            ?: image(id, "Thumb", tags?.str("Thumb").orEmpty(), 640)
        val genres = o.optJSONArray("Genres")?.let { a -> (0 until a.length()).map { a.optString(it) }.filter(String::isNotBlank) }.orEmpty()
        val people = o.optJSONArray("People")?.objects()?.take(24)?.mapNotNull { p ->
            val personName = p.str("Name").ifBlank { return@mapNotNull null }
            Person(personName, p.str("Role").ifBlank { p.str("Type") },
                image(p.str("Id"), "Primary", p.str("PrimaryImageTag"), 160))
        }.orEmpty()
        return Media(id, o.str("SeriesName").ifEmpty { name }.ifEmpty { "Untitled" }, type, o.str("Overview"),
            info, poster, backdrop, if (pct.isFinite()) (pct / 100).toFloat().coerceIn(0f, 1f) else 0f,
            series, o.str("SeasonId"), ep, logo, thumbnail, name, genres,
            user?.optBoolean("Played") == true, o.str("PremiereDate").take(10),
            (o.optLong("RunTimeTicks") / 600_000_000L).coerceAtLeast(0), people, o.str("Status"),
            user?.optBoolean("IsFavorite") == true, (user?.optLong("PlaybackPositionTicks") ?: 0L).coerceAtLeast(0) / 10_000L,
            o.optJSONArray("Studios")?.objects()?.map { it.str("Name") }?.filter(String::isNotBlank)?.joinToString(", ").orEmpty(),
            o.optJSONArray("ProductionLocations")?.let { a -> (0 until a.length()).map { a.optString(it) }.filter(String::isNotBlank).joinToString(", ") }.orEmpty(),
            o.optInt("ParentIndexNumber", -1), o.optInt("IndexNumber", -1), o.str("NextAiringDate").take(10))
    }
    private fun batch(obj: JSONObject, offset: Int = 0, pageable: Boolean = false): Batch {
        val rows = obj.items()
        val end = offset + rows.size
        val more = pageable && rows.isNotEmpty() && end < obj.optInt("TotalRecordCount", end)
        return Batch(rows.mapNotNull(::media).distinctBy { it.id }, if (more) end else null)
    }
    suspend fun shelf(row: Shelf, offset: Int = 0): Batch = when (row) {
        RESUME -> batch(get("/UserItems/Resume", "Limit" to "24", "MediaTypes" to "Video", "Fields" to "Overview,Genres,ProviderIds")).let { it.copy(cards = it.cards.distinctBy(Media::titleId)) }
        FAVOURITES -> batch(get("/Items", "Filters" to "IsFavorite", "IncludeItemTypes" to "Movie,Series,BoxSet",
            "Recursive" to "true", "StartIndex" to offset.toString(), "Limit" to "20",
            "EnableTotalRecordCount" to "true", "Fields" to "Overview,Genres,ProviderIds"), offset, true)
        NEXT -> batch(get("/Shows/NextUp", "Limit" to "24", "EnableResumable" to "false", "Fields" to "Overview,Genres,ProviderIds")).let { it.copy(cards = it.cards.distinctBy(Media::titleId)) }
        else -> batch(get("/Items", "ParentId" to row.id, "IncludeItemTypes" to row.types,
            "StartIndex" to offset.toString(), "Limit" to "20", "Recursive" to "true",
            "EnableTotalRecordCount" to "true"), offset, true)
    }
    suspend fun detail(id: String) = get("/Items", "Ids" to id,
        "Fields" to "Overview,Genres,ProviderIds,Studios,Taglines,People,ProductionLocations").items()
        .firstOrNull { it.str("Id") == id }?.let(::media)
    suspend fun similar(id: String) = batch(get("/Items/${id.segment()}/Similar", "Limit" to "20", "Fields" to "Overview,Genres,ProviderIds")).cards
    suspend fun collection(id: String, offset: Int = 0) = batch(get("/Items", "ParentId" to id,
        "StartIndex" to offset.toString(), "Limit" to "40", "EnableTotalRecordCount" to "true",
        "IncludeItemTypes" to "Movie,Series,BoxSet", "Fields" to "Overview,Genres"), offset, true)
    suspend fun setWatched(id: String, watched: Boolean) {
        val args = mapOf("userId" to requireNotNull(account).user.id)
        request("/UserPlayedItems/${id.segment()}", args, if (watched) JSONObject() else null, delete = !watched)
    }
    suspend fun setFavourite(id: String, favourite: Boolean) {
        val args = mapOf("userId" to requireNotNull(account).user.id)
        request("/UserFavoriteItems/${id.segment()}", args, if (favourite) JSONObject() else null, delete = !favourite)
    }
    private fun externalSubtitles(entry:JSONObject):List<ExternalSubtitle> {
        val origin=base.toHttpUrlOrNull() ?: return emptyList()
        return entry.optJSONArray("MediaStreams")?.objects()?.mapNotNull { track ->
            if(track.str("Type")!="Subtitle" || track.str("DeliveryMethod")!="External") return@mapNotNull null
            val mime=when(track.str("Codec").lowercase()) {
                "srt","subrip" -> "application/x-subrip"
                "vtt","webvtt" -> "text/vtt"
                "ass","ssa" -> "text/x-ssa"
                "ttml" -> "application/ttml+xml"
                else -> return@mapNotNull null
            }
            val raw=track.str("DeliveryUrl")
            val address=(if(raw.startsWith("/") && !raw.startsWith("//")) base+raw else raw).toHttpUrlOrNull() ?: return@mapNotNull null
            if(!address.isHttps || address.host!=origin.host || address.port!=origin.port ||
                address.username.isNotEmpty() || address.password.isNotEmpty() ||
                !address.encodedPath.startsWith(origin.encodedPath.trimEnd('/')+"/")) return@mapNotNull null
            val url=address.newBuilder().apply {
                if(address.queryParameter("api_key")==null && address.queryParameter("ApiKey")==null)
                    addQueryParameter("ApiKey",requireNotNull(account).token)
            }.build().toString()
            ExternalSubtitle(url,mime,track.str("Language"),track.str("DisplayTitle").ifBlank { track.str("Title") })
        }?.take(20).orEmpty()
    }
    suspend fun versions(id: String, source: String? = null, refresh: Boolean = false): Versions {
        val user = requireNotNull(account).user.id
        val body = JSONObject().put("UserId", user).put("AllVersions", true)
            .put("SkipSubtitles", source == null).put("EnableRequiredHttpHeaders", true)
            .put("EnableDirectPlay", true).put("EnableDirectStream", true)
            .put("EnableTranscoding", false)
        if (source == null) body.put("Fresh", true) else body.put("MediaSourceId", source)
        if (refresh) body.put("Refresh", true)
        val args = mutableMapOf("userId" to user)
        if (source == null) args["MediaSourceFields"] = "Id,Type,Name,Path,RunTimeTicks,aiostreams"
        val raw = JSONObject(request("/Items/${id.segment()}/PlaybackInfo", args, body))
        val list = raw.optJSONArray("MediaSources")?.objects()?.mapNotNull { entry ->
            val a = entry.optJSONObject("aiostreams")
            val notice = entry.str("Type") == "Placeholder"
            val key = a?.str("id").orEmpty().ifBlank { entry.str("Id") }
            if (key.isBlank() && !notice) return@mapNotNull null
            val name = a?.str("name").orEmpty().ifBlank { entry.str("Name") }.ifBlank { if (notice) "Notice" else "Version" }
            val badges = listOf("resolution","quality","encode","service","addon","indexer").mapNotNull { field ->
                a?.str(field)?.takeIf { it.isNotBlank() }
            }
            val rawHeaders = entry.optJSONObject("RequiredHttpHeaders")
            val headers = rawHeaders?.keys()?.asSequence()?.mapNotNull { k ->
                val v = rawHeaders?.opt(k) as? String ?: return@mapNotNull null
                if (k.matches(Regex("[A-Za-z0-9-]+")) && v.all { it >= ' ' && it <= '~' } &&
                    k.lowercase() !in setOf("host","connection","content-length","transfer-encoding","proxy-authorization")) k to v else null
            }?.toMap().orEmpty()
            val unsupported = a?.str("ytId").orEmpty().isNotBlank() || (a?.opt("torrent")?.let { it != JSONObject.NULL && it != false } == true) ||
                (a?.opt("usenet")?.let { it != JSONObject.NULL && it != false } == true) || headers.size != (rawHeaders?.length() ?: 0)
            val mime = when(entry.str("Container").lowercase()) { "hls", "m3u8" -> "application/x-mpegURL"; "dash", "mpd" -> "application/dash+xml"; else -> null }
            Version(key, name, a?.str("description").orEmpty(), badges, notice,
                entry.str("Path").takeIf(String::isNotBlank), unsupported, headers, a?.str("release").orEmpty(), a?.str("service").orEmpty(), mime, if(source!=null) externalSubtitles(entry) else emptyList())
        }.orEmpty()
        return Versions(list, raw.str("PlaySessionId"))
    }
    suspend fun preparePlay(media: Media, version: Version, restart: Boolean): PlayTarget {
        val full = versions(media.id, version.id)
        val selected = full.entries.firstOrNull { !it.notice && it.id == version.id }
            ?: throw Problem("The selected version is no longer available. Refresh the list.")
        if (selected.unsupported) throw Problem("This version requires a playback engine not yet available in AIOtivi.")
        val direct = selected.path?.toHttpUrlOrNull()
        val address = if (direct != null && direct.isHttps && direct.username.isEmpty() && direct.password.isEmpty())
            direct.toString()
        else url("/Videos/${media.id.segment()}/stream", mapOf("static" to "true", "MediaSourceId" to selected.id,
            "ApiKey" to requireNotNull(account).token))
        if (selected.headers.isNotEmpty() && (direct == null || !direct.isHttps || address != direct.toString()))
            throw Problem("Required stream headers need a direct HTTPS source.")
        return PlayTarget(address, selected.id, full.sessionId, if (restart) 0L else media.positionMs, selected.headers, selected.mime, selected.subtitles)
    }
    suspend fun reportPlayback(path: String, id: String, target: PlayTarget, position: Long, paused: Boolean) {
        require(path in listOf("/Sessions/Playing","/Sessions/Playing/Progress","/Sessions/Playing/Stopped"))
        val body = JSONObject().put("ItemId", id).put("MediaSourceId", target.sourceId)
            .put("PositionTicks", position.coerceIn(0L, Long.MAX_VALUE / 10_000L) * 10_000L)
            .put("IsPaused", paused).put("PlayMethod", "DirectPlay")
        if (target.sessionId.isNotBlank()) body.put("PlaySessionId", target.sessionId)
        request(path, body = body)
    }
    suspend fun nextReleaseDate(id:String):String {
        var offset=0
        var earliest:java.time.LocalDate?=null
        val today=java.time.LocalDate.now()
        repeat(20) {
            val page=batch(get("/Shows/${id.segment()}/Episodes","StartIndex" to offset.toString(),"Limit" to "100",
                "EnableTotalRecordCount" to "true"),offset,true)
            for(ep in page.cards) {
                if(ep.series!=id || ep.played || ep.seasonNumber<=0) continue
                val date=runCatching { java.time.LocalDate.parse(ep.airDate) }.getOrNull() ?: continue
                if(!date.isBefore(today) && (earliest==null || earliest?.let { date.isBefore(it) } == true)) earliest=date
            }
            offset=page.next ?: return earliest?.toString().orEmpty()
        }
        return ""
    }
    suspend fun nextEpisode(media: Media): Media? {
        if (media.series.isBlank() || media.seasonNumber < 0 || media.episodeNumber < 0) return null
        var offset = 0
        repeat(20) {
            val page = batch(get("/Shows/${media.series.segment()}/Episodes", "StartIndex" to offset.toString(),
                "Limit" to "100", "EnableTotalRecordCount" to "true", "Fields" to "Overview,Genres"), offset, true)
            val candidate = page.cards.filter { it.type == "Episode" && it.series == media.series &&
                it.seasonNumber > 0 && it.episodeNumber >= 0 &&
                (it.seasonNumber > media.seasonNumber || it.seasonNumber == media.seasonNumber && it.episodeNumber > media.episodeNumber) }
                .minWithOrNull(compareBy<Media> { it.seasonNumber }.thenBy { it.episodeNumber })
            if (candidate != null) return candidate.takeUnless { it.airDate.isNotBlank() &&
                runCatching { java.time.LocalDate.parse(it.airDate).isAfter(java.time.LocalDate.now()) }.getOrDefault(true) }
            offset = page.next ?: return null
        }
        return null
    }
    suspend fun search(text: String) = batch(get("/Items", "SearchTerm" to text, "Recursive" to "true",
        "IncludeItemTypes" to "Movie,Series", "Limit" to "40", "Fields" to "Overview")).cards
    suspend fun seasons(show: String) = get("/Shows/${show.segment()}/Seasons").items()
        .map { Shelf(it.getString("Id"), it.str("Name").ifBlank { "Season" }, poster =
            image(it.str("Id"), "Primary", it.optJSONObject("ImageTags")?.str("Primary").orEmpty(), 320)) }
    suspend fun episodePage(show: String, season: String, offset: Int = 0) = batch(get("/Shows/${show.segment()}/Episodes",
        "SeasonId" to season, "Fields" to "Overview,Genres", "StartIndex" to offset.toString(),
        "Limit" to "100", "EnableTotalRecordCount" to "true"), offset, true)
    suspend fun episodes(show: String, season: String) = episodePage(show, season).cards
}

val RESUME = Shelf("!resume", "Continue watching")
val NEXT = Shelf("!next", "Up next")
val PINNED = Shelf("!pinned", "Pinned Shows")
val FAVOURITES = Shelf("!favourites", "Favourites")
