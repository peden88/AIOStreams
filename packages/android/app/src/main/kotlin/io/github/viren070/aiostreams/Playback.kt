package io.github.viren070.aiostreams

import android.content.Context
import android.view.Gravity
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.widget.FrameLayout
import androidx.core.view.children
import io.github.viren070.aiostreams.exoplayer.ExoEngine
import io.github.viren070.aiostreams.mpv.MpvEngine
import io.github.viren070.aiostreams.playback.Engine
import io.github.viren070.aiostreams.playback.Change
import io.github.viren070.aiostreams.playback.LoadRequest
import io.github.viren070.aiostreams.playback.PlayerState
import io.github.viren070.aiostreams.playback.PlayerTrack
import io.github.viren070.aiostreams.playback.PlayerChapter
import io.github.viren070.aiostreams.playback.SubtitleLine
import io.github.viren070.aiostreams.playback.PlayerSettings
import io.github.viren070.aiostreams.playback.PlayerChannel
import io.github.viren070.aiostreams.playback.Sound
import io.github.viren070.aiostreams.logs.AppLog

/**
 * The engine drawing beneath the page: the one the page picked, or with
 * `auto`, ExoPlayer for each file and mpv for a file ExoPlayer can't play.
 */
class Playback(private val context: Context, private val announce: (engine: String) -> Unit) {
    private val saved = context.getSharedPreferences("playback", Context.MODE_PRIVATE)
    private var choice = saved.getString("engine", null)?.takeIf { it in CHOICES } ?: AUTO
    private var name = engineFor(choice)

    /** Where the engine's view goes. */
    val stage = FrameLayout(context)

    private var secondary:Engine?=null
    private var secondaryView:View?=null
    private var secondaryStatus:((String)->Unit)?=null
    private var primaryMuted=false
    private var secondaryAudio=false
    private var secondReady=false
    private var secondaryIsMpv=false
    private var primaryHandoff:String?=null
    private var handoffGeneration=0
    val changingPrimary get()=primaryHandoff!=null
    val multiscreenOpen get()=secondary!=null
    // Keep pane routing out of the ordinary player's reported mute state.
    fun reportedMute(muted:Boolean?):Boolean?=muted?.let{if(multiscreenOpen)primaryMuted else it}
    fun pauseMultiscreen(paused:Boolean){secondary?.change(Change(paused=paused))}

    /** Keep the right decoder and its surface through a normal left channel navigation. */
    fun beginPrimaryHandoff(token:String){
        if(!secondReady||token.isEmpty())return
        primaryHandoff=token
        val generation=++handoffGeneration
        stage.postDelayed({if(primaryHandoff==token&&generation==handoffGeneration)stopMultiscreen("failed")},60000)
    }
    fun acceptsPrimaryHandoff(token:String?)=token!=null&&token==primaryHandoff&&secondary!=null
    fun adoptPrimaryHandoff(token:String):Boolean{
        if(!acceptsPrimaryHandoff(token)||!secondReady)return false
        primaryHandoff=null
        engine.change(Change(muted=if(secondaryAudio)true else primaryMuted))
        return true
    }
    fun changeMultiscreenVolume(volume:Double?,muted:Boolean?){
        val next=secondary?:return
        if(!changingPrimary)muted?.let{primaryMuted=it}
        val level=volume?.takeIf{it.isFinite()}?.coerceIn(0.0,1.0)
        engine.change(Change(volume=level,muted=secondaryAudio||primaryMuted))
        next.change(Change(volume=level,muted=!secondaryAudio||primaryMuted))
    }

    private fun layoutMultiscreen(){
        val first=stage.getChildAt(0)?:return
        val second=secondaryView
        if(second==null){first.layoutParams=FrameLayout.LayoutParams(MATCH_PARENT,MATCH_PARENT);return}
        if(stage.width<=1)return
        val half=stage.width/2
        first.layoutParams=FrameLayout.LayoutParams(half,MATCH_PARENT,Gravity.LEFT)
        second.layoutParams=FrameLayout.LayoutParams(stage.width-half,MATCH_PARENT,Gravity.RIGHT)
    }
    fun startMultiscreen(request:LoadRequest,muted:Boolean,volume:Double,preferred:String,rightAudio:Boolean,status:(String)->Unit){
        stopMultiscreen()
        primaryMuted=muted
        secondaryAudio=false
        secondReady=false
        // Keep the secondary independent. Prefer Exo, retry MPV when the
        // primary is not already using MPV (avoid two MPV instances).
        val useMpv=preferred==MPV && name!=MPV
        val next=try{if(useMpv)MpvEngine(context) else ExoEngine(context)}catch(e:Exception){AppLog.w("multiscreen","secondary engine creation failed",e);status("failed");return}
        AppLog.i("multiscreen","secondary engine=${if(useMpv) MPV else EXOPLAYER}")
        secondary=next;secondaryStatus=status;secondaryIsMpv=useMpv
        secondaryAudio=rightAudio
        if(rightAudio)engine.change(Change(muted=true))
        try{
            val view=next.createView(context)
            secondaryView=view
            stage.addView(view,MATCH_PARENT,MATCH_PARENT)
            view.visibility=View.VISIBLE
            surfaces(view).forEach { it.visibility=View.VISIBLE }
            layoutMultiscreen()
            stage.post { if(secondary===next)layoutMultiscreen() }
            next.start(object:Engine.Listener{
                override fun onState(state:PlayerState){}
                override fun onTracks(tracks:List<PlayerTrack>){}
                override fun onChapters(chapters:List<PlayerChapter>){}
                override fun onEvent(name:String){if(name=="restart")stage.post{if(secondary===next&&!secondReady){secondReady=true;if(secondaryAudio)next.change(Change(muted=primaryMuted));status("ready")}}}
                override fun onEnded(reason:String,error:String?,cause:String?){if(reason!="stop")stage.post{if(secondary===next){AppLog.w("multiscreen","secondary ended: $reason");stopMultiscreen("failed")}}}
                override fun onUnplayable(error:String){stage.post{if(secondary===next){AppLog.w("multiscreen","secondary unplayable");stopMultiscreen("failed")}}}
                override fun onSubtitleLines(track:String,lines:List<SubtitleLine>){}
                override fun onVideo(width:Int?,height:Int?,frameRate:Double?){}
            })
            next.setSettings(PlayerSettings(audioChannels="stereo",cacheMb=32))
            next.setSound(Sound())
            next.setSubtitlesShown(false)
            next.change(Change(muted=true,paused=false,volume=volume.coerceIn(0.0,1.0)))
            status("loading")
            next.load(request.copy(live=true,append=false))
            stage.postDelayed({if(secondary===next&&!secondReady)stopMultiscreen("failed")},25000)
        }catch(e:Exception){AppLog.w("multiscreen","secondary startup failed",e);stopMultiscreen("failed")}
    }
    fun multiscreenAudio(right:Boolean){
        val next=secondary?:return
        if(!secondReady||secondaryAudio==right)return
        secondaryAudio=right
        AppLog.i("multiscreen","audio pane=${if(right) "right" else "left"}")
        if(right){engine.change(Change(muted=true));next.change(Change(muted=primaryMuted))}
        else{next.change(Change(muted=true));engine.change(Change(muted=primaryMuted))}
    }
    fun stopMultiscreen(reason:String="closed"){
        primaryHandoff=null
        val next=secondary?:return
        AppLog.i("multiscreen","closing secondary: $reason")
        secondary=null;secondaryIsMpv=false
        val status=secondaryStatus;secondaryStatus=null
        next.change(Change(muted=true));next.release()
        secondaryView?.let{stage.removeView(it)};secondaryView=null
        layoutMultiscreen()
        if(secondaryAudio)engine.change(Change(muted=primaryMuted))
        secondaryAudio=false;secondReady=false
        status?.invoke(reason)
    }

    var tunneling = false
        set(value) {
            field = value
            (engine as? ExoEngine)?.setTunneling(value)
        }

    var dolbyVision = true
        set(value) {
            field = value
            engine.setDolbyVision(value)
        }

    var sound = Sound()
        set(value) {
            field = value
            engine.setSound(value)
        }

    var upscaling = false
        set(value) {
            field = value
            engine.setUpscaling(value)
        }

    var subtitlesShown = true
        set(value) {
            field = value
            engine.setSubtitlesShown(value)
        }

    var engine: Engine = create(name)
        private set

    init {
        stage.addView(engine.createView(context), MATCH_PARENT, MATCH_PARENT)
        stage.addOnLayoutChangeListener { _,left,_,right,_,oldLeft,_,oldRight,_ -> if(secondary!=null&&right-left!=oldRight-oldLeft)layoutMultiscreen() }
    }

    /** Hidden while nothing plays: a surface keeps showing its last frame, and an HDR one keeps the display in HDR. */
    fun showVideo(shown: Boolean) {
        if(!shown&&changingPrimary)return
        if(!shown)stopMultiscreen()
        val visibility = if (shown) View.VISIBLE else View.INVISIBLE
        stage.visibility = visibility
        // A SurfaceView keeps its surface while only a parent hides.
        surfaces(stage).forEach { it.visibility = visibility }
    }

    private fun surfaces(view: View): Sequence<SurfaceView> = when (view) {
        is SurfaceView -> sequenceOf(view)
        is ViewGroup -> view.children.flatMap(::surfaces)
        else -> emptySequence()
    }

    /** The page's pick, which the next start keeps too. */
    fun choose(choice: String, player: PlayerChannel) {
        if (choice !in CHOICES) return
        this.choice = choice
        saved.edit().putString("engine", choice).apply()
        // Settings open while the mini player plays; the next file starts on the pick.
        if (!player.hasFile) use(engineFor(choice), player, reload = false)
        announce(name)
    }

    /** Each file starts on the picked engine again, whatever the last one needed. */
    fun beforeLoad(player: PlayerChannel) { if(!changingPrimary)use(engineFor(choice), player, reload = false) }

    /** mpv takes the file over where ExoPlayer stopped; false when the pick doesn't allow it. */
    fun fallBack(player: PlayerChannel): Boolean {
        if (choice != AUTO || name == MPV || (changingPrimary&&secondaryIsMpv)) return false
        use(MPV, player, reload = true)
        return true
    }

    /** The page's retry of a file that failed, on the other engine; the next file starts on the pick again. */
    fun retry(next: String, player: PlayerChannel) {
        if (next == MPV || next == EXOPLAYER) use(next, player, reload = true)
    }

    private fun use(next: String, player: PlayerChannel, reload: Boolean) {
        if (next == name) return
        val keepRight=changingPrimary&&secondary!=null
        if(!keepRight)stopMultiscreen()
        name = next
        // The old engine lets go of its surface while it still runs.
        if(keepRight)stage.removeViewAt(0) else stage.removeAllViews()
        val engine = create(next)
        stage.addView(engine.createView(context),0,FrameLayout.LayoutParams(MATCH_PARENT,MATCH_PARENT))
        player.replace(engine, reload)
        this.engine = engine
        if(keepRight){layoutMultiscreen();engine.change(Change(muted=secondaryAudio||primaryMuted))}
        announce(next)
    }

    private fun create(name: String): Engine = when (name) {
        EXOPLAYER -> ExoEngine(context).also { it.setTunneling(tunneling) }
        else -> MpvEngine(context)
    }.also {
        it.setDolbyVision(dolbyVision)
        it.setSound(sound)
        it.setUpscaling(upscaling)
        it.setSubtitlesShown(subtitlesShown)
    }

    private companion object {
        const val AUTO = "auto"
        const val MPV = "mpv"
        const val EXOPLAYER = "exoplayer"
        val CHOICES = setOf(AUTO, MPV, EXOPLAYER)

        fun engineFor(choice: String) = if (choice == MPV) MPV else EXOPLAYER
    }
}
