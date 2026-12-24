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
