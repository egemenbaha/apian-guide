import AppIntents
import ApianTransit
import SwiftUI
import WidgetKit

enum WidgetStop: String, AppEnum {
    case apian, fritz, johanneskirchen
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Durak"
    static var caseDisplayRepresentations: [WidgetStop: DisplayRepresentation] = [
        .apian: "Apianstraße", .fritz: "Fritz-Meyer-Weg", .johanneskirchen: "Johanneskirchen Bahnhof"
    ]
    var stop: Stop {
        switch self { case .apian: return .apian; case .fritz: return .fritz; case .johanneskirchen: return .johanneskirchen }
    }
    init(stop: Stop) {
        switch stop { case .apian: self = .apian; case .fritz: self = .fritz; case .johanneskirchen: self = .johanneskirchen }
    }
}

struct StopConfiguration: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "Durak seç"
    static var description = IntentDescription("Ana ekranında hangi durağın seferleri görünsün?")
    @Parameter(title: "Durak", default: .apian) var stop: WidgetStop
}

struct RefreshDepartures: AppIntent {
    static var title: LocalizedStringResource = "Seferleri yenile"
    static var openAppWhenRun = false
    @Parameter(title: "Durak", default: .apian) var stop: WidgetStop
    init() {}
    init(stop: Stop) { self.stop = WidgetStop(stop: stop) }
    func perform() async throws -> some IntentResult {
        await MVVClient.shared.invalidate(stop: stop.stop)
        // WidgetKit reloads this widget's timeline after the intent returns.
        return .result()
    }
}

struct DepartureEntry: TimelineEntry {
    let date: Date
    let stop: Stop
    let board: DepartureBoard?
    var failed = false
    var preview = false
}

private enum BoardCache {
    static func url(stop: Stop) -> URL {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("departures-\(stop.rawValue.replacingOccurrences(of: ":", with: "-" )).json")
    }
    static func read(stop: Stop) -> DepartureBoard? {
        guard let data = try? Data(contentsOf: url(stop: stop)), let board = try? JSONDecoder().decode(DepartureBoard.self, from: data), board.stop == stop else { return nil }
        return board
    }
    static func write(_ board: DepartureBoard) {
        guard let data = try? JSONEncoder().encode(board) else { return }
        try? data.write(to: url(stop: board.stop), options: .atomic)
    }
}

struct Provider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> DepartureEntry { preview(stop: .apian) }
    func snapshot(for configuration: StopConfiguration, in context: Context) async -> DepartureEntry {
        if context.isPreview { return preview(stop: configuration.stop.stop) }
        return await load(stop: configuration.stop.stop)
    }
    func timeline(for configuration: StopConfiguration, in context: Context) async -> Timeline<DepartureEntry> {
        let entry = await load(stop: configuration.stop.stop)
        // Local entries retire old trips and mark stale data without another network request.
        var dates = Set([entry.date])
        for minutes in stride(from: 5, through: 35, by: 5) { dates.insert(entry.date.addingTimeInterval(Double(minutes * 60 + 1))) }
        if let board = entry.board {
            dates.insert(max(entry.date, board.fetchedAt.addingTimeInterval(301)))
            dates.insert(max(entry.date, board.fetchedAt.addingTimeInterval(1801)))
            for departure in board.departures where departure.timestamp > entry.date && departure.timestamp < entry.date.addingTimeInterval(1800) {
                dates.insert(departure.timestamp.addingTimeInterval(60))
            }
        }
        let entries = dates.sorted().map { DepartureEntry(date: $0, stop: entry.stop, board: entry.board, failed: entry.failed) }
        return Timeline(entries: entries, policy: .after(entry.date.addingTimeInterval(entry.failed ? 300 : 900)))
    }
    private func load(stop: Stop) async -> DepartureEntry {
        do {
            let board = try await MVVClient.shared.fetch(stop: stop)
            BoardCache.write(board)
            return DepartureEntry(date: .now, stop: stop, board: board)
        } catch { return DepartureEntry(date: .now, stop: stop, board: BoardCache.read(stop: stop), failed: true) }
    }
    private func preview(stop: Stop) -> DepartureEntry {
        let now = Date()
        let board = DepartureBoard(stop: stop, fetchedAt: now, departures: [
            Departure(line: "X205", direction: "Garching, Forschungszentrum", timestamp: now.addingTimeInterval(300), isLive: true),
            Departure(line: "188", direction: "Unterföhring (S)", timestamp: now.addingTimeInterval(900), isLive: false),
            Departure(line: "X205", direction: "Arabellapark", timestamp: now.addingTimeInterval(1200), isLive: false)
        ])
        return DepartureEntry(date: now, stop: stop, board: board, preview: true)
    }
}

struct DeparturesView: View {
    let entry: DepartureEntry
    @Environment(\.widgetFamily) private var family
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Image(systemName: "book.closed").foregroundStyle(.blue)
                Text(entry.stop.name).font(.caption.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.7)
                    .accessibilityIdentifier("widget.stop")
                Spacer(minLength: 0)
                Button(intent: RefreshDepartures(stop: entry.stop)) { Image(systemName: "arrow.clockwise").font(.caption) }
                    .buttonStyle(.plain).accessibilityLabel("Seferleri yenile").accessibilityIdentifier("widget.refresh")
            }
            if let board = entry.board, !board.isExpired(at: entry.date) {
                let rows = board.upcoming(at: entry.date)
                if rows.isEmpty { Text("Sefer görünmüyor. Yenileyebilirsin.").font(.caption).foregroundStyle(.secondary) }
                ForEach(Array(rows.prefix(family == .systemSmall ? 2 : 3).enumerated()), id: \.element.id) { index, departure in
                    departureRow(departure)
                    .accessibilityElement(children: .combine)
                    .accessibilityIdentifier("widget.departure.\(index)")
                }
                Spacer(minLength: 0)
                HStack(spacing: 4) {
                    Text(entry.preview ? "Önizleme" : "\(entry.failed ? "Bağlantı yok · " : board.isStale(at: entry.date) ? "Eski veri · " : "")\(TransitTime.clockLabel(board.fetchedAt))\(board.hasAlerts ? " · Uyarı var" : "")")
                        .font(.system(size: 9)).lineLimit(1).minimumScaleFactor(0.8).layoutPriority(1)
                        .accessibilityIdentifier("widget.updated")
                        .accessibilityLabel("Son güncelleme")
                        .accessibilityValue(entry.preview ? "Önizleme" : updatedLabel(board.fetchedAt))
                    Spacer(minLength: 0)
                    Text(family == .systemSmall ? "MVV" : "MVV / DEFAS").font(.system(size: 9)).lineLimit(1)
                }.foregroundStyle(.secondary)
            } else {
                Spacer(minLength: 0)
                Text(entry.board == nil ? "Seferleri görmek için yenile." : "Veri eskidi. Yenile.").font(.caption).foregroundStyle(.secondary)
                Spacer(minLength: 0)
                Text("Apian Wiki · MVV / DEFAS").font(.system(size: 9)).foregroundStyle(.secondary).lineLimit(1)
            }
        }
        .containerBackground(.background, for: .widget)
        .widgetURL(entry.stop.deepLink)
    }
    @ViewBuilder private func departureRow(_ departure: Departure) -> some View {
        if family == .systemSmall {
            VStack(alignment: .leading, spacing: 1) {
                HStack(spacing: 4) {
                    lineLabel(departure)
                    Spacer(minLength: 0)
                    countdown(departure)
                }
                Text(departure.direction).font(.system(size: 10)).lineLimit(1)
                departureTime(departure)
            }
        } else {
            HStack(spacing: 8) {
                lineLabel(departure).frame(minWidth: 34, alignment: .leading)
                VStack(alignment: .leading, spacing: 1) {
                    Text(departure.direction).font(.caption2).lineLimit(1)
                    departureTime(departure)
                }
                Spacer(minLength: 0)
                countdown(departure)
            }
        }
    }
    private func lineLabel(_ departure: Departure) -> some View {
        Text(departure.line).font(.caption.bold()).foregroundStyle(.blue).fixedSize(horizontal: true, vertical: false)
    }
    private func departureTime(_ departure: Departure) -> some View {
        Text("\(TransitTime.clockLabel(departure.timestamp)) · \(departure.isLive ? "tahmin" : "tarife")")
            .font(.system(size: 10)).foregroundStyle(.secondary).lineLimit(1)
    }
    @ViewBuilder private func countdown(_ departure: Departure) -> some View {
        if departure.timestamp > entry.date {
            Text(timerInterval: entry.date...departure.timestamp, countsDown: true, showsHours: true)
                .font(.caption.monospacedDigit().weight(.medium)).frame(width: 64, alignment: .trailing)
                .multilineTextAlignment(.trailing).minimumScaleFactor(0.8)
        } else { Text("Şimdi").font(.caption2) }
    }
    private func updatedLabel(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "tr_TR"); formatter.timeZone = TransitTime.zone
        formatter.dateFormat = "d MMMM HH:mm:ss"
        return formatter.string(from: date) + " · Münih saati"
    }
}

@main
struct DeparturesWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "ApianDepartures", intent: StopConfiguration.self, provider: Provider()) { DeparturesView(entry: $0) }
            .configurationDisplayName("Apian seferleri")
            .description("Apianstraße, Fritz-Meyer-Weg ve Johanneskirchen seferleri.")
            .supportedFamilies([.systemSmall, .systemMedium])
    }
}
