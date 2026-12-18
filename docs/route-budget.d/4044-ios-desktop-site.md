studio: +10
The Studio's eager iPhone check (`components/studio/ios-like.js`, StudioShell's undo prompt) now also reads `navigator.platform`, so an iPhone whose browser asks for the desktop site (Firefox for iOS sends a Mac user agent with platform `iPhone`) is still treated as an iPhone. One regex test, measured by CI at +10 bytes gzipped.
