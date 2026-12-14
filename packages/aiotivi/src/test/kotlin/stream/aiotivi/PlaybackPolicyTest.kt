package stream.aiotivi

import org.junit.Assert.*
import org.junit.Test

class PlaybackPolicyTest {
    @Test fun bufferTargetsAdaptToRamAndKeepStartupBelowMinimum() {
        for (mode in listOf("Fast start","Balanced","Stable")) {
            val low=vodBufferPlan(4096,true,mode)
            val normal=vodBufferPlan(3500,false,mode)
            val high=vodBufferPlan(8192,false,mode)
            assertTrue(low.bytes < normal.bytes)
            assertTrue(normal.bytes < high.bytes)
            for (plan in listOf(low,normal,high)) {
                assertTrue(plan.startupMs <= plan.minimumMs)
                assertTrue(plan.rebufferMs <= plan.minimumMs)
                assertTrue(plan.minimumMs <= plan.maximumMs)
            }
        }
    }
    @Test fun seekingClampsToDuration() {
        assertEquals(0L,seekPosition(2000,100000,-10000))
        assertEquals(100000L,seekPosition(98000,100000,10000))
        assertEquals(30000L,seekPosition(20000,100000,10000))
        assertEquals(20000L,seekPosition(20000,0,10000))
    }
    @Test fun versionRankingPrefersReleaseAndExcludesUnplayableEntries() {
        val prior=Version("old","Old","",listOf("1080p"),false,release="Group",service="Provider")
        val other=Version("a","Other","",listOf("720p"),false)
        val same=Version("b","Same","",listOf("1080p"),false,release="Group")
        val invalid=same.copy(id="bad",unsupported=true)
        val notice=same.copy(id="notice",notice=true)
        assertEquals(listOf("b","a"),rankedVersions(listOf(other,invalid,same,notice,same),prior).map { it.id })
    }
}
