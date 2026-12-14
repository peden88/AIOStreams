package stream.aiotivi

import android.view.KeyEvent
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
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
        try {
            ui.waitUntil(15000) { ui.onAllNodesWithText(value).fetchSemanticsNodes().isNotEmpty() }
        } catch (error: Throwable) {
            val labels = ui.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsProperties.Text)).fetchSemanticsNodes()
                .flatMap { it.config[SemanticsProperties.Text] }
            throw AssertionError("Waiting for $value, found $labels", error)
        }
    }

    private fun activate(label: String) {
        // Editable settings search also exposes OnClick and matches its entered text.
        // Select a real action, not the text field containing the same label.
        val button = hasText(label) and isEnabled() and hasClickAction() and !hasSetTextAction()
        ui.waitUntil(10000) { ui.onAllNodes(button).fetchSemanticsNodes().isNotEmpty() }
        ui.onNode(button).performSemanticsAction(SemanticsActions.OnClick)
        ui.waitForIdle()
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
                        "/Items/2/PlaybackInfo" -> """{"MediaSources":[{"Id":"fixture-v","Name":"Fixture version","aiostreams":{"name":"Fixture version","resolution":"1080p"}}]}"""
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
            activate("Sign in")
            waitText("Alex")
            activate("Alex")
            waitText("Movies")
            waitText("Movie 2")
            expectFocus("Movie 1")
            press(KeyEvent.KEYCODE_DPAD_LEFT)
            ui.waitUntil(5000) { ui.onAllNodesWithContentDescription("Settings").fetchSemanticsNodes().isNotEmpty() }
            press(KeyEvent.KEYCODE_DPAD_RIGHT)
            expectFocus("Movie 1")
            press(KeyEvent.KEYCODE_DPAD_RIGHT)
            expectFocus("Movie 2")
            press(KeyEvent.KEYCODE_DPAD_CENTER)
            waitText("Back")
            waitText("Synopsis 2")
            activate("▶ Play")
            waitText("Versions")
            waitText("Fixture version")
            press(KeyEvent.KEYCODE_BACK)
            waitText("Synopsis 2")
            press(KeyEvent.KEYCODE_BACK)
            waitText("Movies")
            expectFocus("Movie 2")
            press(KeyEvent.KEYCODE_BACK)
            ui.waitUntil(5000) { ui.onAllNodesWithContentDescription("Settings").fetchSemanticsNodes().isNotEmpty() }
            ui.onNodeWithContentDescription("Settings").performClick()
            waitText("Search settings")
            ui.onNode(hasSetTextAction()).performTextReplacement("Account")
            activate("Account")
            waitText("Switch profile")
            activate("Switch profile")
            waitText("Who’s watching?")
            press(KeyEvent.KEYCODE_BACK)
            waitText("Movies")
            press(KeyEvent.KEYCODE_BACK)
            ui.waitUntil(5000) { ui.onAllNodesWithContentDescription("Settings").fetchSemanticsNodes().isNotEmpty() }
            ui.onNodeWithContentDescription("Settings").performClick()
            waitText("Search settings")
            ui.onNode(hasSetTextAction()).performTextReplacement("Account")
            activate("Account")
            activate("Change server / Sign out")
            ui.waitUntil(10000) { ui.onAllNodes(hasText("Sign in") and isEnabled() and hasClickAction() and !hasSetTextAction()).fetchSemanticsNodes().isNotEmpty() }
        }
    }
}
