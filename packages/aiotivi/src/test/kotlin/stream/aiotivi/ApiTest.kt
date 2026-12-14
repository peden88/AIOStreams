package stream.aiotivi

import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class ApiTest {
    private val auth = """{"AccessToken":"sample","User":{"Name":"User","Id":"user1"}}"""
    private fun runApi(block: suspend MockWebServer.(Api) -> Unit) = runBlocking {
        MockWebServer().use { server ->
            val base = server.url("/jellyfin").toString()
            server.block(Api(base, "test", Account(base, "sample", Profile("user1", "User"))))
        }
    }
    @Test fun addressRules() {
        assertEquals("https://media.test/jellyfin", address("media.test"))
        assertEquals("https://media.test/jellyfin/u/alias", address("https://media.test/jellyfin/u/alias/web/"))
        assertEquals("https://media.test/jellyfin", address("https://media.test/web"))
        for (bad in listOf("http://media.test", "https://me:pw@media.test", "https://media.test/?token=secret"))
            assertThrows(Problem::class.java) { address(bad) }
    }
    @Test fun loginAndSwitch() = runApi { api ->
        enqueue(MockResponse().setBody(auth))
        val anonymous = Api(api.base, "test")
        assertEquals("user1", anonymous.login("Alias", "a/b").user.id)
        val login = takeRequest()
        assertEquals("/jellyfin/Users/AuthenticateByName", login.path)
        assertFalse(login.getHeader("Authorization")!!.contains("Token="))
        assertEquals("a/b", JSONObject(login.body.readUtf8()).getString("Pw"))
        enqueue(MockResponse().setBody("""[{"user":{"Name":"User","Id":"user1"},"needs":"password-pin"}]"""))
        assertEquals("password-pin", api.profiles().single().needs)
        assertTrue(takeRequest().getHeader("Authorization")!!.contains("Token=\"sample\""))
        enqueue(MockResponse().setBody(auth))
        api.select("user1", "a/3333")
        val req = takeRequest()
        assertEquals("/jellyfin/AIOStreams/Token", req.path)
        assertEquals("a/3333", JSONObject(req.body.readUtf8()).getString("Pw"))
    }
    @Test fun quickConnectWaitsForApproval() = runApi { api ->
        enqueue(MockResponse().setBody("""{"Authenticated":false}"""))
        assertNull(api.poll("a&b"))
        assertEquals("a&b", takeRequest().requestUrl!!.queryParameter("secret"))
        enqueue(MockResponse().setBody("""{"Authenticated":true}"""))
        enqueue(MockResponse().setBody(auth))
        assertEquals("user1", api.poll("s")!!.user.id)
        takeRequest()
        assertEquals("/jellyfin/Users/AuthenticateWithQuickConnect", takeRequest().path)
    }
    @Test fun partialPagesAndSeriesArt() = runApi { api ->
        enqueue(MockResponse().setBody("""{"Items":[{"Id":"lib","Name":"TV","CollectionType":"tvshows"},{"Id":"l","CollectionType":"livetv"}]}"""))
        val shelf = api.libraries().single()
        assertEquals("Series", shelf.types)
        takeRequest()
        val item = """{"Id":"ep","Type":"Episode","Name":"Pilot","SeriesName":"Show","SeriesId":"tv","SeriesPrimaryImageTag":"a&b","SeasonId":"s","UserData":{"PlayedPercentage":230}}"""
        enqueue(MockResponse().setBody("""{"TotalRecordCount":40,"Items":[$item,$item]}"""))
        val batch = api.shelf(shelf)
        val card = batch.cards.single()
        assertEquals(2, batch.next)
        assertEquals("tv", card.titleId)
        assertTrue(card.poster!!.contains("/Items/tv/Images/Primary?tag=a%26b"))
        assertEquals(1f, card.progress)
        assertNull(mergePage(batch.cards, batch).next)
        assertEquals("user1", takeRequest().requestUrl!!.queryParameter("userId"))
    }
    @Test fun authErrorsStayPrivate() = runApi { api ->
        enqueue(MockResponse().setResponseCode(401).setBody("PRIVATE"))
        try { api.me(); fail() } catch (e: Problem) {
            assertEquals(401, e.status)
            assertFalse(e.hint.contains("PRIVATE"))
        }
    }
    @Test fun metadataDoesNotLoadStreams() = runApi { api ->
        enqueue(MockResponse().setBody("""{"Items":[{"Id":"film","Name":"Film","Type":"Movie"}]}"""))
        assertEquals("Film", api.detail("film")!!.name)
        val url = takeRequest().requestUrl!!
        assertEquals("/jellyfin/Items", url.encodedPath)
        assertEquals("film", url.queryParameter("Ids"))
        assertEquals(1, requestCount)
    }

    @Test fun viewingRowsKeepOneEpisodePerSeriesInServerOrder() = runApi { api ->
        val first = """{"Id":"e2","Type":"Episode","Name":"Second","SeriesName":"Series","SeriesId":"s","UserData":{"PlayedPercentage":45}}"""
        val duplicate = """{"Id":"e1","Type":"Episode","Name":"First","SeriesName":"Series","SeriesId":"s"}"""
        val other = """{"Id":"m","Type":"Movie","Name":"Movie"}"""
        enqueue(MockResponse().setBody("""{"Items":[$first,$duplicate,$other]}"""))
        val cards = api.shelf(RESUME).cards
        assertEquals(listOf("e2", "m"), cards.map { it.id })
        assertEquals(.45f, cards.first().progress, .001f)
    }

    @Test fun detailsRetainLogoGenresAndCast() = runApi { api ->
        enqueue(MockResponse().setBody("""{"Items":[{"Id":"s","Name":"Series","Type":"Series","ImageTags":{"Logo":"logo","Primary":"poster"},"Genres":["Drama","Fantasy"],"Status":"Ended","People":[{"Id":"p","Name":"Actor","Role":"Character","PrimaryImageTag":"face"}]}]}"""))
        val item = api.detail("s")!!
        assertTrue(item.logo!!.contains("/Items/s/Images/Logo"))
        assertEquals(listOf("Drama","Fantasy"), item.genres)
        assertEquals("Ended", item.status)
        assertEquals("Character", item.people.single().role)
        assertTrue(item.people.single().image!!.contains("/Items/p/Images/Primary"))
    }

    @Test fun episodePagesRetainOwnArtworkAndWatchedState() = runApi { api ->
        enqueue(MockResponse().setBody("""{"Items":[{"Id":"e","Type":"Episode","Name":"Pilot","SeriesName":"Series","SeriesId":"s","SeriesPrimaryImageTag":"poster","ImageTags":{"Primary":"still"},"PremiereDate":"2026-01-01T00:00:00Z","RunTimeTicks":14400000000,"UserData":{"Played":true}}],"TotalRecordCount":102}"""))
        val page = api.episodePage("s", "season", 100)
        assertEquals(101, page.next)
        val item = page.cards.single()
        assertTrue(item.poster!!.contains("/Items/s/Images/Primary"))
        assertTrue(item.thumbnail!!.contains("/Items/e/Images/Primary"))
        assertEquals("Pilot", item.episodeName)
        assertEquals("2026-01-01", item.airDate)
        assertEquals(24L, item.minutes)
        assertTrue(item.played)
        assertEquals("100", takeRequest().requestUrl!!.queryParameter("StartIndex"))
    }
    @Test fun favouritesAreProfileScopedAndPaginated() = runApi { api ->
        enqueue(MockResponse().setBody("""{"Items":[{"Id":"film","Name":"Film","Type":"Movie"}],"TotalRecordCount":23}"""))
        val page = api.shelf(FAVOURITES,20)
        assertEquals(21,page.next)
        assertEquals("film",page.cards.single().id)
        val req=takeRequest().requestUrl!!
        assertEquals("user1",req.queryParameter("userId"))
        assertEquals("IsFavorite",req.queryParameter("Filters"))
        assertEquals("20",req.queryParameter("StartIndex"))
    }
    @Test fun versionListingUsesOwnIdsAndKeepsNotices() = runApi { api ->
        enqueue(MockResponse().setBody("""{"PlaySessionId":"session","MediaSources":[{"Id":"item","Name":"fallback","aiostreams":{"id":"version1","name":"Formatted version","description":"Details","resolution":"1080p"}},{"Type":"Placeholder","Name":"Addon message"},{"Id":"torrent","aiostreams":{"torrent":{"hash":"example"}}}]}"""))
        val result=api.versions("item")
        assertEquals("session",result.sessionId)
        assertEquals("version1",result.entries.first().id)
        assertEquals("Formatted version",result.entries.first().name)
        assertEquals(listOf("1080p"),result.entries.first().tags)
        assertTrue(result.entries[1].notice)
        assertTrue(result.entries[2].unsupported)
        val req=takeRequest()
        assertEquals("/jellyfin/Items/item/PlaybackInfo",req.requestUrl!!.encodedPath)
        assertEquals("user1",req.requestUrl!!.queryParameter("userId"))
        val body=JSONObject(req.body.readUtf8())
        assertTrue(body.getBoolean("AllVersions"))
        assertTrue(body.getBoolean("Fresh"))
        assertFalse(body.getBoolean("EnableTranscoding"))
    }
    @Test fun watchStateUsesProfileAndCorrectMethods() = runApi { api ->
        repeat(3) { enqueue(MockResponse().setBody("{}")) }
        api.setWatched("film",true)
        api.setWatched("film",false)
        api.setFavourite("film",true)
        val watched=takeRequest()
        assertEquals("POST",watched.method)
        assertEquals("/jellyfin/UserPlayedItems/film",watched.requestUrl!!.encodedPath)
        assertEquals("user1",watched.requestUrl!!.queryParameter("userId"))
        assertEquals("DELETE",takeRequest().method)
        assertEquals("/jellyfin/UserFavoriteItems/film",takeRequest().requestUrl!!.encodedPath)
    }
    @Test fun playbackProgressUsesTicksAndSourceIdentity() = runApi { api ->
        enqueue(MockResponse().setBody("{}"))
        api.reportPlayback("/Sessions/Playing/Progress","movie",PlayTarget("https://example.test/video","v","session",0L),1234L,true)
        val req=takeRequest()
        val data=JSONObject(req.body.readUtf8())
        assertEquals("/jellyfin/Sessions/Playing/Progress",req.requestUrl!!.encodedPath)
        assertEquals("movie",data.getString("ItemId"))
        assertEquals("v",data.getString("MediaSourceId"))
        assertEquals("session",data.getString("PlaySessionId"))
        assertEquals(12340000L,data.getLong("PositionTicks"))
        assertTrue(data.getBoolean("IsPaused"))
    }
    @Test fun nextEpisodeCrossesSeasonsButStopsAtFutureRelease() = runApi { api ->
        val current=Media("e10","Show","Episode","","",null,null,0f,"s","season1","S1 E10",seasonNumber=1,episodeNumber=10)
        enqueue(MockResponse().setBody("""{"Items":[{"Id":"e10","Name":"Last","Type":"Episode","SeriesId":"s","ParentIndexNumber":1,"IndexNumber":10},{"Id":"e11","Name":"Next","Type":"Episode","SeriesId":"s","ParentIndexNumber":2,"IndexNumber":1,"PremiereDate":"2020-01-01"}]}"""))
        assertEquals("e11",api.nextEpisode(current)?.id)
        assertEquals("/jellyfin/Shows/s/Episodes",takeRequest().requestUrl!!.encodedPath)
        enqueue(MockResponse().setBody("""{"Items":[{"Id":"future","Name":"Next","Type":"Episode","SeriesId":"s","ParentIndexNumber":2,"IndexNumber":1,"PremiereDate":"2099-01-01"}]}"""))
        assertNull(api.nextEpisode(current))
        takeRequest()
        enqueue(MockResponse().setBody("""{"Items":[]}"""))
        assertNull(api.nextEpisode(current))
    }
    @Test fun releaseCountdownUsesServerEpisodeDates() = runApi { api ->
        enqueue(MockResponse().setBody("""{"Items":[{"Id":"later","Type":"Episode","SeriesId":"s","ParentIndexNumber":2,"IndexNumber":3,"PremiereDate":"2099-02-01"},{"Id":"first","Type":"Episode","SeriesId":"s","ParentIndexNumber":2,"IndexNumber":2,"PremiereDate":"2099-01-01"},{"Id":"old","Type":"Episode","SeriesId":"s","ParentIndexNumber":1,"IndexNumber":1,"PremiereDate":"2020-01-01"}]}"""))
        assertEquals("2099-01-01",api.nextReleaseDate("s"))
        val today=java.time.LocalDate.parse("2026-12-14")
        assertEquals("Airs today",releaseLabel("2026-12-14",today))
        assertEquals("Tomorrow",releaseLabel("2026-12-15",today))
        assertEquals("5d",releaseLabel("2026-12-19",today))
        assertNull(releaseLabel("2026-12-13",today))
    }
    @Test fun playbackInfoAcceptsSafeHeadersAndRejectsInvalidHeaders() = runApi { api ->
        enqueue(MockResponse().setBody("""{"MediaSources":[{"Id":"safe","Path":"https://example.test/stream","Container":"m3u8","RequiredHttpHeaders":{"Referer":"https://example.test/"}},{"Id":"bad","Path":"https://example.test/video","RequiredHttpHeaders":{"Host":"other.example"}}]}"""))
        val result=api.versions("movie")
        assertFalse(result.entries.first().unsupported)
        assertEquals("https://example.test/",result.entries.first().headers["Referer"])
        assertEquals("application/x-mpegURL",result.entries.first().mime)
        assertTrue(result.entries[1].unsupported)
        assertTrue(JSONObject(takeRequest().body.readUtf8()).getBoolean("EnableRequiredHttpHeaders"))
    }
}
