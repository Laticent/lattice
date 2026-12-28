Not for merge. Scripts behind issue 4667: does photographing slides freeze a WebKit page?

- `run-ios.sh`: the check in Safari on an iPhone Simulator (a macOS runner). `ROUNDS=20` rounds per camera, alternated.
- `serve.mjs`: the page server and the watchdog. `reopen-linux.cjs`: opens it in Playwright's WebKit and saves stacks.
- `freeze-many.cjs`: the six-browser hunt (paths are the sandbox's).
- `b-main.js`: the camera at 2b990f84. `b-branch.js`: the camera at 9f8d521b (PR 4597).
