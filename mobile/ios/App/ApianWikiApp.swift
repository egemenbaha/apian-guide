import SwiftUI
import WidgetKit
import ApianTransit

@main
struct ApianWikiApp: App {
    var body: some Scene { WindowGroup { DeparturesScreen() } }
}

struct DeparturesScreen: View {
    @State private var stop: Stop = .apian
    @State private var board: DepartureBoard?
    @State private var loading = false
    @State private var failed = false
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Picker("Durak", selection: $stop) {
                        ForEach(Stop.allCases) { Text($0.name).tag($0) }
                    }.pickerStyle(.menu)
                        .accessibilityIdentifier("app.stop")
                        .accessibilityValue(stop.name)
                }
                Section("Yakındaki seferler") {
                    if loading && board == nil { ProgressView("Seferler yükleniyor…") }
                    if failed { Text("Bağlantı kurulamadı. Yeniden deneyebilirsin.").foregroundStyle(.secondary) }
                    TimelineView(.periodic(from: .now, by: 15)) { context in
                        if let board {
                            let upcoming = board.upcoming(at: context.date)
                            if board.isExpired(at: context.date) { Text("Veri eskidi. Seferleri yenile.") }
                            else if upcoming.isEmpty { Text("Şu an listelenecek sefer yok. MVV’den de kontrol edebilirsin.") }
                            ForEach(upcoming.prefix(12)) { departure in
                                HStack(alignment: .top, spacing: 12) {
                                    Text(departure.line).font(.headline).frame(minWidth: 42)
                                    VStack(alignment: .leading, spacing: 4) {
                                        Text(departure.direction)
                                        Text("\(TransitTime.clockLabel(departure.timestamp)) · \(departure.isLive ? "Son tahmin" : "Tarife")\(departure.track.isEmpty ? "" : " · Peron " + departure.track)")
                                            .font(.caption).foregroundStyle(.secondary)
                                    }
                                    Spacer(minLength: 4)
                                    Text(TransitTime.remaining(until: departure.timestamp, now: context.date))
                                        .font(.subheadline.monospacedDigit()).foregroundStyle(.blue)
                                }.padding(.vertical, 6)
                            }
                            Text("Son güncelleme \(TransitTime.clockLabel(board.fetchedAt)) · Münih saati\(board.isStale(at: context.date) ? " · Eski veri" : "")")
                                .font(.caption).foregroundStyle(.secondary)
                            if board.hasAlerts { Text("Sefer uyarıları var. Ayrıntıları MVV’de kontrol et.").font(.caption) }
                        }
                    }
                }
                Section("Ana ekranına ekle") {
                    Text("Ana ekranda boş bir yere basılı tut → Düzenle / Widget Ekle → Apian Wiki. Küçük veya orta boyu seç.")
                    Text("Durağı değiştirmek için widget’a basılı tutup Widget’ı Düzenle’yi aç. Yenile düğmesi yeni sefer verisi ister.")
                    Text("Sayaç çalışırken gecikme bilgisi kendiliğinden yenilenmiş olmaz. Arka plandaki yenileme sıklığını iPhone belirler.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                Section {
                    Link("Apian Wiki’yi aç", destination: URL(string: "https://apianwiki.space/")!)
                    Link("MVV · seferler ve uyarılar", destination: URL(string: "https://efa.mvv-muenchen.de/")!)
                    Text("Veri: MVV · DEFAS Bayern. Bağımsız bir Apian Wiki uygulamasıdır. Konum izni veya hesap gerekmez; durak isteği doğrudan MVV’ye gider.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
            .navigationTitle("Apian Wiki")
            .toolbar { Button { Task { await refresh() } } label: { Image(systemName: "arrow.clockwise") }.accessibilityLabel("Seferleri yenile").disabled(loading) }
            .refreshable { await refresh() }
            .task(id: stop) { board = nil; await refresh() }
            .onChange(of: scenePhase) { _, phase in if phase == .active { Task { await refresh() } } }
            .onOpenURL { url in if let selected = Stop.from(url: url) { stop = selected } }
        }.tint(.blue)
    }
    @MainActor private func refresh() async {
        let requestedStop = stop
        loading = true; failed = false
        do {
            let result = try await MVVClient.shared.fetch(stop: requestedStop)
            guard !Task.isCancelled, stop == requestedStop else { return }
            board = result
            WidgetCenter.shared.reloadTimelines(ofKind: "ApianDepartures")
        } catch { if stop == requestedStop && !Task.isCancelled { failed = true } }
        if stop == requestedStop { loading = false }
    }
}
