package app.tiviate.core.m3u

import okio.Buffer
import org.junit.Assert.*
import org.junit.Test

class M3uPlaybackTest {
    @Test fun directXtreamAndM3uLinksUseTheSameSafeParser() {
        val direct = "https://tv.invalid/live/user/pass/123.ts"
        assertEquals(direct, M3uPlayback.parse(direct).url)
        val link = M3uPlayback.parse("$direct?ts={lutc}&sig=%7Blutc%7D&b=\${now}&c=\${now}&d={other}|!User-Agent=TV", 42)
        assertEquals("$direct?ts=42&sig=%7Blutc%7D&b=42&c=42&d={other}", link.url)
        assertEquals("TV", link.userAgent("default"))
        for (suffix in listOf("=bad", "!=bad", "a/b=c", "prose", "x y=z")) {
            val raw = "$direct|$suffix"
            assertEquals(raw, M3uPlayback.parse(raw).url)
        }
    }

    @Test fun cachedLinksKeepSignaturesAndMoveOptionsToHeaders() {
        val raw = "https://tv.invalid/live/a.ts?sig=a%2Bb+c&v=1"
        val entry = M3uPlayback.parse("$raw|User-Agent=Test%20Player+TV&!Referer=https%3A%2F%2Ftv.invalid%2F&Origin=https%3A%2F%2Ftv.invalid")
        assertEquals(raw, entry.url)
        assertEquals("Test Player+TV", entry.userAgent("default"))
        assertEquals(mapOf("Referer" to "https://tv.invalid/", "Origin" to "https://tv.invalid"), entry.headers(mapOf("Referer" to "old")))
    }

    @Test fun noArbitraryHeadersOrLineBreaks() {
        val entry = M3uPlayback.parse("https://tv.invalid/live|Host=foo&Connection=close&User-Agent=bad%0Aheader&Referer=%0Dtest")
        assertTrue(entry.options.isEmpty())
        assertEquals("fallback", entry.userAgent("fallback"))
    }

    @Test fun playbackExpandsOnlyLiveTimePlaceholders() {
        val raw = "https://tv.invalid/live?ts={lutc}&a=\${now}&b=\${timestamp}&d={utc}"
        assertEquals("https://tv.invalid/live?ts=789&a=789&b=789&d={utc}", M3uPlayback.parse(raw, 789).url)
    }

    @Test fun noEditsToPlainUrlsAndLocalFiles() {
        for (raw in listOf("https://tv.invalid/a?t=a|b", "file:///abc|x=y", "stalker://1/live?cmd=x", "https://tv.invalid/123")) {
            assertEquals(raw, M3uPlayback.parse(raw).url)
        }
    }

    @Test fun vlcAndKodiOptionsBeforeOrAfterEntryNeverLeak() {
        val items = mutableListOf<M3uEntry>()
        M3uParser.parse(Buffer().writeUtf8("""
            #EXTM3U
            #EXTVLCOPT--http-user-agent=First
            #EXTINF:-1,First
            #KODIPROP:inputstream.adaptive.common_headers=Referer=https%3A%2F%2Ftv.invalid%2F
            https://tv.invalid/one
            #EXTINF:-1,Second
            https://tv.invalid/two
        """.trimIndent()), onEntry = items::add)
        assertEquals(listOf("First", null), items.map { it.userAgent })
        assertEquals(listOf("https://tv.invalid/", null), items.map { it.referrer })
    }

    @Test fun dataOverridesMisleadingFileNamesAndContentTypes() {
        val ts = ByteArray(384).apply { this[0] = 0x47; this[188] = 0x47 }
        assertEquals(LivePayload.TS, LivePayload.detect(ts, "application/x-mpegurl"))
        assertEquals(LivePayload.HLS, LivePayload.detect("\uFEFF  #EXTM3U\n".toByteArray(), "video/mp2t"))
        assertEquals(LivePayload.DASH, LivePayload.detect("<?xml version='1.0'?><MPD>".toByteArray(), null))
        assertEquals(LivePayload.HTML, LivePayload.detect("<!DOCTYPE html>".toByteArray(), "application/octet-stream"))
    }

    @Test fun extensionlessContentTypesAndShortBuffers() {
        assertEquals(LivePayload.HLS, LivePayload.detect(byteArrayOf(), "application/vnd.apple.mpegurl; charset=UTF-8"))
        assertEquals(LivePayload.UNKNOWN, LivePayload.detect(byteArrayOf(0x47), "application/octet-stream"))
    }
}
