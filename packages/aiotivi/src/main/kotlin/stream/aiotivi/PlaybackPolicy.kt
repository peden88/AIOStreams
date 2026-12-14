package stream.aiotivi

/** Device-aware VOD settings, independent of the UI and server API. */
internal data class VodBufferPlan(val minimumMs:Int,val maximumMs:Int,val startupMs:Int,
    val rebufferMs:Int,val backMs:Int,val bytes:Int)

internal fun vodBufferPlan(memoryMiB:Long, lowRam:Boolean, mode:String):VodBufferPlan {
    val budget=when {
        lowRam || memoryMiB<2048 -> 32
        memoryMiB<4096 -> 64
        else -> 96
    }
    return when(mode) {
        "Fast start" -> VodBufferPlan(12_000,30_000,750,2_000,1_000,budget*1024*1024)
        "Stable" -> VodBufferPlan(30_000,60_000,2_000,5_000,5_000,budget*1024*1024)
        else -> VodBufferPlan(20_000,45_000,1_250,3_000,2_000,budget*1024*1024)
    }
}

internal fun seekPosition(position:Long,duration:Long,delta:Long):Long {
    if(duration<=0) return position.coerceAtLeast(0)
    return (position.coerceIn(0,duration)+delta.coerceIn(-duration,duration)).coerceIn(0,duration)
}

/** Prefer the same release/service when moving between episodes, never notices. */
internal fun rankedVersions(versions:List<Version>, previous:Version?):List<Version> {
    val playable=versions.filter { !it.notice && !it.unsupported }.distinctBy { it.id }
    if(previous==null) return playable
    fun rank(v:Version):Int =
        (if(previous.release.isNotBlank() && v.release.equals(previous.release,true)) 4 else 0)+
        (if(previous.service.isNotBlank() && v.service.equals(previous.service,true)) 2 else 0)+
        (if(previous.tags.isNotEmpty() && v.tags.intersect(previous.tags.toSet()).isNotEmpty()) 1 else 0)
    return playable.sortedByDescending(::rank)
}
