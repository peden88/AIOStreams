package stream.aiotivi

import android.view.KeyEvent
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.platform.app.InstrumentationRegistry
import okhttp3.mockwebserver.*
import org.junit.Rule
import org.junit.Test
import java.net.InetAddress

class RemoteTest {
    @get:Rule val ui = createAndroidComposeRule<MainActivity>()

    private fun waitText(value: String) {
        ui.waitUntil(15000) { ui.onAllNodesWithText(value).fetchSemanticsNodes().isNotEmpty() }
    }
    private fun press(code: Int) {
        InstrumentationRegistry.getInstrumentation().sendKeyDownUpSync(code)
        ui.waitForIdle()
    }

    private fun expectFocus(text: String) {
        try {
            ui.waitUntil(5000) { ui.onAllNodes(isFocused() and hasText(text)).fetchSemanticsNodes().isNotEmpty() }
        } catch (error: Throwable) {
            throw AssertionError("Expected focus on $text. Got " + ui.onAllNodes(isFocused()).printToString(), error)
        }
    }

    @Test fun signInBrowseRestoreAndLogout() {
        MockWebServer().use { server ->
            server.dispatcher = object : Dispatcher() {
                override fun dispatch(request: RecordedRequest): MockResponse {
                    val query = request.requestUrl!!
                    val body = when (query.encodedPath.removePrefix("/jellyfin")) {
                        "/Users/AuthenticateByName", "/AIOStreams/Token" ->
                            """{"AccessToken":"fixture","User":{"Name":"Alex","Id":"a"}}"""
                        "/AIOStreams/Users" ->
                            """[{"user":{"Id":"a","Name":"Alex"},"needs":null},{"user":{"Id":"b","Name":"Pat"},"needs":"pin"}]"""
                        "/UserViews" -> """{"Items":[{"Id":"lib","Name":"Movies","CollectionType":"movies"}]}"""
                        "/Items" -> {
                            val ids = query.queryParameter("Ids")?.let { listOf(it) } ?: (1..20).map(Int::toString)
                            val data = ids.joinToString { """{"Name":"Movie $it","Id":"$it","Type":"Movie","Overview":"Synopsis $it"}""" }
                            """{"Items":[$data],"TotalRecordCount":20}"""
                        }
                        else -> """{"Items":[]}"""
                    }
                    return MockResponse().setHeader("Content-Type","application/json").setBody(body)
                }
            }
            server.start(InetAddress.getByName("127.0.0.1"), 0)
            ui.waitUntil(10000) { ui.onAllNodes(hasText("Sign in") and isEnabled()).fetchSemanticsNodes().isNotEmpty() }
            val inputs = ui.onAllNodes(hasSetTextAction())
            inputs[0].performTextReplacement("http://127.0.0.1:${server.port}/jellyfin")
            inputs[1].performTextReplacement("owner")
            inputs[2].performTextReplacement("local")
            ui.onNodeWithText("Sign in").performClick()
            waitText("Alex")
            ui.onNodeWithText("Alex").performClick()
            waitText("Movies")
            waitText("Movie 2")
            ui.onNodeWithText("Search").performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.RequestFocus)
            expectFocus("Search")
            press(KeyEvent.KEYCODE_DPAD_DOWN)
            expectFocus("Movie 1")
            press(KeyEvent.KEYCODE_DPAD_RIGHT)
            expectFocus("Movie 2")
            press(KeyEvent.KEYCODE_DPAD_CENTER)
            waitText("Back")
            waitText("Synopsis 2")
            press(KeyEvent.KEYCODE_BACK)
            waitText("Movies")
            expectFocus("Movie 2")
            ui.onNodeWithText("Sign out").performClick()
            waitText("Sign in")
        }
    }
}
