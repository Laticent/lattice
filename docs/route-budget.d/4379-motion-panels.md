studio: +145
playground: +134
home: +124
components: +124
getting-started: +124

The motion contract's PR 2 (#4379) makes sheets turn around mid-slide and gives every phone bottom sheet swipe-to-dismiss. The owner accepted these bytes (command center event 01fcc84c, option a). They are the hook that loads the swipe gesture the first time a phone sheet opens (`ui/swipe-dismiss-hook.ts`, in the shared persistent-surface chunk), plus a slightly longer `NO_ENTER` string in `ui/panel.tsx`, partly offset by the overlay classes this PR moved into CSS. Given back first: the PR measured +1.2 KB with the gesture eager and the motion in class strings; the gesture now loads on first use, and the shared surfaces' motion is one block in `styles/tailwind.css`. Measured by CI's check-route-budget on 8e4b7357.
