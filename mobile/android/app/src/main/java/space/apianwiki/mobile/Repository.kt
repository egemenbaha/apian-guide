package space.apianwiki.mobile

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.URL
import javax.net.ssl.HttpsURLConnection

/** Local per-stop snapshots; a failed refresh never advances the successful-fetch timestamp. */
class BoardRepository(context: Context) {
    private val preferences = context.applicationContext.getSharedPreferences("departure-boards", Context.MODE_PRIVATE)
    fun read(stop: Stop): Board? = runCatching {
        val root = JSONObject(preferences.getString(stop.id, null) ?: return null)
        val rows = root.getJSONArray("departures")
        require(rows.length() <= 1000)
        Board(stop, root.getLong("fetchedAt"), (0 until rows.length()).map {
            val row = rows.getJSONObject(it)
            Departure(row.getString("line"), row.getString("direction"), row.getString("track"), row.getLong("timestamp"), row.getBoolean("live"))
        }, root.optBoolean("hasAlerts"))
    }.getOrNull()
    fun failed(stop: Stop): Boolean = preferences.getBoolean("failed-${stop.id}", false)
    fun fetch(stop: Stop): Board = synchronized(lock) {
        val cached = read(stop)
        if (cached != null && !failed(stop) && System.currentTimeMillis() - cached.fetchedAt in 0..44_999) return cached
        try {
            val now = System.currentTimeMillis()
            val key = "lines-${stop.id}"
            val filter = if (now - preferences.getLong("$key-time", 0) in 0..86_399_999) preferences.getString(key, null) else null
            val lines = filter ?: MVVParser.lineFilter(request(stop, "available_lines")).also {
                preferences.edit().putString(key, it).putLong("$key-time", now).apply()
            }
            val data = request(stop, "get_departures", "&requested_timestamp=${now / 1000}&lines=${MVVParser.encode(lines)}")
            val board = MVVParser.board(data, stop, System.currentTimeMillis())
            val rows = JSONArray()
            board.departures.forEach { row -> rows.put(JSONObject().put("line", row.line).put("direction", row.direction)
                .put("track", row.track).put("timestamp", row.timestamp).put("live", row.live)) }
            preferences.edit().putString(stop.id, JSONObject().put("fetchedAt", board.fetchedAt).put("departures", rows)
                .put("hasAlerts", board.hasAlerts).toString()).putBoolean("failed-${stop.id}", false).apply()
            board
        } catch (error: Exception) {
            preferences.edit().putBoolean("failed-${stop.id}", true).remove("lines-${stop.id}").remove("lines-${stop.id}-time").apply()
            throw error
        }
    }
    private fun request(stop: Stop, action: String, extra: String = ""): String {
        val url = URL("https://www.mvv-muenchen.de/?eID=departuresFinder&action=$action&stop_id=${MVVParser.encode(stop.id)}$extra")
        val connection = url.openConnection() as HttpsURLConnection
        try {
            connection.connectTimeout = 12_000; connection.readTimeout = 12_000
            connection.instanceFollowRedirects = false
            connection.useCaches = false
            require(connection.responseCode == 200) { "MVV unavailable" }
            return connection.inputStream.use {
                val output = ByteArrayOutputStream()
                val buffer = ByteArray(8192)
                while (true) {
                    val count = it.read(buffer)
                    if (count < 0) break
                    require(output.size() + count <= 1_000_000) { "Response too large" }
                    output.write(buffer, 0, count)
                }
                output.toString("UTF-8")
            }
        } finally { connection.disconnect() }
    }
    private companion object { val lock = Any() }
}
