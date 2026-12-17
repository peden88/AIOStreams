package io.github.viren070.aiostreams

import android.app.Activity
import android.app.AlertDialog
import android.app.Dialog
import android.graphics.Bitmap
import android.graphics.Color
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.view.PixelCopy
import java.io.ByteArrayOutputStream
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.StateListDrawable
import android.text.TextUtils
import android.util.LruCache
import android.view.KeyEvent
import androidx.recyclerview.widget.RecyclerView
import androidx.recyclerview.widget.LinearLayoutManager
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.widget.*
import coil.ImageLoader
import coil.disk.DiskCache
import coil.memory.MemoryCache
import coil.request.CachePolicy
import coil.request.ImageRequest
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import java.security.MessageDigest

private data class HybridCard(
    val title: String, val detail: String, val overview: String,
    val poster: String, val progress: Int, val id: String, val backdrop: String, val logo: String, val meta: String, val wide: String, val badge: String, val year: String, val genres: String, val played: Boolean, val favourite: Boolean,
    val green:Boolean, val playable:Boolean, val pinned:Boolean, val behind:String, val corner:String,
)

private fun JsonObject.text(key: String) =
    (this[key] as? JsonPrimitive)?.contentOrNull.orEmpty()

/** Disk artwork belongs to one process-wide loader, even across activity recreation. */
private object HybridImages {
    @Volatile private var loader: ImageLoader? = null

    fun get(activity: Activity): ImageLoader = loader ?: synchronized(this) {
        val app = activity.applicationContext
        loader ?: ImageLoader.Builder(app)
            .memoryCache { MemoryCache.Builder(app).maxSizeBytes(16 * 1024 * 1024).build() }
            .diskCache {
                DiskCache.Builder().directory(app.cacheDir.resolve("hybrid-posters"))
                    .maxSizeBytes(64L * 1024 * 1024).build()
            }.build().also { loader = it }
    }
}

internal class HybridHome(
    private val activity: Activity,
    private val event: (String, String, Int, String) -> Unit,
    private val result: (String, Int) -> Unit,
) {
    // The web session owns persistent metadata and issues an immutable key per revision.
    private val snapshots = object : LruCache<String, List<HybridCard>>(512) {
        override fun sizeOf(key: String, value: List<HybridCard>) = value.size
    }
    private var dialog: Dialog? = null
    private var active: String? = null
    private var scope = ""
    private var accent = 0xffa396ff.toInt()
    private fun colour(value: String, fallback: Int): Int =
        if (value.matches(Regex("#?[0-9a-fA-F]{6}"))) Color.parseColor("#" + value.removePrefix("#")) else fallback

    private fun read(message: JsonObject): List<HybridCard>? {
        val rows = message["rows"] as? JsonArray ?: return null
        if (rows.size !in 1..100) return null
        return rows.map {
            val row = it as? JsonObject ?: return null
            HybridCard(row.text("title").take(160), row.text("detail").take(160),
                row.text("overview").take(500), row.text("poster").take(2048),
                (row.text("progress").toIntOrNull() ?: 0).coerceIn(0, 100), row.text("id"), row.text("backdrop"), row.text("logo"), row.text("meta"), row.text("wide"), row.text("badge"), row.text("year"), row.text("genres"), row.text("played") == "true", row.text("favourite") == "true",
                row.text("green") == "true", row.text("playable") == "true",
                row.text("pinned") == "true", row.text("behind").take(5), row.text("corner").take(36))
        }
    }

    private fun switchScope(message: JsonObject) {
        val next = message.text("scope")
        if (scope != next) {
            close()
            snapshots.evictAll()
            positions.clear()
            lastShelf = ""
            scope = next
        }
    }

    fun warm(message: JsonObject) {
        val key = message.text("key")
        if (key.isBlank()) return
        if (active != null && scope != message.text("scope")) return
        switchScope(message)
        read(message)?.let { snapshots.put(key, it) }
    }

    fun open(message: JsonObject) {
        val request = message.text("request")
        if (request.length !in 1..80) return
        switchScope(message)
        val key = message.text("key")
        val cards = read(message) ?: snapshots.get(key)
        // An evicted revision is retried once with the actual display data.
        if (cards == null) return result(request, -1)
        if (key.isNotBlank()) snapshots.put(key, cards)
        close()
        active = request
        val sheet = Dialog(activity, android.R.style.Theme_Material_NoActionBar_Fullscreen)
        dialog = sheet
        val cache = message.text("cache") == "true"
        val root = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(0xff0c1016.toInt())
            setPadding(dp(36), dp(20), dp(36), dp(12))
        }
        val heading = label(15, 1, 0xff9fcabf.toInt())
        val title = label(24, 1, Color.WHITE)
        val info = label(14, 2, 0xffc1c8d1.toInt()).apply { minLines = 2 }
        val name = message.text("heading").take(80)
        fun describe(index: Int) {
            val card = cards.getOrNull(index) ?: return
            heading.text = "$name    ·    ${index + 1} / ${cards.size}"
            title.text = card.title
            info.text = listOf(card.detail.takeUnless { it == card.year }.orEmpty(), card.overview).filter { it.isNotBlank() }.joinToString("   ·   ")
        }
        describe(0)
        root.addView(heading)
        root.addView(title)
        root.addView(info)
        val grid = GridView(activity).apply {
            numColumns = 6
            verticalSpacing = dp(10)
            horizontalSpacing = dp(10)
            setPadding(0, dp(12), 0, dp(8))
            setSelector(android.R.color.transparent)
            adapter = object : BaseAdapter() {
                override fun getCount() = cards.size
                override fun getItem(position: Int) = cards[position]
                override fun getItemId(position: Int) = position.toLong()
                override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
                    val tile = convertView as? Tile ?: Tile()
                    tile.bind(cards[position], cache)
                    return tile
                }
            }
            onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
                override fun onItemSelected(parent: AdapterView<*>?, view: View?, position: Int, id: Long) = describe(position)
                override fun onNothingSelected(parent: AdapterView<*>?) {}
            }
            setOnItemClickListener { _, _, index, _ ->
                if (active == request && index in cards.indices) {
                    close()
                    result(request, index)
                }
            }
        }
        root.addView(grid, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        sheet.setContentView(root)
        sheet.setOnCancelListener { if (active == request) result(request, -2) }
        sheet.setOnDismissListener {
            for (i in 0 until grid.childCount) (grid.getChildAt(i) as? Tile)?.releaseArtwork()
            grid.adapter = null
            if (dialog === sheet) {
                dialog = null
                active = null
            }
        }
        sheet.window?.setWindowAnimations(R.style.HybridWindowAnimation)
        sheet.show()
        sheet.window?.setLayout(MATCH_PARENT, MATCH_PARENT)
        grid.requestFocus()
    }

    private val fonts = mutableMapOf<Int,android.graphics.Typeface>()
    private fun inter(weight: Int) = fonts.getOrPut(weight) {
        runCatching { android.graphics.Typeface.createFromAsset(activity.assets, "hybrid/inter-$weight.ttf") }
            .getOrDefault(if (weight >= 600) android.graphics.Typeface.DEFAULT_BOLD else android.graphics.Typeface.DEFAULT)
    }
    private fun dp(value: Int) = (activity.resources.displayMetrics.widthPixels * value / 1280f + .5f).toInt()
    private fun TextView.font(size: Int, weight: Int) {
        setTextSize(android.util.TypedValue.COMPLEX_UNIT_PX, dp(size).toFloat())
        typeface = inter(weight)
    }
    private fun label(size: Int, lines: Int, tint: Int) = TextView(activity).apply {
        font(size,400)
        maxLines = lines
        ellipsize = TextUtils.TruncateAt.END
        setTextColor(tint)
    }

    private inner class Tile : LinearLayout(activity) {
        private val art = ImageView(activity).apply {
            scaleType = ImageView.ScaleType.CENTER_CROP
            setBackgroundColor(0xff222a35.toInt())
        }
        private val fallback = label(14,2,0xff888888.toInt()).apply {
            gravity = Gravity.BOTTOM
            setPadding(dp(12),0,dp(12),dp(12))
        }
        private var landscape = false
        private val cardCaption = LinearLayout(activity).apply {
            orientation = VERTICAL
            gravity = Gravity.BOTTOM
            background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                intArrayOf(Color.TRANSPARENT,0x99000000.toInt(),0xf2000000.toInt()))
            setPadding(dp(13),0,dp(13),dp(15))
            visibility = GONE
        }
        private val cardTitle = label(16,1,Color.WHITE).apply { font(16,600) }
        private val subtitle = label(14,1,0xffeeeeee.toInt()).apply { font(14,500) }
        private val time = label(12,1,Color.WHITE).apply {
            font(12,600)
            setPadding(dp(6),dp(3),dp(6),dp(3))
            background = GradientDrawable().apply { setColor(0xb3000000.toInt()); cornerRadius=dp(5).toFloat() }
        }
        private val pin = ImageView(activity).apply {
            background = GradientDrawable().apply { shape=GradientDrawable.OVAL; setColor(0xc0000000.toInt()) }
            setImageDrawable(RailGlyph("pin"))
            setPadding(dp(6),dp(6),dp(6),dp(6))
        }
        private val heart = label(17,1,0xfffb7185.toInt()).apply {
            text = "♥"
            gravity = Gravity.CENTER
            background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(0xda000000.toInt()) }
        }
        private val badges = label(14,1,Color.WHITE).apply {
            font(14,700)
            maxWidth=dp(192)
            gravity=Gravity.CENTER
            setPadding(dp(9),dp(5),dp(9),dp(5))
            background = GradientDrawable().apply { setColor(0xb3000000.toInt()); cornerRadius=dp(6).toFloat() }
        }
        private val year = label(12, 1, 0xffa1a1aa.toInt())
        private val caption = label(14, 1, Color.WHITE).apply { gravity = Gravity.CENTER }
        private val fill = View(activity)
        private val bar = FrameLayout(activity).apply {
            setBackgroundColor(0x9a000000.toInt())
            addView(fill,MATCH_PARENT,MATCH_PARENT)
        }
        private var job: coil.request.Disposable? = null
        private var artworkIdentity: String? = null
        fun releaseArtwork() {
            job?.dispose()
            job = null
            artworkIdentity = null
            art.setImageDrawable(null)
        }
        init {
            orientation = VERTICAL
            background = StateListDrawable().apply {
                addState(intArrayOf(android.R.attr.state_selected), GradientDrawable().apply {
                    setColor(Color.TRANSPARENT)
                    setStroke(dp(2), accent)
                    cornerRadius = dp(12).toFloat()
                })
            }
            setPadding(dp(6), dp(6), dp(6), dp(6))
            addView(FrameLayout(activity).apply {
                addView(art, MATCH_PARENT, MATCH_PARENT)
                addView(fallback, MATCH_PARENT, MATCH_PARENT)
                background = GradientDrawable().apply { setColor(0xff101010.toInt()); cornerRadius=dp(10).toFloat() }
                clipToOutline = true
                cardCaption.addView(cardTitle,MATCH_PARENT,dp(24))
                cardCaption.addView(LinearLayout(activity).apply {
                    gravity = Gravity.CENTER_VERTICAL
                    addView(subtitle,LinearLayout.LayoutParams(0,-2,1f))
                    addView(time,LinearLayout.LayoutParams(-2,-2).apply {marginStart=dp(6)})
                }, MATCH_PARENT,dp(24))
                addView(cardCaption,FrameLayout.LayoutParams(MATCH_PARENT,dp(112),Gravity.BOTTOM))
                addView(bar,FrameLayout.LayoutParams(MATCH_PARENT,dp(7),Gravity.BOTTOM))
                addView(LinearLayout(activity).apply {
                    addView(heart,dp(26),dp(26))
                    addView(pin,LinearLayout.LayoutParams(dp(26),dp(26)).apply {marginStart=dp(4)})
                },FrameLayout.LayoutParams(-2,-2,Gravity.START or Gravity.TOP).apply {topMargin=dp(8);marginStart=dp(8)})
                addView(badges,FrameLayout.LayoutParams(-2,-2,Gravity.END or Gravity.TOP).apply { topMargin=dp(6); marginEnd=dp(6) })
            }, MATCH_PARENT, dp(160))

            addView(caption, MATCH_PARENT, dp(25))
        }
        fun fitRail() {
            setPadding(dp(8),dp(8),dp(8),dp(8))
            caption.font(14,500)
            caption.gravity = Gravity.START or Gravity.CENTER_VERTICAL
            addView(year, MATCH_PARENT, dp(16))
            art.background = GradientDrawable().apply { cornerRadius = dp(8).toFloat(); setColor(0xff101010.toInt()) }
            art.clipToOutline = true
            getChildAt(0).layoutParams = LinearLayout.LayoutParams(MATCH_PARENT, dp(252))
        }
        fun resize(wide: Boolean, stride: Int, maxHeight: Int, line: Boolean) {
            orientation = if (line) HORIZONTAL else VERTICAL
            getChildAt(0).layoutParams.width = if (line) dp(72) else MATCH_PARENT
            caption.layoutParams.width = if (line) dp(820) else MATCH_PARENT
            year.layoutParams.width = if (line) dp(110) else MATCH_PARENT
            landscape = wide && !line && home?.isDetail != true
            gravity = if (line) Gravity.CENTER_VERTICAL else Gravity.NO_GRAVITY
            getChildAt(0).layoutParams.height = if (line) dp(108) else minOf((stride - dp(16)) * (if (wide) 9 else 3) / (if (wide) 16 else 2), maxHeight.coerceAtLeast(dp(60)))
            requestLayout()
        }
        fun bind(card: HybridCard, cache: Boolean) {
            year.text = card.year
            val prefs = home
            caption.text = card.title
            caption.visibility = if (!landscape && (prefs == null || "title" in prefs.captions)) VISIBLE else GONE
            year.visibility = if (!landscape && (prefs == null || "year" in prefs.captions)) VISIBLE else GONE
            cardCaption.visibility = if (landscape) VISIBLE else GONE
            cardTitle.text = card.title
            subtitle.text = card.detail
            subtitle.visibility = if (card.detail.isBlank() && card.corner.isBlank()) GONE else VISIBLE
            time.text = card.corner
            time.visibility = if (card.corner.isNotBlank()) VISIBLE else GONE
            val marked = card.played && prefs?.watched != false
            badges.text = when {
                card.playable -> ("▶  " + card.badge).trim()
                card.badge.isNotBlank() -> card.badge
                marked -> "✓"
                else -> card.behind
            }
            heart.visibility = if (card.favourite && prefs?.favourites != false && !landscape) VISIBLE else GONE
            pin.visibility = if (card.pinned && !landscape) VISIBLE else GONE
            (badges.background as GradientDrawable).apply {
                val status = card.badge.isNotBlank() || card.playable
                cornerRadius = dp(if (status) 6 else 18).toFloat()
                setColor(if (card.green) 0xe5138050.toInt() else if (!status) accent else 0xb8000000.toInt())
            }
            badges.visibility = if (badges.text.isEmpty()) GONE else VISIBLE
            fill.setBackgroundColor(accent)
            fill.pivotX = 0f
            fill.scaleX = card.progress/100f
            bar.visibility = if (card.progress > 0) VISIBLE else GONE
            val url = card.poster
            fallback.text = if (url.isBlank()) card.title else ""
            if (!url.startsWith("https://") && !url.startsWith("http://")) {
                releaseArtwork()
                return
            }
            val width = if (landscape) 480 else 320
            val height = if (landscape) 270 else 480
            val identity = "$scope|$width|$height|$cache|$url"
            if (identity == artworkIdentity) return
            releaseArtwork()
            artworkIdentity = identity
            val key = MessageDigest.getInstance("SHA-256").digest("$scope\n$width\n$height\n$url".toByteArray())
                .let { android.util.Base64.encodeToString(it, android.util.Base64.NO_WRAP or android.util.Base64.URL_SAFE) }
            val policy = if (cache) CachePolicy.ENABLED else CachePolicy.DISABLED
            job = HybridImages.get(activity).enqueue(ImageRequest.Builder(activity)
                .data(url).size(width, height)
                .target(onError = {
                    if (artworkIdentity == identity) {
                        artworkIdentity = null
                        fallback.text = card.title
                    }
                }, onSuccess = { drawable ->
                    if (artworkIdentity == identity) {
                        fallback.text = ""
                        art.setImageDrawable(drawable)
                    }
                })
                .diskCacheKey(key).memoryCacheKey(key)
                .diskCachePolicy(policy).memoryCachePolicy(policy).build())
        }
    }

    private var home: HomeSurface? = null
    private val positions = object : LinkedHashMap<String, Pair<String, Int>>(256, .75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Pair<String, Int>>?) = size > 256
    }
    private var lastShelf = ""

    fun showHome(message: JsonObject) {
        val request = message.text("request")
        val names = (message["shelves"] as? JsonArray)?.map {
            (it as? JsonPrimitive)?.contentOrNull.orEmpty().take(160)
        } ?: return
        if (names.isEmpty() || request.isEmpty()) return
        switchScope(message)
        close()
        active = request
        val sheet = object : Dialog(activity, android.R.style.Theme_Material_NoActionBar_Fullscreen) {
            @Suppress("DEPRECATION", "OVERRIDE_DEPRECATION")
            override fun onBackPressed() {
                val surface = home
                if (surface != null && !surface.gridMode && !surface.isDetail) {
                    if (surface.menuOpen) surface.hideMenu() else surface.openMenu()
                } else super.onBackPressed()
            }
        }
        dialog = sheet
        accent = colour(message.text("accent"), 0xffa396ff.toInt())
        home = HomeSurface(sheet, message, names).also { it.show() }
    }

    // Window focus can change before the repeat/up events of the opening key.
    private var consumedPress = -1L
    fun consumesMenuKey(key: KeyEvent): Boolean {
        if (key.downTime != consumedPress || key.keyCode !in
            intArrayOf(KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_BUTTON_A)) return false
        if (key.action == KeyEvent.ACTION_UP) consumedPress = -1L
        return true
    }

    fun overlay(message: JsonObject) {
        if (active != message.text("request")) return
        home?.setCovered(message.text("open") == "true")
    }

    fun updateRow(message: JsonObject) {
        if (active != message.text("request")) return
        home?.update(message)
    }

    private data class ShelfData(val cards: List<HybridCard>, val more: Boolean, val status: String)

    private inner class HomeSurface(
        val sheet: Dialog, message: JsonObject, val names: List<String>,
    ) {
        val request = message.text("request")
        private val initiallyCovered = message.text("covered") == "true"
        val ids = (message["ids"] as? JsonArray)?.map { (it as? JsonPrimitive)?.contentOrNull.orEmpty() }
            ?.takeIf { it.size == names.size } ?: names
        val cache = message.text("cache") == "true"
        val loading = message.text("loading")
        val empty = message.text("empty")
        val retry = message.text("retry")
        val data = mutableMapOf<Int, ShelfData>()
        val readyLabels = mutableMapOf<Int,String>()
        val root = LinearLayout(activity)
        val title = label(32, 2, Color.WHITE).apply { font(32,700) }
        val description = label(15, 3, 0xffc1c8d1.toInt())
        val viewport = LinearLayout(activity)
        val posterWidth = message.text("posterWidth").toIntOrNull()?.coerceIn(144,224) ?: 184
        val wideWidth = message.text("wideWidth").toIntOrNull()?.coerceIn(240,384) ?: 320
        val gap = message.text("gap").toIntOrNull()?.coerceIn(24,48) ?: 40
        val labels = message["labels"] as? JsonArray
        val captions = message.text("captions").split(',')
        val watched = message.text("watched") != "false"
        val favourites = message.text("favourites") != "false"
        val railNames = message.text("railNames")
        val mode = message.text("mode")
        val docked = message.text("rail") in listOf("docked", "floating")
        val carousel = message.text("carousel") == "true"
        val sharedHero = message.text("follow") == "true" || carousel
        var expanded = false
        val heroMode = message.text("hero")
        val copy = LinearLayout(activity)
        val base = colour(message.text("background"), 0xff090909.toInt())
        val menu = (message["menu"] as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }
        val pill = LinearLayout(activity)
        var menuOpen = false
        var menuIndex = 0
        val isDetail = ids.firstOrNull()?.startsWith("title:") == true
        val playLabel = message.text("play")
        val versionsLabel = message.text("versions")
        val watchedLabel = message.text("watchedLabel")
        val favouriteLabel = message.text("favouriteLabel")
        val genres = label(13,1,Color.WHITE)
        val moreLabel = message.text("moreLabel")
        var listMode = false
        val compactPages = message.text("compactPages") == "true"
        val gridMode = !isDetail && mode != "home"
        val detailLabel = message.text("detailLabel")
        val movie = isDetail && message.text("movie") == "true"
        var actionIndex = 0
        val actions = LinearLayout(activity)
        var row = if (mode == "home" && !isDetail) ids.indexOf(lastShelf).coerceAtLeast(0) else 0
        var first = Rail()
        var second = Rail()
        private val precedingRail = lazy { Rail() }
        private val preceding by precedingRail

        val banner = ImageView(activity).apply { scaleType = ImageView.ScaleType.CENTER_CROP }
        val logo = ImageView(activity).apply { scaleType = ImageView.ScaleType.FIT_START }
        val metadata = label(14, 1, 0xffd2d5db.toInt())
        var pending: Runnable? = null
        var current: HybridCard? = null
        var picture: coil.request.Disposable? = null
        var mark: coil.request.Disposable? = null

        fun feature(card: HybridCard?) {
            if (gridMode || carousel || (standardRail && !sharedHero)) return
            if (current == card && card != null) return
            if (sharedHero) {
                current = card
                pending?.let { root.removeCallbacks(it) }
                event(request, "quiet", row, "")
                if (card != null) pending = Runnable {
                    if (active == request && !menuOpen && card == current)
                        event(request,"preview",row,card.id)
                }.also { root.postDelayed(it, 180) }
                return
            }
            copy.visibility = if (!isDetail && heroMode == "rotate" && card?.backdrop.isNullOrEmpty()) View.GONE else View.VISIBLE
            current = card
            pending?.let { root.removeCallbacks(it) }
            picture?.dispose()
            mark?.dispose()
            logo.visibility = View.GONE
            title.visibility = View.VISIBLE
            metadata.text = card?.meta.orEmpty()
            genres.text = card?.genres.orEmpty()
            genres.visibility = if (genres.text.isEmpty()) View.GONE else View.VISIBLE
            if (isDetail) {
                actions.visibility = if (row == 0) View.VISIBLE else View.GONE
                paintActions()
            }
            if (card == null) { banner.setImageDrawable(null); return }
            val policy = if (cache) CachePolicy.ENABLED else CachePolicy.DISABLED
            pending = Runnable {
                if (active != request || current != card) return@Runnable
                fun load(url: String, width: Int, height: Int, target: ImageView): coil.request.Disposable? {
                    if (!url.startsWith("https://") && !url.startsWith("http://")) {
                        target.setImageDrawable(null)
                        return null
                    }
                    val hash = android.util.Base64.encodeToString(MessageDigest.getInstance("SHA-256")
                        .digest("$scope|$width|$url".toByteArray()), android.util.Base64.NO_WRAP)
                    return HybridImages.get(activity).enqueue(ImageRequest.Builder(activity)
                        .data(url).size(width, height).diskCacheKey(hash).memoryCacheKey(hash)
                        .diskCachePolicy(policy).memoryCachePolicy(policy)
                        .target(onError = { if (current == card) target.setImageDrawable(null) },
                            onSuccess = { drawable ->
                                if (current == card && active == request) {
                                    target.setImageDrawable(drawable)
                                    if (target === logo) title.visibility = View.GONE
                                    target.visibility = View.VISIBLE
                                    target.alpha = 0.5f
                                    target.animate().alpha(1f).setDuration(160).start()
                                }
                            }).build())
                }
                picture = load(card.backdrop, 1280, 720, banner)
                mark = load(card.logo, 480, 144, logo)
            }.also { root.postDelayed(it, 190) }
        }

        fun paintActions() {
            for (i in 0 until actions.childCount) {
                val action = actions.getChildAt(i) as TextView
                val marked = (i == (if (movie) 2 else 1) && current?.played == true) || (i == (if (movie) 3 else 2) && current?.favourite == true)
                action.setTextColor(if (i == 0) Color.BLACK else if (marked) accent else Color.WHITE)
                action.background = GradientDrawable().apply {
                    cornerRadius = dp(24).toFloat()
                    setColor(if (i == 0) Color.WHITE else 0xff232323.toInt())
                    if (i == actionIndex) setStroke(dp(3), accent)
                }
            }
        }

        private var searchDialog: AlertDialog? = null
        private var disposed = false
        fun dispose() {
            if (disposed) return
            disposed = true
            frameGeneration++
            cancelPress()
            pending?.let { root.removeCallbacks(it) }
            pending = null
            searchDialog?.dismiss()
            searchDialog = null
            picture?.dispose()
            mark?.dispose()
            root.animate().cancel()
            viewport.animate().cancel()
            pill.animate().cancel()
            banner.animate().cancel()
            logo.animate().cancel()
            first.dispose()
            second.dispose()
            if (precedingRail.isInitialized()) preceding.dispose()
        }
        private var pressTime = -1L
        private var covered = false
        fun setCovered(value: Boolean) {
            if (disposed || covered == value) return
            awaitingMenu = false
            covered = value
            if (!value) frameGeneration++
            cancelPress()
            // hide() retains the RecyclerViews, scroll anchors and artwork.
            if (value) sheet.hide() else {
                sheet.show()
                val generation = frameGeneration
                root.postOnAnimation {
                    root.postOnAnimation {
                        if (!disposed && !covered && active == request && generation == frameGeneration)
                            event(request, "menu-restored", row, "")
                    }
                }
            }
        }

        // Copy only our transparent dialog. The hero, player and system windows
        // are separate surfaces. PixelCopy also handles hardware-backed Coil art.
        private var frameGeneration = 0
        @Suppress("DEPRECATION")
        private fun captureRows() {
            val generation = ++frameGeneration
            val window = sheet.window
            val sourceRow = row
            fun deliver(encoded: String) {
                if (!disposed && active == request && generation == frameGeneration)
                    event(request, "menu-frame", sourceRow, encoded)
            }
            if (Build.VERSION.SDK_INT < 26 || window == null || root.width < 1 || root.height < 1)
                return deliver("")
            val scale = minOf(1f, 1280f / root.width, 720f / root.height)
            val image = try {
                Bitmap.createBitmap((root.width * scale).toInt().coerceAtLeast(1),
                    (root.height * scale).toInt().coerceAtLeast(1), Bitmap.Config.ARGB_8888)
            } catch (_: OutOfMemoryError) { return deliver("") }
            val main = Handler(Looper.getMainLooper())
            try {
                PixelCopy.request(window, image, { status ->
                    if (status != PixelCopy.SUCCESS || disposed || generation != frameGeneration) {
                        image.recycle()
                        deliver("")
                    } else {
                        // Compress off the UI thread. Bound bridge traffic even for
                        // unusually noisy images and never write a frame to disk.
                        java.util.concurrent.ForkJoinPool.commonPool().execute {
                            val encoded = try {
                                val bytes = ByteArrayOutputStream()
                                // Retry detailed artwork once within the existing bridge budget.
                                var valid = image.compress(Bitmap.CompressFormat.WEBP, 86, bytes)
                                if (valid && bytes.size() > 384 * 1024) {
                                    bytes.reset()
                                    valid = image.compress(Bitmap.CompressFormat.WEBP, 65, bytes)
                                }
                                if (valid && bytes.size() <= 384 * 1024)
                                    Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
                                else ""
                            } catch (_: RuntimeException) { "" }
                              catch (_: OutOfMemoryError) { "" }
                              finally { image.recycle() }
                            main.post { deliver(encoded) }
                        }
                    }
                }, main)
            } catch (_: IllegalArgumentException) {
                image.recycle()
                deliver("")
            }
        }

        private var pressing: String? = null
        private var awaitingMenu = false
        private var warmingMenu = false
        private val prepareMenu = Runnable {
            if (!disposed && !warmingMenu && active == request && pressing != null &&
                pressing == data[row]?.cards?.getOrNull(first.index)?.id) {
                warmingMenu = true
                event(request, "prepare-menu", row, "")
                captureRows()
            }
        }
        private val longPress = Runnable {
            val card = data[row]?.cards?.getOrNull(first.index)
            if (pressing != null && card?.id == pressing && active == request && card != null) {
                root.removeCallbacks(prepareMenu)
                prepareMenu.run() // Some remotes report a hold before the timer.
                warmingMenu = false
                pressing = null
                // Leave the sheet in place until the WebView has mounted its menu.
                // A stale row or missing target must never strand the user.
                awaitingMenu = true
                consumedPress = pressTime
                event(request, "context", row, card.id)
            }
        }
        fun cancelPress() {
            root.removeCallbacks(prepareMenu)
            if (warmingMenu) {
                warmingMenu = false
                frameGeneration++
                if (!disposed) event(request, "cancel-menu", row, "")
            }
            root.removeCallbacks(longPress)
            pressing = null
        }
        fun highlight() {
            for (i in menu.indices) {
                val icon = pill.getChildAt(i) as LinearLayout
                icon.getChildAt(1).visibility = if (menuOpen && railNames != "never") View.VISIBLE else View.GONE
                icon.background = if (i == menuIndex && menuOpen) GradientDrawable().apply {
                    cornerRadius = dp(30).toFloat()
                    setStroke(dp(2), accent)
                } else if (i == menuIndex && docked) GradientDrawable().apply { cornerRadius = dp(30).toFloat(); setColor(0xff242424.toInt()) } else null
                icon.alpha = if (i == menuIndex) 1f else .82f
            }
        }
        val standardRail = message.text("standardRail") == "true" && !gridMode && !isDetail
        fun openMenu() {
            if (standardRail) {
                if (sharedHero && !carousel) feature(null)
                menuOpen = true
                // The standard menu sits in the WebView behind the native shelves.
                val railSpace = when (railNames) {
                    "never" -> if (docked) 12 else 36
                    "always" -> if (docked) 156 else 164
                    else -> if (docked) 192 else 220
                }
                val side = if (root.layoutDirection == View.LAYOUT_DIRECTION_RTL) -1 else 1
                root.animate().translationX(side * dp(railSpace).toFloat()).alpha(.40f).setDuration(160).start()
                event(request,"rail",row,"open")
                return
            }
            if (menu.isEmpty()) return
            if (sharedHero) feature(null)
            menuOpen = true
            menuIndex = menu.indexOfFirst { it.text("id") == mode }.coerceAtLeast(0)
            highlight()
            pill.animate().cancel()
            pill.visibility = View.VISIBLE
            pill.alpha = 1f
            pill.translationX = if (docked) 0f else -dp(60).toFloat()
            pill.animate().translationX(0f).setDuration(140).start()
        }
        fun hideMenu() {
            if (standardRail) {
                menuOpen = false
                root.animate().translationX(0f).alpha(1f).setDuration(125).start()
                event(request,"rail",row,"close")
                if (sharedHero && !carousel) first.refresh()
                return
            }
            menuOpen = false
            if (sharedHero) first.refresh()
            if (!docked) pill.animate().translationX(-dp(68).toFloat()).alpha(0f).setDuration(110).withEndAction { if (!menuOpen) pill.visibility = View.GONE }.start()
            else pill.alpha = .92f
        }
        fun menuKey(code: Int) {
            if (standardRail) {
                when (code) {
                    KeyEvent.KEYCODE_DPAD_UP -> event(request,"rail",row,"up")
                    KeyEvent.KEYCODE_DPAD_DOWN -> event(request,"rail",row,"down")
                    KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_BACK -> hideMenu()
                    KeyEvent.KEYCODE_ENTER,KeyEvent.KEYCODE_DPAD_CENTER,KeyEvent.KEYCODE_BUTTON_A -> {
                        event(request,"rail",row,"select")
                        hideMenu()
                    }
                }
                return
            }
            when (code) {
                KeyEvent.KEYCODE_DPAD_UP -> menuIndex = (menuIndex - 1).coerceAtLeast(0)
                KeyEvent.KEYCODE_DPAD_DOWN -> menuIndex = (menuIndex + 1).coerceAtMost(menu.lastIndex)
                KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_BUTTON_A -> {
                    hideMenu()
                    val destination = menu[menuIndex].text("id")
                    if (destination == "search" && compactPages) {
                        val input = EditText(activity).apply {
                            setSingleLine(true)
                            imeOptions = android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH
                        }
                        val search = AlertDialog.Builder(activity).setTitle(menu[menuIndex].text("label"))
                            .setView(input).setPositiveButton(android.R.string.ok) { _, _ ->
                                val term = input.text.toString().trim().take(128)
                                if (term.length >= 2 && active == request) event(request, "search", row, term)
                            }.setNegativeButton(android.R.string.cancel, null).show()
                        searchDialog = search
                        input.setOnEditorActionListener { _, _, key ->
                            if (key == null || key.action == KeyEvent.ACTION_DOWN && key.repeatCount == 0) {
                                search.getButton(AlertDialog.BUTTON_POSITIVE).performClick()
                            }
                            true
                        }
                        input.requestFocus()
                        search.window?.setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE)
                    } else event(request, "route", row, destination)
                }
                KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_DPAD_RIGHT -> hideMenu()
            }
            highlight()
        }

        fun show() {
            root.orientation = LinearLayout.VERTICAL
            val screen = activity.resources.displayMetrics
            val frame = FrameLayout(activity)
            frame.contentDescription = if (isDetail) "Title details" else "Native Home"
            if (sharedHero || standardRail) {
                sheet.window?.setBackgroundDrawable(android.graphics.drawable.ColorDrawable(Color.TRANSPARENT))
                sheet.window?.clearFlags(android.view.WindowManager.LayoutParams.FLAG_DIM_BEHIND)
                viewport.setBackgroundColor(Color.TRANSPARENT)
                copy.visibility = if (sharedHero) View.INVISIBLE else View.GONE
            } else {
            frame.setBackgroundColor(base)
            frame.addView(banner, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
            fun shade(direction: GradientDrawable.Orientation, colors: IntArray) {
                frame.addView(View(activity).apply { background = GradientDrawable(direction, colors) })
            }
            shade(GradientDrawable.Orientation.LEFT_RIGHT, intArrayOf(base, (base and 0xffffff) or 0xc0000000.toInt(), Color.TRANSPARENT))
            shade(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf((base and 0xffffff) or 0x33000000, Color.TRANSPARENT, (base and 0xffffff) or 0xb0000000.toInt(), base))
            }
            frame.addView(root, MATCH_PARENT, MATCH_PARENT)
            root.setPadding(dp(if (docked) 88 else 48), dp(10), dp(40), dp(26))
            copy.apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.BOTTOM
                setPadding(dp(8),0,0,if (movie) 0 else dp(18))
                addView(logo, dp(320), dp(76))
                addView(title)
                addView(metadata)
                addView(genres)
                addView(description)
            }
            if (movie) {
                title.font(48,700)
                metadata.setPadding(0,dp(10),0,dp(17))
                genres.setPadding(0,dp(4),0,dp(10))
                description.setPadding(0,dp(8),0,dp(16))
                copy.gravity = Gravity.CENTER_VERTICAL
                copy.setPadding(dp(8),0,0,(screen.heightPixels * .20).toInt())
            } else if (isDetail) {
                title.font(38,700)
                metadata.setPadding(0,dp(8),0,dp(6))
                description.setPadding(0,dp(6),0,dp(14))
                description.maxLines = 3
            }
            if (isDetail) {
                val buttons = if (movie) listOf("▶  " + playLabel, "☷", "✓", "♡", "•••")
                    else listOf(detailLabel, "✓", "♡")
                for (name in buttons) {
                    val button = label(16,1,Color.WHITE).apply {
                        text = name
                        gravity = Gravity.CENTER
                        contentDescription = if (!movie) listOf(detailLabel, watchedLabel, favouriteLabel)[actions.childCount] else when (actions.childCount) {
                            1 -> versionsLabel
                            2 -> watchedLabel
                            3 -> favouriteLabel
                            4 -> moreLabel
                            else -> playLabel
                        }
                    }
                    actions.addView(button, LinearLayout.LayoutParams(if (actions.childCount == 0) dp(if (movie) 110 else 158) else dp(40),dp(40)).apply { marginEnd=dp(10) })
                }
                copy.addView(actions)
                paintActions()
            }
            root.addView(copy, (screen.widthPixels * .59).toInt(), if (movie) MATCH_PARENT else
                (screen.heightPixels * (if (isDetail) .50 else if (carousel) .47 else if (heroMode == "corner") .45 else if (sharedHero) .55 else .51)).toInt())
            if (gridMode) copy.visibility = View.GONE
            if (movie) viewport.visibility = View.GONE
            viewport.orientation = LinearLayout.VERTICAL
            viewport.clipChildren = true
            root.addView(viewport, MATCH_PARENT, if (gridMode) MATCH_PARENT else dp(2 * (340 + gap)))
            viewport.addView(first.box, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
            viewport.addView(second.box, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
            pill.orientation = LinearLayout.VERTICAL
            pill.background = GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,
                intArrayOf(0xb3000000.toInt(), 0x33000000)).apply { cornerRadius = dp(32).toFloat() }
            pill.setPadding(dp(if (docked) 12 else 4),dp(8),dp(4),dp(8))
            val side = minOf(dp(52), (screen.heightPixels - dp(32)) / menu.size.coerceAtLeast(1))
            menu.forEach { entry ->
                val button = ImageView(activity).apply {
                    setImageDrawable(RailGlyph(entry.text("id")))
                    contentDescription = entry.text("label")
                    val inset = (side - dp(22)).coerceAtLeast(0) / 2
                    setPadding(inset, inset, inset, inset)
                }
                val entryBox = LinearLayout(activity).apply {
                    gravity = Gravity.CENTER_VERTICAL
                    addView(button, side, side)
                    addView(label(16,1,Color.WHITE).apply { text = entry.text("label") },dp(166),-2)
                }
                pill.addView(entryBox, -2, side)
            }
            highlight()
            pill.visibility = if (docked && !standardRail) View.VISIBLE else View.GONE
            pill.alpha = if (docked) .8f else 1f
            frame.addView(pill, FrameLayout.LayoutParams(-2,-2,Gravity.START or Gravity.CENTER_VERTICAL))
            sheet.setContentView(frame)
            sheet.setOnCancelListener { if (active == request) event(request, "close", row, "") }
            sheet.setOnDismissListener {
                if (dialog === sheet) {
                    dialog = null
                    active = null
                    home = null
                    dispose()
                }
            }
            sheet.setOnKeyListener { _, code, key ->
                if (active != request) return@setOnKeyListener false
                if (awaitingMenu && key.action == KeyEvent.ACTION_DOWN && key.repeatCount == 0) {
                    awaitingMenu = false
                    frameGeneration++
                    event(request, "cancel-menu", row, "")
                    if (code == KeyEvent.KEYCODE_BACK) return@setOnKeyListener true
                }
                if (code == KeyEvent.KEYCODE_BACK && !gridMode && !isDetail) {
                    if (key.action == KeyEvent.ACTION_DOWN && key.repeatCount == 0) {
                        if (menuOpen) hideMenu() else openMenu()
                    }
                    return@setOnKeyListener true
                }
                val ok = code == KeyEvent.KEYCODE_DPAD_CENTER || code == KeyEvent.KEYCODE_ENTER || code == KeyEvent.KEYCODE_BUTTON_A
                if (!ok && key.action == KeyEvent.ACTION_DOWN) cancelPress()
                if (ok && !menuOpen) {
                    if (key.action == KeyEvent.ACTION_DOWN) {
                        if (key.repeatCount == 0) {
                            pressTime = key.downTime
                            pressing = data[row]?.cards?.getOrNull(first.index)?.id ?: ""
                            // Warm only sustained presses. Do not delay ordinary selection.
                            root.postDelayed(prepareMenu, 275)
                            root.postDelayed(longPress, 550)
                        } else if (key.isLongPress && pressing != null) {
                            // Honour the platform hold event too. Some remotes
                            // send it immediately before releasing the key.
                            root.removeCallbacks(longPress)
                            longPress.run()
                        }
                        return@setOnKeyListener true
                    }
                    val pressed = pressing
                    cancelPress()
                    if (key.isCanceled || pressed != (data[row]?.cards?.getOrNull(first.index)?.id ?: "")) return@setOnKeyListener true
                } else if (key.action != KeyEvent.ACTION_DOWN) return@setOnKeyListener false
                if (menuOpen) {
                    menuKey(code)
                    return@setOnKeyListener true
                }
                if (carousel && !menuOpen && key.action == KeyEvent.ACTION_DOWN) {
                    val up = code == KeyEvent.KEYCODE_DPAD_UP && row == 0
                    if (up || expanded && (code == KeyEvent.KEYCODE_DPAD_RIGHT || code == KeyEvent.KEYCODE_DPAD_DOWN)) {
                        expanded = up
                        event(request, "carousel", row, if (expanded) "full" else "rows")
                        copy.layoutParams = copy.layoutParams.apply { height = (screen.heightPixels * (if (expanded) .80 else if (first.wide) (720-114-(wideWidth-16)*9/16).coerceIn(388,466)/720.0 else .47)).toInt() }
                        if (up) return@setOnKeyListener true
                    }
                }
                if (isDetail && row == 0 && code == KeyEvent.KEYCODE_DPAD_RIGHT) {
                    actionIndex = (actionIndex + 1).coerceAtMost(actions.childCount - 1)
                    paintActions()
                    return@setOnKeyListener true
                }
                if (isDetail && row == 0 && code == KeyEvent.KEYCODE_DPAD_LEFT && actionIndex > 0) {
                    actionIndex--
                    paintActions()
                    return@setOnKeyListener true
                }
                when (code) {
                    KeyEvent.KEYCODE_DPAD_UP -> if (gridMode && first.index >= first.span) first.step(-first.span) else move(-1)
                    KeyEvent.KEYCODE_DPAD_DOWN -> if (gridMode && first.index + first.span < first.cards.size) first.step(first.span) else move(1)
                    KeyEvent.KEYCODE_DPAD_LEFT -> if (first.index > 0) first.step(-1)
                        else if (key.repeatCount == 0) openMenu()
                    KeyEvent.KEYCODE_DPAD_RIGHT -> first.step(1)
                    KeyEvent.KEYCODE_MENU -> {
                        if (gridMode && key.repeatCount == 0) {
                            listMode = !listMode
                            first.reflow()
                            second.reflow()
                        } else if (!gridMode && key.repeatCount == 0) data[row]?.cards?.getOrNull(first.index)?.let { card ->
                            close()
                            event(request, "options", row, card.id)
                        }
                    }
                    KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_BUTTON_A -> {
                        if (key.repeatCount == 0) {
                            val card = data[row]?.cards?.getOrNull(first.index)
                            if (card != null) {
                                val action = if (!isDetail || row != 0) "select"
                                else if (!movie) listOf("full", "played", "favourite")[actionIndex]
                                else when (actionIndex) {
                                    1 -> "options"
                                    2 -> "played"
                                    3 -> "favourite"
                                    4 -> "full"
                                    else -> "select"
                                }
                                if (action != "played" && action != "favourite") close()
                                event(request, action, row, card.id)
                            } else event(request, "more", row, "")
                        }
                    }
                    else -> return@setOnKeyListener false
                }
                true
            }
            sheet.window?.setWindowAnimations(R.style.HybridWindowAnimation)
            sheet.show()
            sheet.window?.setLayout(MATCH_PARENT, MATCH_PARENT)
            setCovered(initiallyCovered)
            display()
        }

        fun update(message: JsonObject) {
            val slot = message.text("row").toIntOrNull() ?: return
            if (slot !in row - 1..row + 2 || slot !in names.indices) return
            val status = when {
                message.text("loading") == "true" -> loading
                message.text("error") == "true" -> retry
                else -> empty
            }
            readyLabels[slot] = message.text("readyLabel")
            data[slot] = ShelfData(read(message).orEmpty(), message.text("more") == "true", status)
            if (carousel && slot == row - 1) preceding.render(slot, false)
            if (slot == row) first.render(slot, true)
            if (slot == row + 1) second.render(slot, false)
        }

        private var lastMotion = 0L
        fun noteMotion() {
            val now = android.os.SystemClock.uptimeMillis()
            if (now - lastMotion < 100) return
            lastMotion = now
            event(request, "motion", row, "")
        }

        fun move(delta: Int) {
            noteMotion()
            if (row + delta !in names.indices) return
            row += delta
            // Reuse the common rail, including its decoded images and scroll position.
            val previous = first
            first = second
            second = previous
            viewport.removeView(second.box)
            viewport.addView(second.box, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
            display()
            viewport.animate().cancel()
            viewport.translationY = (delta * dp(26)).toFloat()
            viewport.animate().translationY(0f).setDuration(115).start()
        }

        fun display() {
            if (mode == "home" && !isDetail) lastShelf = ids[row]
            val window = (row - 1..row + 2).toSet()
            data.keys.retainAll(window)
            readyLabels.keys.retainAll(window)
            first.render(row, true)
            second.render(row + 1, false)
            val room = (720 - 114 - (wideWidth-16)*9/16).coerceIn(388,466)
            val reserve = if (first.wide && !isDetail) room else if (carousel) 338 else if (heroMode == "corner") 324 else 396
            if (sharedHero && !carousel) copy.layoutParams = copy.layoutParams.apply {height = dp(reserve)}
            event(request, "focus", row, reserve.toString())
            if (carousel) {
                if (row > 0) expanded = false
                val scrolled = row > 0
                copy.layoutParams = copy.layoutParams.apply {
                    height = if (scrolled) 0 else dp(if (expanded) 576 else reserve)
                }
                event(request,"carousel",row,when { scrolled -> "shelves"; expanded -> "full"; else -> "rows" })
                if (scrolled) {
                    preceding.render(row - 1, false)
                    val h = preceding.shelfHeight()
                    val above = if (first.wide) 246 else 158
                    val params = LinearLayout.LayoutParams(MATCH_PARENT,h).apply { topMargin = dp(above) - h }
                    if (preceding.box.parent == null) viewport.addView(preceding.box,0,params)
                    else preceding.box.layoutParams = params
                } else if (viewport.childCount == 3) {
                    viewport.removeView(preceding.box)
                }
                first.box.layoutParams = LinearLayout.LayoutParams(MATCH_PARENT,first.shelfHeight())
                second.box.layoutParams = LinearLayout.LayoutParams(MATCH_PARENT,second.shelfHeight())
            }
        }

        inner class Rail {
            val box = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
            val heading = label(20, 1, Color.WHITE).apply { font(20,600); setPadding(dp(8),0,0,dp(6)) }
            val span: Int get() = if (listMode) 1 else (1192 / posterWidth).coerceAtLeast(3)
            val layout = if (gridMode) androidx.recyclerview.widget.GridLayoutManager(activity, span)
                else LinearLayoutManager(activity, RecyclerView.HORIZONTAL, false)
            fun reflow() {
                (layout as? androidx.recyclerview.widget.GridLayoutManager)?.spanCount = span
                adapter.notifyDataSetChanged()
                layout.scrollToPositionWithOffset(index,0)
            }
            val list = RecyclerView(activity)
            var index = 0
            var slot = -1
            var cards = emptyList<HybridCard>()
            var focused = false
            val wide get() = isDetail || ids.getOrNull(slot) in listOf("resume","next-up","premieres","pinned-shows","upcoming","live")
            fun shelfHeight() = dp(if (wide) (wideWidth-16)*9/16 + 54 + gap else 340 + gap)
            val columns: Int get() = (list.width / stride).coerceAtLeast(1)
            // Reserve space for heading, both lines, progress, outline and TV overscan.
            val artLimit: Int get() {
                if (gridMode || (wide && !isDetail)) return dp(300)
                val screen = activity.resources.displayMetrics.heightPixels
                val heroSpace = if (carousel) dp(338) else if (copy.visibility == View.GONE) 0 else if (sharedHero) dp(if (heroMode == "corner") 324 else 396) else copy.layoutParams?.height ?: 0
                return (screen - heroSpace - dp(148)).coerceIn(dp(96),dp(300))
            }
            val stride: Int get() {
                if (gridMode) return (list.width / span).coerceAtLeast(dp(posterWidth))
                val fit = dp(16) + if (wide) artLimit * 16 / 9 else artLimit * 2 / 3
                return minOf(dp(if (wide) wideWidth else posterWidth),fit)
            }
            val adapter = object : RecyclerView.Adapter<PosterHolder>() {
                override fun getItemCount() = cards.size
                override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): PosterHolder {
                    val tile = Tile()
                    tile.fitRail()
                    tile.layoutParams = RecyclerView.LayoutParams(stride, ViewGroup.LayoutParams.WRAP_CONTENT)
                    return PosterHolder(tile)
                }
                override fun onViewRecycled(holder: PosterHolder) {
                    holder.tile.releaseArtwork()
                    super.onViewRecycled(holder)
                }
                override fun onBindViewHolder(holder: PosterHolder, position: Int) {
                    val card = cards[position]
                    holder.tile.layoutParams.width = stride
                    holder.tile.resize(wide,stride,artLimit,gridMode && listMode)
                    holder.tile.bind(if (wide && card.wide.isNotBlank()) card.copy(poster = card.wide) else card, cache)
                    holder.tile.isSelected = focused && index == position
                }
            }
            init {
                box.addView(heading)
                list.layoutManager = layout
                list.itemAnimator = null
                list.adapter = adapter
                list.isFocusable = false
                list.isClickable = false
                list.setOnTouchListener { _, _ -> true }
                box.addView(list, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
            }

            fun dispose() {
                list.stopScroll()
                for (i in 0 until list.childCount) (list.getChildAt(i) as? Tile)?.releaseArtwork()
                list.adapter = null
                list.recycledViewPool.clear()
                cards = emptyList()
            }

            fun render(next: Int, selected: Boolean) {
                box.visibility = if ((isDetail && next == 0) || (gridMode && !selected)) View.GONE else if (next in names.indices) View.VISIBLE else View.INVISIBLE
                if (next !in names.indices) return
                val shelf = data[next]
                val fresh = shelf?.cards.orEmpty()
                val sameShelf = next == slot
                val old = cards
                val changed = !sameShelf || old != fresh
                slot = next
                focused = selected
                if (changed) {
                    val previousIndex = index
                    cards = fresh
                    val saved = positions[ids[slot]]
                    val anchor = cards.indexOfFirst { it.id == saved?.first }
                    index = if (anchor >= 0) anchor else (saved?.second ?: 0).coerceIn(0, cards.lastIndex.coerceAtLeast(0))
                    if (sameShelf && old.size == fresh.size && old.indices.all { old[it].id == fresh[it].id }) {
                        old.indices.filter { old[it] != fresh[it] }.forEach { adapter.notifyItemChanged(it) }
                    } else if (sameShelf && fresh.size > old.size && fresh.subList(0, old.size) == old) {
                        adapter.notifyItemRangeInserted(old.size, fresh.size - old.size)
                    } else {
                        list.stopScroll()
                        adapter.notifyDataSetChanged()
                    }
                    if (!sameShelf || previousIndex != index || old.isEmpty()) {
                        list.stopScroll()
                        layout.scrollToPositionWithOffset(if(gridMode) index else index.coerceIn(0, (cards.size - columns).coerceAtLeast(0)), 0)
                    }
                }
                refresh()
            }

            fun step(delta: Int) {
                noteMotion()
                if (index + delta !in cards.indices) {
                    if (delta > 0 && data[row]?.more == true) event(request, "more", row, "")
                    return
                }
                index += delta
                if (gridMode) {
                    if (index !in layout.findFirstCompletelyVisibleItemPosition()..layout.findLastCompletelyVisibleItemPosition())
                        list.smoothScrollToPosition(index)
                    refresh()
                    if (index >= cards.size - span && cards.size < 100 && data[row]?.more == true) event(request,"more",row,"")
                    return
                }
                val target = index.coerceIn(0, (cards.size - columns).coerceAtLeast(0))
                list.stopScroll()
                val distance = target * stride - list.computeHorizontalScrollOffset()
                if (distance != 0) list.smoothScrollBy(distance, 0, null, 95)
                refresh()
                if (index >= cards.size - 3 && cards.size < 100 && data[row]?.more == true)
                    event(request, "more", row, "")
            }

            fun refresh() {
                val card = cards.getOrNull(index)
                val status = data[slot]?.status ?: loading
                val suffix = if (card == null) status else "${index + 1} / ${cards.size}"
                heading.text = if (card == null) "${names[slot]}    ·    $suffix" else names[slot]
                readyLabels[slot]?.takeIf { it.isNotBlank() && card != null }?.let { label ->
                    heading.append(android.text.SpannableString("  $label").apply {
                        setSpan(android.text.style.RelativeSizeSpan(.72f),0,length,0)
                        setSpan(android.text.style.ForegroundColorSpan(0xff4ade80.toInt()),0,length,0)
                    })
                }
                val category = (labels?.getOrNull(slot) as? JsonPrimitive)?.contentOrNull.orEmpty()
                if (category.isNotEmpty() && card != null) {
                    heading.append(android.text.SpannableString("  $category   ›").apply {
                        setSpan(android.text.style.RelativeSizeSpan(.7f),0,length,0)
                        setSpan(android.text.style.ForegroundColorSpan(0xff898990.toInt()),0,length,0)
                    })
                }
                for (i in 0 until list.childCount) {
                    val tile = list.getChildAt(i)
                    val selected = focused && list.getChildAdapterPosition(tile) == index
                    tile.isSelected = selected
                }
                if (!focused) return
                if (card != null) positions[ids[slot]] = card.id to index
                if (gridMode) return
                val selected = card
                feature(selected)
                title.text = selected?.title ?: names[slot]
                description.text = if (selected == null) status else
                    listOf(selected.detail, selected.overview).filter { it.isNotBlank() }.joinToString("   ·   ")
            }
        }
    }

    private inner class PosterHolder(val tile: Tile) : RecyclerView.ViewHolder(tile)

    fun close(message: JsonObject? = null) {
        if (message != null && message.text("request") != active) return
        active = null
        home?.dispose()
        home = null
        dialog?.dismiss()
        dialog = null
    }

    fun suspendHome() {
        val surface = home
        if (surface != null) event(surface.request, "close", surface.row, "")
        else active?.let { result(it, -2) }
        close()
    }

    fun release() {
        close()
        snapshots.evictAll()
    }
}

/** Vector outlines keep focus icons monochrome on TVs with emoji fonts. */
private class RailGlyph(id: String) : android.graphics.drawable.Drawable() {
    private val paint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        style = android.graphics.Paint.Style.STROKE
        strokeWidth = 1.85f
        strokeCap = android.graphics.Paint.Cap.ROUND
        strokeJoin = android.graphics.Paint.Join.ROUND
    }
    private val shape = androidx.core.graphics.PathParser.createPathFromPathData(when (id) {
        "pin" -> "M14 3 L21 10 L18 11 L13 16 L13 20 L4 11 L8 11 L13 6 Z M8 16 L2 22"
        "home" -> "M2 12 L12 2 22 12 M5 10 V21 H19 V10"
        "search" -> "M18 10 A8 8 0 1 1 2 10 A8 8 0 1 1 18 10 M16 16 L22 22"
        "discover" -> "M22 12 A10 10 0 1 1 2 12 A10 10 0 1 1 22 12 M16 8 L13 13 8 16 11 11 Z"
        "live" -> "M2 6 H22 V20 H2 Z M8 2 L12 6 16 2"
        "favourites" -> "M12 21 L4 13 C-3 6 6 -1 12 6 C18 -1 27 6 20 13 Z"
        "calendar" -> "M3 5 H21 V21 H3 Z M3 10 H21 M7 2 V7 M17 2 V7"
        "activity" -> "M3 12 A9 9 0 1 1 6 19 M1 9 L3 13 7 10 M12 7 V12 L16 15"
        "downloads" -> "M12 3 V16 M6 10 L12 16 18 10 M3 17 V21 H21 V17"
        else -> "M9 2 H15 L16 5 19 5 22 10 20 12 22 15 19 20 16 19 15 22 9 22 8 19 5 20 2 15 4 12 2 10 5 5 8 5 Z M16 12 A4 4 0 1 1 8 12 A4 4 0 1 1 16 12"
    })
    override fun draw(canvas: android.graphics.Canvas) {
        val save = canvas.save()
        canvas.translate(bounds.left.toFloat(), bounds.top.toFloat())
        canvas.scale(bounds.width()/24f, bounds.height()/24f)
        shape?.let { canvas.drawPath(it,paint) }
        canvas.restoreToCount(save)
    }
    override fun setAlpha(alpha: Int) { paint.alpha = alpha }
    override fun setColorFilter(colorFilter: android.graphics.ColorFilter?) { paint.colorFilter = colorFilter }
    @Deprecated("Deprecated in Android")
    override fun getOpacity() = android.graphics.PixelFormat.TRANSLUCENT
}
