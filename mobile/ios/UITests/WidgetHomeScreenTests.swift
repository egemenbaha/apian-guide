import XCTest

/// These tests drive the real SpringBoard gallery and installed WidgetKit extension, not a recreated preview.
final class WidgetHomeScreenTests: XCTestCase {
    private let app = XCUIApplication(bundleIdentifier: "space.apianwiki.mobile")
    private let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    override func setUpWithError() throws {
        continueAfterFailure = false
        app.launch()
        XCTAssertTrue(app.navigationBars["Apian Wiki"].waitForExistence(timeout: 30))
        XCUIDevice.shared.press(.home)
        XCTAssertTrue(home.wait(for: .runningForeground, timeout: 15))
    }

    override func tearDownWithError() throws { capture("final-system-state") }

    func testHomeScreenWidget() throws {
        try addWidget()
        let stop = identified("widget.stop")
        XCTAssertTrue(stop.waitForExistence(timeout: 60), "The installed home-screen widget must expose its stop")
        let liveSnapshot = NSPredicate { _, _ in
            let current = self.identified("widget.updated")
            return current.exists && (current.value as? String ?? current.label).contains("Münih saati")
        }
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: liveSnapshot, object: nil)], timeout: 60), .completed, "The installed widget must leave its gallery preview")
        XCTAssertEqual(stop.label, "Apianstraße")
        XCTAssertTrue(identified("widget.departure.0").exists, "The widget must load actual departures")
        XCTAssertTrue(identified("widget.departure.1").exists)
        XCTAssertFalse(identified("widget.departure.2").exists, "The small widget contains two rows")
        capture("01-small-home-widget")

        let updated = identified("widget.updated")
        XCTAssertTrue(updated.waitForExistence(timeout: 10))
        let previousUpdate = updated.value as? String ?? updated.label
        // The production client coalesces taps within five seconds.
        Thread.sleep(forTimeInterval: 6)
        identified("widget.refresh").tap()
        XCTAssertTrue(home.wait(for: .runningForeground, timeout: 5), "Refresh must not open the containing app")
        let refreshCompleted = NSPredicate { _, _ in
            let current = self.identified("widget.updated")
            let timestamp = current.value as? String ?? current.label
            return current.exists && timestamp.contains("Münih saati") && timestamp != previousUpdate
        }
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: refreshCompleted, object: nil)], timeout: 60), .completed, "Refresh must advance the successful data timestamp")
        capture("02-refreshed-home-widget")

        try configure(stop: "Fritz-Meyer-Weg")
        capture("03-fritz-home-widget")
        try configure(stop: "Johanneskirchen Bahnhof")
        capture("04-johanneskirchen-home-widget")

        // Tapping the widget body should deep-link to the stop configured on this widget.
        identified("widget.stop").tap()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 15))
        let picker = app.descendants(matching: .any).matching(identifier: "app.stop").firstMatch
        XCTAssertTrue(picker.waitForExistence(timeout: 15))
        XCTAssertTrue((picker.value as? String ?? picker.label).contains("Johanneskirchen"))
        capture("05-widget-opened-selected-stop")
        XCUIDevice.shared.press(.home)
        XCTAssertTrue(home.wait(for: .runningForeground, timeout: 15))
        capture("06-home-widget-after-app-return")

        try addWidget(medium: true)
        let bothStopsLoaded = NSPredicate { _, _ in
            let stops = self.home.descendants(matching: .any).matching(identifier: "widget.stop").allElementsBoundByIndex.map(\.label)
            return stops.contains("Apianstraße") && stops.contains("Johanneskirchen Bahnhof")
        }
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: bothStopsLoaded, object: nil)], timeout: 60), .completed)
        XCTAssertTrue(identified("widget.departure.2").waitForExistence(timeout: 60), "The medium widget must show a third departure")
        let configuredStops = home.descendants(matching: .any).matching(identifier: "widget.stop").allElementsBoundByIndex.map(\.label)
        XCTAssertTrue(configuredStops.contains("Apianstraße"))
        XCTAssertTrue(configuredStops.contains("Johanneskirchen Bahnhof"), "Adding another widget must preserve the first widget's stop")
        capture("07-small-and-medium-home-widgets")
    }

    private func addWidget(medium: Bool = false) throws {
        // Home returns to page one. Use the less crowded second page and its empty
        // strip above Search; fresh installs may not have a hittable app icon yet.
        XCUIDevice.shared.press(.home)
        home.swipeLeft()
        let secondPage = NSPredicate { _, _ in
            (self.home.pageIndicators["Page control"].value as? String ?? "").hasPrefix("Page 2")
        }
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: secondPage, object: nil)], timeout: 15), .completed)
        home.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.78)).press(forDuration: 1.5)
        XCTAssertTrue(home.buttons["Edit"].waitForExistence(timeout: 15))
        capture("gallery-01-edit-mode")
        home.buttons["Edit"].tap()
        capture("gallery-02-edit-menu")
        try tap(label: "Add Widget")
        let search = home.searchFields["Search Widgets"]
        XCTAssertTrue(search.waitForExistence(timeout: 15))
        search.tap(); search.typeText("Apian")
        capture("gallery-03-search")
        try tap(label: "Apian Wiki")
        capture("gallery-04-size-selection")
        if medium {
            // The gallery's preview area pages horizontally between the supported sizes.
            let start = home.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.6))
            let end = home.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.6))
            start.press(forDuration: 0.1, thenDragTo: end)
            XCTAssertTrue(home.pageIndicators.matching(NSPredicate(format: "value == %@", "page 2 of 2")).firstMatch.waitForExistence(timeout: 10))
            capture("gallery-medium-size")
        }
        try tap(label: "Add Widget")
        if home.buttons["Done"].waitForExistence(timeout: 10) { home.buttons["Done"].tap() }
        capture("gallery-05-added")
    }

    private func configure(stop name: String) throws {
        let currentStop = identified("widget.stop").label
        identified("widget.stop").press(forDuration: 1.5)
        capture("configuration-\(name)-menu")
        try tap(label: "Edit Widget")
        // The system loads App Intent configuration UI lazily on a fresh simulator.
        let selector = home.buttons[currentStop].firstMatch
        XCTAssertTrue(selector.waitForExistence(timeout: 60), "The system stop selector must finish loading")
        capture("configuration-\(name)-card")
        selector.tap()
        capture("configuration-\(name)-options")
        try tap(label: name)
        // Dismiss the configuration card by tapping the Home Screen outside it.
        home.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.85)).tap()
        let changed = NSPredicate { _, _ in
            let current = self.identified("widget.stop")
            return current.exists && current.label == name
        }
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: changed, object: nil)], timeout: 60), .completed, "Widget stop must change to \(name)")
        XCTAssertTrue(identified("widget.departure.0").waitForExistence(timeout: 60))
    }

    private func identified(_ id: String) -> XCUIElement { home.descendants(matching: .any).matching(identifier: id).firstMatch }

    private func tap(label: String) throws {
        let pattern = "\\s*" + NSRegularExpression.escapedPattern(for: label) + "\\s*"
        let query = home.descendants(matching: .any).matching(NSPredicate(format: "label MATCHES %@", pattern))
        let visible = NSPredicate { _, _ in query.allElementsBoundByIndex.contains { $0.isHittable } }
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: visible, object: nil)], timeout: 15), .completed, "Missing system control: \(label)\n\(home.debugDescription)")
        try XCTUnwrap(query.allElementsBoundByIndex.first { $0.isHittable }).tap()
    }

    private func capture(_ name: String) {
        let screenshot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        screenshot.name = name; screenshot.lifetime = .keepAlways; add(screenshot)
        let hierarchy = home.debugDescription
        let foregroundApp = app.state == .runningForeground ? "\nAPP\n\(app.debugDescription)" : ""
        let tree = XCTAttachment(string: "SPRINGBOARD\n\(hierarchy)\(foregroundApp)")
        tree.name = name + "-accessibility"; tree.lifetime = .keepAlways; add(tree)
        print("WIDGET-CHECKPOINT: \(name)\n\(hierarchy)")
    }
}
