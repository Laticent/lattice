studio: +20
playground: +20

The frame scheduler (`_astro/anima-host-sel`, the shared chunk it lands in) arms a timer beside each animation
frame it waits on, so a queued preview render still commits when the browser pauses frames for a hidden or busy
page (RAF_BACKSTOP_MS, 250 ms). Before it, the preview kept its last slide for good when no frame came.
