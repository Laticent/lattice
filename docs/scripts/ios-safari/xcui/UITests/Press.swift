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
        // A gesture XCTest cannot synthesize is a recorded failure, not the end: the result line is still written.
        continueAfterFailure = true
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
        report("LT_STEP safari active")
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
        report("LT_STEP link found")
        // The owner's case: the slide pinch-zoomed (396% on the recording), centred on the link so it stays on screen.
        let zoom = Double(env["LT_ZOOM"] ?? "") ?? 1
        if zoom > 1 {
            // XCTest refuses to pinch an element too small for two fingers (the 63×12 pt link: "maximum possible scale
            // 1.00", run 51567812545), and walking every element to find a bigger one failed (run 51582264796). The
            // slide's frame is a web view of its own inside the page's, the slide's size: pinch that. The holder owns
            // the pinch (lib/preview-zoom.ts).
            let page = safari.webViews.firstMatch
            let slide = page.webViews.firstMatch
            let target = slide.exists && slide.frame.width >= 120 ? slide : page
            report("LT_PINCH_ON \(Int(target.frame.minX)),\(Int(target.frame.minY)),\(Int(target.frame.width)),\(Int(target.frame.height))")
            target.pinch(withScale: CGFloat(zoom), velocity: 1.5)
            sleep(1)
            report("LT_STEP pinched")
            // Then pan, as the owner did, so the link sits mid-screen: one finger drags the zoomed slide.
            let screen = safari.frame
            let lf = link.frame
            let dx = screen.midX - lf.midX
            let dy = screen.midY - lf.midY
            if abs(dx) > 20 || abs(dy) > 20 {
                let from = safari.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
                let to = from.withOffset(CGVector(dx: dx, dy: dy))
                from.press(forDuration: 0.05, thenDragTo: to)
                sleep(1)
                report("LT_STEP panned")
            }
        }
        let f = link.frame
        report("LT_LINK_FRAME \(Int(f.minX)),\(Int(f.minY)),\(Int(f.width)),\(Int(f.height))")
        let point = link.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5))
        point.press(forDuration: ms / 1000)
        report("LT_STEP held")
        let bubble = safari.staticTexts.matching(NSPredicate(format: "label == %@", tip)).firstMatch.waitForExistence(timeout: 2)
        let menu = ["Copy", "Look Up", "Translate", "Select All"].filter { name in
            safari.menuItems[name].exists || safari.buttons[name].exists
        }
        report("LT_RESULT link=found bubble=\(bubble) menu=\(menu.joined(separator: "|"))")
    }
}
