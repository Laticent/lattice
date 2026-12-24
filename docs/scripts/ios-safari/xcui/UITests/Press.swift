import XCTest

// One press on Safari at a screen point, in points: LT_X, LT_Y, held LT_MS milliseconds. run.mjs passes them as
// TEST_RUNNER_LT_* so xcodebuild hands them to this process.
final class Press: XCTestCase {
    func testPress() throws {
        let env = ProcessInfo.processInfo.environment
        let x = Double(env["LT_X"] ?? "") ?? 0
        let y = Double(env["LT_Y"] ?? "") ?? 0
        let ms = Double(env["LT_MS"] ?? "") ?? 60
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        safari.activate()
        let origin = safari.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0))
        origin.withOffset(CGVector(dx: x, dy: y)).press(forDuration: ms / 1000)
    }
}

// A real press-and-hold on a link by its text (LT_LINK), held LT_MS, then what iOS shows: the page's address bubble
// (LT_TIP, a static text in the page's tree) and the edit menu a selection raises (Copy / Look Up). Printed as one
// `LT_RESULT` line for run.mjs. The link sits in a frame that ignores the pointer, so the touch lands on the page's
// holder at the link's point, as a finger's does.
final class HoldLink: XCTestCase {
    // xcodebuild may not echo a UI test's prints, so each line also goes to LT_OUT, a host path the Simulator can write.
    func report(_ line: String) {
        print(line)
        if let out = ProcessInfo.processInfo.environment["LT_OUT"], let data = (line + "\n").data(using: .utf8) {
            if let h = FileHandle(forWritingAtPath: out) { h.seekToEndOfFile(); h.write(data); h.closeFile() }
            else { FileManager.default.createFile(atPath: out, contents: data) }
        }
    }

    func testHoldLink() throws {
        let env = ProcessInfo.processInfo.environment
        let label = env["LT_LINK"] ?? ""
        let tip = env["LT_TIP"] ?? ""
        let ms = Double(env["LT_MS"] ?? "") ?? 1500
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        safari.activate()
        // Safari's own first-run tip ("View Bookmarks, Share Menu, and Open Tabs") can sit over the page.
        for name in ["Close", "Dismiss"] {
            let close = safari.buttons[name].firstMatch
            if close.exists && close.isHittable { close.tap() }
        }
        let link = safari.links.matching(NSPredicate(format: "label == %@", label)).firstMatch
        // A phone shows one pane at a time: open the preview when the link is not on screen yet.
        if !link.waitForExistence(timeout: 60) {
            let preview = safari.buttons["Preview"].firstMatch
            if preview.exists { preview.tap() }
        }
        guard link.waitForExistence(timeout: 60) else {
            report("LT_RESULT link=missing")
            return
        }
        // The owner's case: the slide pinch-zoomed (396% on the recording), centred on the link so it stays on screen.
        let zoom = Double(env["LT_ZOOM"] ?? "") ?? 1
        if zoom > 1 {
            // XCTest refuses to pinch an element too small to hold two fingers ("maximum possible scale 1.00" on the
            // 63×12 pt link, run 51567812545), so pinch the smallest element at least 200×120 pt that holds the link:
            // the slide or the preview pane, whose holder owns the pinch (lib/preview-zoom.ts).
            let c = CGPoint(x: link.frame.midX, y: link.frame.midY)
            var best: XCUIElement? = nil
            var area = CGFloat.greatestFiniteMagnitude
            for el in safari.webViews.firstMatch.descendants(matching: .any).allElementsBoundByIndex.prefix(400) {
                let f = el.frame
                if f.contains(c) && f.width >= 200 && f.height >= 120 && f.width * f.height < area {
                    best = el
                    area = f.width * f.height
                }
            }
            let target = best ?? safari.webViews.firstMatch
            report("LT_PINCH_ON \(Int(target.frame.minX)),\(Int(target.frame.minY)),\(Int(target.frame.width)),\(Int(target.frame.height))")
            target.pinch(withScale: CGFloat(zoom), velocity: 1.5)
            sleep(1)
        }
        let f = link.frame
        report("LT_LINK_FRAME \(Int(f.minX)),\(Int(f.minY)),\(Int(f.width)),\(Int(f.height))")
        let point = link.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5))
        point.press(forDuration: ms / 1000)
        let bubble = safari.staticTexts.matching(NSPredicate(format: "label == %@", tip)).firstMatch.waitForExistence(timeout: 2)
        let menu = ["Copy", "Look Up", "Translate", "Select All"].filter { name in
            safari.menuItems[name].exists || safari.buttons[name].exists
        }
        report("LT_RESULT link=found bubble=\(bubble) menu=\(menu.joined(separator: "|"))")
    }
}
