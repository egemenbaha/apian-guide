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
        XCTAssertEqual(stop.label, "Apianstraße")
        XCTAssertTrue(identified("widget.departure.0").waitForExistence(timeout: 60), "The widget must load actual departures")
        XCTAssertTrue(identified("widget.departure.1").exists)
        XCTAssertFalse(identified("widget.departure.2").exists, "The small widget contains two rows")
        let liveSnapshot = NSPredicate { _, _ in
            let current = self.identified("widget.updated")
            return current.exists && (current.value as? String ?? current.label).contains("Münih saati")
        }
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: liveSnapshot, object: nil)], timeout: 60), .completed, "The installed widget must leave its gallery preview")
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
            return current.exists && (current.value as? String ?? current.label) != previousUpdate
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
    }

    private func addWidget() throws {
        // New simulator installs can land on the second Home Screen page.
        var icon = home.icons.matching(identifier: "Apian Wiki").firstMatch
        for _ in 0..<3 where !icon.isHittable { home.swipeLeft(); icon = home.icons.matching(identifier: "Apian Wiki").firstMatch }
        XCTAssertTrue(icon.waitForExistence(timeout: 15))
        icon.press(forDuration: 1.5)
        capture("gallery-01-app-menu")
        try tap(label: "Edit Home Screen")
        if home.buttons["Edit"].waitForExistence(timeout: 5) { home.buttons["Edit"].tap() }
        capture("gallery-02-edit-menu")
        try tap(label: "Add Widget")
        let search = home.searchFields["Search Widgets"]
        XCTAssertTrue(search.waitForExistence(timeout: 15))
        search.tap(); search.typeText("Apian")
        capture("gallery-03-search")
        try tap(label: "Apian Wiki")
        capture("gallery-04-size-selection")
        try tap(label: "Add Widget")
        if home.buttons["Done"].waitForExistence(timeout: 10) { home.buttons["Done"].tap() }
        capture("gallery-05-added")
    }

    private func configure(stop name: String) throws {
        identified("widget.stop").press(forDuration: 1.5)
        capture("configuration-\(name)-menu")
        try tap(label: "Edit Widget")
        capture("configuration-\(name)-card")
        try tap(label: "Durak")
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
        let query = home.descendants(matching: .any).matching(NSPredicate(format: "label == %@", label))
        let visible = NSPredicate { _, _ in query.allElementsBoundByIndex.contains { $0.isHittable } }
        XCTAssertEqual(XCTWaiter.wait(for: [XCTNSPredicateExpectation(predicate: visible, object: nil)], timeout: 15), .completed, "Missing system control: \(label)\n\(home.debugDescription)")
        try XCTUnwrap(query.allElementsBoundByIndex.first { $0.isHittable }).tap()
    }

    private func capture(_ name: String) {
        let screenshot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        screenshot.name = name; screenshot.lifetime = .keepAlways; add(screenshot)
        let tree = XCTAttachment(string: "SPRINGBOARD\n\(home.debugDescription)\nAPP\n\(app.debugDescription)")
        tree.name = name + "-accessibility"; tree.lifetime = .keepAlways; add(tree)
        print("WIDGET-CHECKPOINT: \(name)\n\(home.debugDescription)")
    }
}
