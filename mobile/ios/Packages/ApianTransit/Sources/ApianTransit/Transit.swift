import Foundation

public enum Stop: String, CaseIterable, Codable, Identifiable, Sendable {
    case apian = "de:09184:2477", fritz = "de:09162:601", johanneskirchen = "de:09162:720"
    public var id: String { rawValue }
    public var name: String {
        switch self {
        case .apian: return "Apianstraße"
        case .fritz: return "Fritz-Meyer-Weg"
        case .johanneskirchen: return "Johanneskirchen Bahnhof"
        }
    }
    public var deepLink: URL { URL(string: "apianwiki://departures?stop=\(rawValue)")! }
    public static func from(url: URL) -> Stop? {
        guard url.scheme == "apianwiki", url.host == "departures",
              let value = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "stop" })?.value else { return nil }
        return Stop(rawValue: value)
    }
}

public struct Departure: Codable, Identifiable, Equatable, Sendable {
    public let line: String
    public let direction: String
    public let track: String
    public let timestamp: Date
    public let isLive: Bool
    public var id: String { "\(line)|\(direction)|\(track)|\(timestamp.timeIntervalSince1970)" }
    public init(line: String, direction: String, track: String = "", timestamp: Date, isLive: Bool) {
        self.line = line; self.direction = direction; self.track = track
        self.timestamp = timestamp; self.isLive = isLive
    }
}

public struct DepartureBoard: Codable, Sendable {
    public let stop: Stop
    public let fetchedAt: Date
    public let departures: [Departure]
    public let hasAlerts: Bool
    public init(stop: Stop, fetchedAt: Date, departures: [Departure], hasAlerts: Bool = false) {
        self.stop = stop; self.fetchedAt = fetchedAt; self.departures = departures; self.hasAlerts = hasAlerts
    }
    public func isStale(at now: Date) -> Bool { now.timeIntervalSince(fetchedAt) > 5 * 60 }
    public func isExpired(at now: Date) -> Bool {
        now.timeIntervalSince(fetchedAt) > 30 * 60 || now < fetchedAt.addingTimeInterval(-60)
    }
    public func upcoming(at now: Date) -> [Departure] {
        guard !isExpired(at: now) else { return [] }
        return departures.filter { $0.timestamp >= now.addingTimeInterval(-60) }
    }
}

public enum TransitError: Error { case invalidResponse, unavailable }

public enum TransitTime {
    public static let zone = TimeZone(identifier: "Europe/Berlin")!

    /// Convert MVV's service date and clocks to an instant, including a delayed trip across midnight.
    /// DST gaps and repeated/ambiguous clocks are rejected instead of guessing an hour.
    public static func timestamp(date: String, planned: String, live: String = "") -> Date? {
        guard date.count == 8, date.allSatisfy({ $0.isASCII && $0.isNumber }),
              let year = Int(date.prefix(4)), let month = Int(date.dropFirst(4).prefix(2)),
              let day = Int(date.suffix(2)), let plannedMinutes = clock(planned),
              let actualMinutes = clock(live.isEmpty ? planned : live) else { return nil }
        var utc = Calendar(identifier: .gregorian); utc.timeZone = TimeZone(secondsFromGMT: 0)!
        let parts = DateComponents(year: year, month: month, day: day)
        guard let midnight = utc.date(from: parts), utc.dateComponents([.year, .month, .day], from: midnight) == parts else { return nil }
        let delta = actualMinutes - plannedMinutes
        let dayShift = !live.isEmpty && delta < -720 ? 1 : (!live.isEmpty && delta > 720 ? -1 : 0)
        let wallTime = midnight.addingTimeInterval(Double(dayShift * 86400 + actualMinutes * 60))
        let candidates = [3600, 7200].compactMap { offset -> Date? in
            let instant = wallTime.addingTimeInterval(-Double(offset))
            return zone.secondsFromGMT(for: instant) == offset ? instant : nil
        }
        return candidates.count == 1 ? candidates[0] : nil
    }
    private static func clock(_ value: String) -> Int? {
        let parts = value.split(separator: ":", omittingEmptySubsequences: false)
        guard parts.count == 2, parts.allSatisfy({ $0.count == 2 && $0.allSatisfy { $0.isASCII && $0.isNumber } }),
              let hour = Int(parts[0]), let minute = Int(parts[1]), hour < 24, minute < 60 else { return nil }
        return hour * 60 + minute
    }
    public static func remaining(until date: Date, now: Date) -> String {
        let minutes = Int(ceil(date.timeIntervalSince(now) / 60))
        if minutes < 0 { return "Saat geçti" }
        if minutes == 0 { return "Şimdi" }
        if minutes < 60 { return "\(minutes) dk" }
        return "\(minutes / 60) sa" + (minutes % 60 == 0 ? "" : " \(minutes % 60) dk")
    }
    public static func clockLabel(_ date: Date) -> String {
        let formatter = DateFormatter(); formatter.locale = Locale(identifier: "tr_TR")
        formatter.timeZone = zone; formatter.dateFormat = "HH:mm"
        return formatter.string(from: date)
    }
}

public enum MVVParser {
    public static func board(data: Data, stop: Stop, fetchedAt: Date) throws -> DepartureBoard {
        guard let root = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              root["error"] as? String == "", let rows = root["departures"] as? [[String: Any]], rows.count <= 1000 else { throw TransitError.invalidResponse }
        var alerts = hasAlerts(root["notifications"])
        var parsed: [Departure] = []
        for row in rows {
            alerts = alerts || hasAlerts(row["notifications"])
            if row["cancelled"] as? Bool == true || row["canceled"] as? Bool == true { continue }
            guard let line = row["line"] as? [String: Any], let number = text(line["number"]),
                  let direction = text(row["direction"]), let date = row["departureDate"] as? String,
                  let planned = row["departurePlanned"] as? String,
                  let live = row["departureLive"] as? String,
                  let timestamp = TransitTime.timestamp(date: date, planned: planned, live: live) else { continue }
            parsed.append(Departure(line: number, direction: direction, track: text(row["track"]) ?? "", timestamp: timestamp, isLive: !live.isEmpty))
        }
        let nonCancelled = rows.filter { $0["cancelled"] as? Bool != true && $0["canceled"] as? Bool != true }
        if !nonCancelled.isEmpty && parsed.isEmpty { throw TransitError.invalidResponse }
        var seen = Set<String>()
        let departures = parsed.filter { seen.insert($0.id).inserted }.sorted { $0.timestamp < $1.timestamp }
        return DepartureBoard(stop: stop, fetchedAt: fetchedAt, departures: departures, hasAlerts: alerts)
    }
    public static func lineFilter(data: Data) throws -> String {
        guard let root = try JSONSerialization.jsonObject(with: data) as? [String: Any], root["error"] as? String == "",
              let lines = root["lines"] as? [[String: Any]], !lines.isEmpty, lines.count <= 100 else { throw TransitError.invalidResponse }
        let allowed = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()")
        let ids = try lines.map { line -> String in
            guard let value = text(line["stateless"]), let encoded = value.addingPercentEncoding(withAllowedCharacters: allowed) else { throw TransitError.invalidResponse }
            return "&line=" + encoded
        }
        return Data(ids.joined().utf8).base64EncodedString()
    }
    private static func text(_ value: Any?) -> String? {
        guard let value = value as? String, !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, value.count <= 500 else { return nil }
        return value
    }
    private static func hasAlerts(_ value: Any?) -> Bool {
        (value as? [[String: Any]] ?? []).contains { text($0["text"]) != nil }
    }
}

/// Adapter for the public endpoint used by MVV's official monitor, not a supported TRIAS API.
public actor MVVClient {
    public static let shared = MVVClient()
    private var filters: [Stop: (String, Date)] = [:]
    private var boards: [Stop: DepartureBoard] = [:]
    private let session: URLSession
    public init() {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 12; config.timeoutIntervalForResource = 25
        config.httpShouldSetCookies = false
        session = URLSession(configuration: config)
    }
    /// Let an explicit widget refresh bypass the short display cache. Rapid repeated taps still coalesce.
    public func invalidate(stop: Stop) {
        guard let board = boards[stop], Date().timeIntervalSince(board.fetchedAt) >= 5 else { return }
        boards[stop] = nil
    }
    public func fetch(stop: Stop) async throws -> DepartureBoard {
        let now = Date()
        if let board = boards[stop], now.timeIntervalSince(board.fetchedAt) < 45 { return board }
        do {
            let filter: String
            if let cached = filters[stop], now.timeIntervalSince(cached.1) < 86400 { filter = cached.0 }
            else {
                filter = try MVVParser.lineFilter(data: await request(action: "available_lines", stop: stop))
                filters[stop] = (filter, now)
            }
            let data = try await request(action: "get_departures", stop: stop, extra: [
                URLQueryItem(name: "requested_timestamp", value: String(Int(now.timeIntervalSince1970))),
                URLQueryItem(name: "lines", value: filter)
            ])
            let board = try MVVParser.board(data: data, stop: stop, fetchedAt: Date())
            boards[stop] = board
            return board
        } catch { filters[stop] = nil; throw error }
    }
    private func request(action: String, stop: Stop, extra: [URLQueryItem] = []) async throws -> Data {
        var url = URLComponents(string: "https://www.mvv-muenchen.de/")!
        url.queryItems = [URLQueryItem(name: "eID", value: "departuresFinder"), URLQueryItem(name: "action", value: action), URLQueryItem(name: "stop_id", value: stop.rawValue)] + extra
        // A literal '+' in base64 must not turn into a space in a query form parser.
        url.percentEncodedQuery = url.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        let (data, response) = try await session.data(from: url.url!)
        guard let http = response as? HTTPURLResponse, http.statusCode == 200, data.count <= 1_000_000 else { throw TransitError.unavailable }
        return data
    }
}
