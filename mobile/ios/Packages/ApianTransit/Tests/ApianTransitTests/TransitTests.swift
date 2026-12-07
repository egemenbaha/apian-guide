import XCTest
@testable import ApianTransit

final class TransitTests: XCTestCase {
    func testBerlinMidnightAndDST() {
        let iso = ISO8601DateFormatter()
        XCTAssertEqual(TransitTime.timestamp(date: "20261207", planned: "23:55", live: "00:10"), iso.date(from: "2026-12-07T23:10:00Z"))
        XCTAssertEqual(TransitTime.timestamp(date: "20260707", planned: "12:00"), iso.date(from: "2026-07-07T10:00:00Z"))
        XCTAssertNil(TransitTime.timestamp(date: "20260329", planned: "02:30"))
        XCTAssertNil(TransitTime.timestamp(date: "20261025", planned: "02:30"))
        XCTAssertNil(TransitTime.timestamp(date: "20260231", planned: "12:00"))
        XCTAssertNil(TransitTime.timestamp(date: "20261207", planned: "24:05"))
    }
    func testDurationsAndFreshness() {
        let now = Date(timeIntervalSince1970: 0)
        for (minutes, label) in [(0, "Şimdi"), (59, "59 dk"), (60, "1 sa"), (61, "1 sa 1 dk"), (320, "5 sa 20 dk")] {
            XCTAssertEqual(TransitTime.remaining(until: now.addingTimeInterval(Double(minutes * 60)), now: now), label)
        }
        let board = DepartureBoard(stop: .apian, fetchedAt: now, departures: [])
        XCTAssertTrue(board.isStale(at: now.addingTimeInterval(301)))
        XCTAssertTrue(board.isExpired(at: now.addingTimeInterval(1801)))
        XCTAssertTrue(board.isExpired(at: now.addingTimeInterval(-61)))
    }
    func testParsingCancellationInvalidAndEmpty() throws {
        let row: [String: Any] = ["line": ["number": "S8"], "direction": "Flughafen", "departureDate": "20261207", "departurePlanned": "23:55", "departureLive": "00:10"]
        var cancelled = row; cancelled["cancelled"] = true
        let data = try JSONSerialization.data(withJSONObject: ["error": "", "departures": [cancelled, row, row], "notifications": [["text": "Umleitung"]]])
        let board = try MVVParser.board(data: data, stop: .johanneskirchen, fetchedAt: Date())
        XCTAssertEqual(board.departures.count, 1); XCTAssertTrue(board.departures[0].isLive); XCTAssertTrue(board.hasAlerts)
        XCTAssertThrowsError(try MVVParser.board(data: Data("{\"error\":\"down\",\"departures\":[]}".utf8), stop: .apian, fetchedAt: Date()))
        XCTAssertEqual(try MVVParser.board(data: Data("{\"error\":\"\",\"departures\":[]}".utf8), stop: .apian, fetchedAt: Date()).departures.count, 0)
    }
    func testLineEncodingAndDeepLinks() throws {
        let data = Data("{\"error\":\"\",\"lines\":[{\"stateless\":\"ddb:920S8: :H:j26\"}]}".utf8)
        let filter = try MVVParser.lineFilter(data: data)
        XCTAssertEqual(String(data: Data(base64Encoded: filter)!, encoding: .utf8), "&line=ddb%3A920S8%3A%20%3AH%3Aj26")
        XCTAssertEqual(Stop.from(url: Stop.fritz.deepLink), .fritz)
        XCTAssertNil(Stop.from(url: URL(string: "https://example.com/?stop=de:09162:601")!))
    }
}
