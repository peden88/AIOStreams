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
}
