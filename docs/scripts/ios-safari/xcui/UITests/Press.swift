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
    func testHoldLink() throws {
        let env = ProcessInfo.processInfo.environment
        let label = env["LT_LINK"] ?? ""
        let tip = env["LT_TIP"] ?? ""
        let ms = Double(env["LT_MS"] ?? "") ?? 1500
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        safari.activate()
        let link = safari.links.matching(NSPredicate(format: "label == %@", label)).firstMatch
        // A phone shows one pane at a time: open the preview when the link is not on screen yet.
        if !link.waitForExistence(timeout: 60) {
            let preview = safari.buttons["Preview"].firstMatch
            if preview.exists { preview.tap() }
        }
        guard link.waitForExistence(timeout: 60) else {
            print("LT_RESULT link=missing")
            return
        }
        let f = link.frame
        print("LT_LINK_FRAME \(Int(f.minX)),\(Int(f.minY)),\(Int(f.width)),\(Int(f.height))")
        let point = link.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5))
        point.press(forDuration: ms / 1000)
        let bubble = safari.staticTexts.matching(NSPredicate(format: "label == %@", tip)).firstMatch.waitForExistence(timeout: 2)
        let menu = ["Copy", "Look Up", "Translate", "Select All"].filter { name in
            safari.menuItems[name].exists || safari.buttons[name].exists
        }
        print("LT_RESULT link=found bubble=\(bubble) menu=\(menu.joined(separator: "|"))")
    }
}
