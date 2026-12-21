package io.github.viren070.aiostreams.exoplayer.subtitles.ass

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.os.Handler
import android.os.Looper
import android.view.View
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/** Paints into the app's window above the video, not into another SurfaceView or TextureView. */
internal class AssBitmapView(context: Context, private val resized: (Int, Int) -> Unit) : View(context) {
    class Frame(val bitmap: Bitmap?, val left: Int, val top: Int, val width: Int, val height: Int)

    private val main = Handler(Looper.getMainLooper())
    private val pending = AtomicReference<Frame?>()
    private val scheduled = AtomicBoolean()
    private val rect = RectF()
    private val paint = Paint(Paint.FILTER_BITMAP_FLAG)
    private var frame: Frame? = null
    @Volatile
    private var released = false

    private val show = Runnable {
        scheduled.set(false)
        pending.getAndSet(null)?.let {
            frame = it
            invalidate()
        }
    }

    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    /** At most one UI callback waits; do not mutate a bitmap after publishing it. */
    fun publish(next: Frame) {
        if (released) return
        pending.set(next)
        if (scheduled.compareAndSet(false, true)) main.post(show)
    }

    fun release() {
        released = true
        pending.set(null)
        main.removeCallbacks(show)
        frame = null
        invalidate()
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        resized(w, h)
    }

    override fun onDraw(canvas: Canvas) {
        if (released) return
        val picture = frame ?: return
        val bitmap = picture.bitmap ?: return
        val sx = width.toFloat() / picture.width
        val sy = height.toFloat() / picture.height
        rect.set(
            picture.left * sx, picture.top * sy,
            (picture.left + bitmap.width) * sx, (picture.top + bitmap.height) * sy,
        )
        canvas.drawBitmap(bitmap, null, rect, paint)
    }
}
