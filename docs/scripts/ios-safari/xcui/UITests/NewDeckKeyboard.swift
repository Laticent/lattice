import XCTest

// One real tap in Safari, then whether iOS put its keyboard on the screen (new-deck-keyboard.mjs, #4742). ND_LABEL is
// the button or the text to tap; ND_ITEM, when set, is the menu item to tap next. ND_TURN is `upright` or `sideways`.
// ND_TYPE is typed through the keyboard once it is up. Each result is an `ND key=value` line in ND_OUT, a host path the
// Simulator can write.
final class NewDeckKeyboard: XCTestCase {
    let env = ProcessInfo.processInfo.environment

    func report(_ line: String) {
        print("ND \(line)")
        guard let out = env["ND_OUT"], let data = "ND \(line)\n".data(using: .utf8) else { return }
        if let h = FileHandle(forWritingAtPath: out) {
            h.seekToEndOfFile()
            h.write(data)
            h.closeFile()
        } else {
            FileManager.default.createFile(atPath: out, contents: data)
        }
    }

    func testNewDeckKeyboard() throws {
        continueAfterFailure = true
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        // XCTest's own app, a black screen, can stay in front of Safari, and then every tap lands on it (run 52592965453).
        safari.activate()
        if !safari.wait(for: .runningForeground, timeout: 15) { safari.activate() }
        report("front=\(safari.wait(for: .runningForeground, timeout: 15))")
        // Safari's own first-run tip can sit over the page.
        for name in ["Close", "Dismiss"] {
            let close = safari.buttons[name].firstMatch
            if close.exists && close.isHittable { close.tap() }
        }
        let sideways = env["ND_TURN"] == "sideways"
        XCUIDevice.shared.orientation = sideways ? .landscapeLeft : .portrait
        let turned = NSPredicate { _, _ in
            let f = safari.windows.firstMatch.frame
            return sideways ? f.width > f.height : f.height > f.width
        }
        let turn = XCTNSPredicateExpectation(predicate: turned, object: nil)
        let didTurn = XCTWaiter.wait(for: [turn], timeout: 20) == .completed
        report("turned=\(didTurn)")

        // A keyboard left up by the case before would pass for this one's.
        let keyboard = safari.keyboards.firstMatch
        let gone = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in !keyboard.exists }, object: nil)
        report("before=\(XCTWaiter.wait(for: [gone], timeout: 5) != .completed)")

        let label = env["ND_LABEL"] ?? ""
        let item = env["ND_ITEM"] ?? ""
        var tapped = tap(safari, label)
        if tapped && !item.isEmpty { tapped = tap(safari, item) }
        report("tapped=\(tapped)")

        // Long enough for a focus two seconds after the tap, so the second control can show a keyboard if iOS gives one.
        let up = keyboard.waitForExistence(timeout: 12)
        report("keyboard=\(up)")
        if up {
            let f = keyboard.frame
            report("frame=\(Int(f.minX)),\(Int(f.minY)),\(Int(f.width)),\(Int(f.height))")
        }
        if let shot = env["ND_SHOT"] {
            try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: shot))
        }
        if up { safari.typeText(env["ND_TYPE"] ?? "") }
        // Leave the phone upright: a page opened while it is sideways stayed behind the tab in front (run 52492040344).
        XCUIDevice.shared.orientation = .portrait
        report("done=true")
    }

    // A menu item can reach the accessibility tree as a button, a menu item or plain text, so any kind of element counts.
    func tap(_ safari: XCUIApplication, _ label: String) -> Bool {
        let el = safari.webViews.descendants(matching: .any).matching(NSPredicate(format: "label == %@", label)).firstMatch
        // On the screen is enough, not `isHittable`: the waiting slide's words pass their touches to the pane behind them.
        guard el.waitForExistence(timeout: 30), safari.windows.firstMatch.frame.intersects(el.frame) else {
            report("missing=\(label)")
            return false
        }
        // A tap at the element's middle, sent as a touch: `tap()` on an element first scrolls the page to it.
        el.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        return true
    }
}
