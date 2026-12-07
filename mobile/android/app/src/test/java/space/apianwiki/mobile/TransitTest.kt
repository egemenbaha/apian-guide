package space.apianwiki.mobile

import org.junit.Assert.*
import org.junit.Test
import java.time.Instant
import java.util.Base64
import java.util.TimeZone

class TransitTest {
    @Test fun midnightAndTimeZones() {
        val original = TimeZone.getDefault()
        try {
            TimeZone.setDefault(TimeZone.getTimeZone("America/New_York"))
            assertEquals(Instant.parse("2026-12-07T23:10:00Z").toEpochMilli(), TransitTime.timestamp("20261207", "23:55", "00:10"))
            assertEquals(Instant.parse("2026-07-07T10:00:00Z").toEpochMilli(), TransitTime.timestamp("20260707", "12:00"))
        } finally { TimeZone.setDefault(original) }
    }
    @Test fun rejectsInvalidAndAmbiguousTimes() {
        assertNull(TransitTime.timestamp("20260329", "02:30"))
        assertNull(TransitTime.timestamp("20261025", "02:30"))
        assertNull(TransitTime.timestamp("20260231", "12:00"))
        assertNull(TransitTime.timestamp("20261207", "24:05"))
        assertNull(TransitTime.timestamp("20261207", "12:00", "n/a"))
    }
    @Test fun durationsAndFreshness() {
        mapOf(0 to "Şimdi", 59 to "59 dk", 60 to "1 sa", 61 to "1 sa 1 dk", 320 to "5 sa 20 dk").forEach { (minutes, label) ->
            assertEquals(label, TransitTime.remaining(minutes * 60_000L, 0))
        }
        val board = Board(Stop.APIAN, 1_000_000, listOf(Departure("X205", "Garching", "", 1_100_000, true)))
        assertTrue(board.stale(1_301_000)); assertTrue(board.expired(2_800_001)); assertTrue(board.expired(939_999))
        assertEquals(1, board.upcoming(1_159_999).size)
        assertEquals(0, board.upcoming(1_160_001).size)
    }
    @Test fun parsesDeduplicatesAndSkipsCancelledTrips() {
        val row = """{"line":{"number":"S8"},"direction":"Flughafen","departureDate":"20261207","departurePlanned":"23:55","departureLive":"00:10"}"""
        val cancelled = row.dropLast(1) + ",\"cancelled\":true}"
        val board = MVVParser.board("""{"error":"","departures":[$row,$row,$cancelled],"notifications":[{"text":"Umleitung"}]}""", Stop.JOHANNESKIRCHEN, 0)
        assertEquals(1, board.departures.size); assertTrue(board.departures[0].live); assertTrue(board.hasAlerts)
        assertEquals(0, MVVParser.board("""{"error":"","departures":[]}""", Stop.APIAN, 0).departures.size)
        assertThrows(IllegalArgumentException::class.java) { MVVParser.board("""{"error":"offline","departures":[]}""", Stop.APIAN, 0) }
    }
    @Test fun currentLineIdsAreEncoded() {
        val value = MVVParser.lineFilter("""{"error":"","lines":[{"stateless":"ddb:920S8: :H:j26"}]}""")
        assertEquals("&line=ddb%3A920S8%3A%20%3AH%3Aj26", Base64.getDecoder().decode(value).toString(Charsets.UTF_8))
        assertNull(Stop.fromId("de:09274:3729"))
    }
}
