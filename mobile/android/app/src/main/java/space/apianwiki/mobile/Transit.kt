package space.apianwiki.mobile

import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Base64
import kotlin.math.ceil

enum class Stop(val id: String, val label: String) {
    APIAN("de:09184:2477", "Apianstraße"),
    FRITZ("de:09162:601", "Fritz-Meyer-Weg"),
    JOHANNESKIRCHEN("de:09162:720", "Johanneskirchen Bahnhof");
    companion object { fun fromId(id: String?): Stop? = entries.find { it.id == id } }
}

data class Departure(val line: String, val direction: String, val track: String, val timestamp: Long, val live: Boolean)
data class Board(val stop: Stop, val fetchedAt: Long, val departures: List<Departure>, val hasAlerts: Boolean = false) {
    fun stale(now: Long) = now - fetchedAt > 300_000
    fun expired(now: Long) = now - fetchedAt > 1_800_000 || now < fetchedAt - 60_000
    fun upcoming(now: Long) = if (expired(now)) emptyList() else departures.filter { it.timestamp >= now - 60_000 }
}

object TransitTime {
    val zone: ZoneId = ZoneId.of("Europe/Berlin")
    private val clockPattern = Regex("[0-2][0-9]:[0-5][0-9]")
    /** MVV service-date clocks are always Munich time, regardless of the phone's time zone. */
    fun timestamp(date: String, planned: String, live: String = ""): Long? = runCatching {
        require(Regex("[0-9]{8}").matches(date) && clockPattern.matches(planned))
        val day = LocalDate.parse(date, DateTimeFormatter.BASIC_ISO_DATE)
        val plannedTime = LocalTime.parse(planned)
        val actual = live.ifEmpty { planned }
        require(clockPattern.matches(actual))
        val actualTime = LocalTime.parse(actual)
        val delta = actualTime.toSecondOfDay() - plannedTime.toSecondOfDay()
        val shift = if (live.isNotEmpty() && delta < -43_200) 1L else if (live.isNotEmpty() && delta > 43_200) -1L else 0L
        val local = LocalDateTime.of(day.plusDays(shift), actualTime)
        val offsets = zone.rules.getValidOffsets(local)
        require(offsets.size == 1) // Never guess during the DST gap or repeated hour.
        local.toInstant(offsets.single()).toEpochMilli()
    }.getOrNull()
    fun remaining(timestamp: Long, now: Long): String {
        val minutes = ceil((timestamp - now) / 60_000.0).toLong()
        return when {
            minutes < 0 -> "Saat geçti"
            minutes == 0L -> "Şimdi"
            minutes < 60 -> "$minutes dk"
            else -> "${minutes / 60} sa" + if (minutes % 60 == 0L) "" else " ${minutes % 60} dk"
        }
    }
    fun clock(timestamp: Long): String = DateTimeFormatter.ofPattern("HH:mm").withZone(zone).format(Instant.ofEpochMilli(timestamp))
    fun updated(timestamp: Long): String = DateTimeFormatter.ofPattern("dd.MM HH:mm").withZone(zone).format(Instant.ofEpochMilli(timestamp))
}

object MVVParser {
    fun board(json: String, stop: Stop, fetchedAt: Long): Board {
        val root = JSONObject(json)
        require(root.opt("error") == "")
        val rows = root.getJSONArray("departures")
        require(rows.length() <= 1000)
        val departures = mutableListOf<Departure>()
        var alerts = hasAlerts(root.optJSONArray("notifications"))
        var nonCancelled = 0
        for (i in 0 until rows.length()) {
            val row = rows.getJSONObject(i)
            alerts = alerts || hasAlerts(row.optJSONArray("notifications"))
            if (row.opt("cancelled") == true || row.opt("canceled") == true) continue
            nonCancelled++
            val line = text(row.optJSONObject("line")?.opt("number")) ?: continue
            val direction = text(row.opt("direction")) ?: continue
            val date = row.opt("departureDate") as? String ?: continue
            val planned = row.opt("departurePlanned") as? String ?: continue
            val live = row.opt("departureLive") as? String ?: continue
            val timestamp = TransitTime.timestamp(date, planned, live) ?: continue
            departures.add(Departure(line, direction, text(row.opt("track")) ?: "", timestamp, live.isNotEmpty()))
        }
        require(nonCancelled == 0 || departures.isNotEmpty())
        return Board(stop, fetchedAt, departures.distinct().sortedBy { it.timestamp }, alerts)
    }
    fun lineFilter(json: String): String {
        val root = JSONObject(json)
        require(root.opt("error") == "")
        val lines = root.getJSONArray("lines")
        require(lines.length() in 1..100)
        val filter = (0 until lines.length()).joinToString("") {
            "&line=" + encode(requireNotNull(text(lines.getJSONObject(it).opt("stateless"))))
        }
        return Base64.getEncoder().encodeToString(filter.toByteArray(Charsets.UTF_8))
    }
    fun encode(value: String): String = URLEncoder.encode(value, "UTF-8").replace("+", "%20")
    private fun text(value: Any?): String? = (value as? String)?.takeIf { it.isNotBlank() && it.length <= 500 }
    private fun hasAlerts(rows: JSONArray?): Boolean = rows != null && (0 until rows.length()).any { text(rows.optJSONObject(it)?.opt("text")) != null }
}
