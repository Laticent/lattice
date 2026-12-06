studio: +26
playground: +26

The frame scheduler (`_astro/frame-scheduler`) arms a timer beside each animation
frame it waits on, so a queued preview render still commits when the browser pauses frames for a hidden or busy
page (RAF_BACKSTOP_MS, 250 ms). Before it, the preview kept its last slide for good when no frame came. When it fires, it
tells the preview's opt-in trace (#3897) `backstop:fired`.
