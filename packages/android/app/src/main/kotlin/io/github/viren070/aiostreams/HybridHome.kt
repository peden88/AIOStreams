package io.github.viren070.aiostreams

import android.app.Activity
import android.app.Dialog
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.StateListDrawable
import android.text.TextUtils
import android.util.LruCache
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
    val poster: String, val progress: Int,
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
    private val result: (String, Int) -> Unit,
) {
    // The web session owns persistent metadata and issues an immutable key per revision.
    private val snapshots = object : LruCache<String, List<HybridCard>>(512) {
        override fun sizeOf(key: String, value: List<HybridCard>) = value.size
    }
    private var dialog: Dialog? = null
    private var active: String? = null
    private var scope = ""

    private fun read(message: JsonObject): List<HybridCard>? {
        val rows = message["rows"] as? JsonArray ?: return null
        if (rows.size !in 1..100) return null
        return rows.map {
            val row = it as? JsonObject ?: return null
            HybridCard(row.text("title").take(160), row.text("detail").take(160),
                row.text("overview").take(500), row.text("poster").take(2048),
                (row.text("progress").toIntOrNull() ?: 0).coerceIn(0, 100))
        }
    }

    private fun switchScope(message: JsonObject) {
        val next = message.text("scope")
        if (scope != next) {
            close()
            snapshots.evictAll()
            scope = next
        }
    }

    fun warm(message: JsonObject) {
        val key = message.text("key")
        if (key.isBlank()) return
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
            info.text = listOf(card.detail, card.overview).filter { it.isNotBlank() }.joinToString("   ·   ")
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
        sheet.setOnDismissListener {
            grid.adapter = null
            if (dialog === sheet) {
                dialog = null
                active = null
            }
        }
        sheet.show()
        sheet.window?.setLayout(MATCH_PARENT, MATCH_PARENT)
        grid.requestFocus()
    }

    private fun dp(value: Int) = (activity.resources.displayMetrics.density * value).toInt()
    private fun label(size: Int, lines: Int, tint: Int) = TextView(activity).apply {
        textSize = size.toFloat()
        maxLines = lines
        ellipsize = TextUtils.TruncateAt.END
        setTextColor(tint)
    }

    private inner class Tile : LinearLayout(activity) {
        private val art = ImageView(activity).apply {
            scaleType = ImageView.ScaleType.CENTER_CROP
            setBackgroundColor(0xff222a35.toInt())
        }
        private val caption = label(13, 1, Color.WHITE).apply { gravity = Gravity.CENTER }
        private val bar = ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal)
        private var job: coil.request.Disposable? = null
        init {
            orientation = VERTICAL
            background = StateListDrawable().apply {
                addState(intArrayOf(android.R.attr.state_selected), GradientDrawable().apply {
                    setColor(0xff193d3a.toInt())
                    setStroke(dp(2), 0xff80ebd6.toInt())
                    cornerRadius = dp(7).toFloat()
                })
            }
            setPadding(dp(6), dp(6), dp(6), dp(6))
            addView(art, MATCH_PARENT, dp(160))
            addView(bar, MATCH_PARENT, dp(4))
            addView(caption, MATCH_PARENT, dp(25))
        }
        fun bind(card: HybridCard, cache: Boolean) {
            job?.dispose()
            art.setImageDrawable(null)
            caption.text = card.title
            bar.progress = card.progress
            bar.visibility = if (card.progress > 0) VISIBLE else INVISIBLE
            val url = card.poster
            if (!url.startsWith("https://") && !url.startsWith("http://")) return
            val key = MessageDigest.getInstance("SHA-256").digest("$scope\n$url".toByteArray())
                .let { android.util.Base64.encodeToString(it, android.util.Base64.NO_WRAP or android.util.Base64.URL_SAFE) }
            val policy = if (cache) CachePolicy.ENABLED else CachePolicy.DISABLED
            job = HybridImages.get(activity).enqueue(ImageRequest.Builder(activity)
                .data(url).size(320, 480).target(art)
                .diskCacheKey(key).memoryCacheKey(key)
                .diskCachePolicy(policy).memoryCachePolicy(policy).build())
        }
    }

    fun close(message: JsonObject? = null) {
        if (message != null && message.text("request") != active) return
        active = null
        dialog?.dismiss()
        dialog = null
    }

    fun release() {
        close()
        snapshots.evictAll()
    }
}
