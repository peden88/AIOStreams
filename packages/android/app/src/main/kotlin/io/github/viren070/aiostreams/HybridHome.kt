package io.github.viren070.aiostreams

import android.app.Activity
import android.app.AlertDialog
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

/** One native TV surface. Only display text crosses the existing trusted bridge.
 * Selection is scoped to the exact list the web session handed us. */
internal class HybridHome(
    private val activity: Activity,
    private val result: (String, Int) -> Unit,
) {
    private var dialog: AlertDialog? = null
    private var active: String? = null

    private fun JsonObject.text(key: String) =
        (this[key] as? JsonPrimitive)?.contentOrNull.orEmpty()

    fun open(message: JsonObject) {
        val request = message.text("request")
        val rows = message["rows"] as? JsonArray ?: return
        if (request.length !in 1..80 || rows.size !in 1..100) return
        val labels = rows.map {
            val row = it as? JsonObject ?: return
            listOf(row.text("title").take(160), row.text("detail").take(160))
                .filter(String::isNotBlank).joinToString("\n")
        }.toTypedArray()
        close()
        active = request
        val sheet = AlertDialog.Builder(activity, android.R.style.Theme_Material_Dialog_Alert)
            .setTitle(message.text("heading").take(80))
            .setItems(labels) { _, index ->
                if (active == request && index in labels.indices) {
                    active = null
                    result(request, index)
                }
            }
            .create()
        dialog = sheet
        sheet.setOnDismissListener {
            if (dialog === sheet) {
                dialog = null
                active = null
            }
        }
        sheet.show()
        sheet.listView.requestFocus()
    }

    fun close(message: JsonObject? = null) {
        if (message != null && message.text("request") != active) return
        active = null
        dialog?.dismiss()
        dialog = null
    }
}
