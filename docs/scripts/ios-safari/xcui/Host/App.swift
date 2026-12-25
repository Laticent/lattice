import SwiftUI

// The UI-test bundle needs a host app; the presses go to Safari, not to this.
@main
struct HostApp: App {
    var body: some Scene { WindowGroup { Text("press host") } }
}
