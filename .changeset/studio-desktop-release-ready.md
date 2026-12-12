---
---

Lattice Studio for desktop now builds as a .deb, .rpm and AppImage on Linux, an installer and an MSI on Windows, and one universal .dmg on macOS, each carrying the version its release tag names.

On Windows the Save dialog now opens in front of the app instead of behind it. On macOS the menu bar now keeps only the app menu, Edit and Window, and on every OS the first window fits a smaller screen instead of opening partly off it. Every app build now rebuilds the Studio from the same checkout first, so an installer can no longer ship an older Studio than its source. The Windows build now carries the code that turns off WebView2's browser shortcuts (Ctrl+F, Ctrl+P, F5) and trims its right-click menu to the editing actions, as the Linux app does, and site pages with a content policy now allow the Windows app's save channel. Both compile for Windows; they first run on a Windows machine with the desktop CI (plan #4024, D3). A version script refuses a tag the installers cannot take (such as `-beta`) before a build starts; the release workflow (D4) will call it. Plan #4024, slice D1.
