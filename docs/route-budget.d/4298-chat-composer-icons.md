studio: +124
playground: +4
home: +4
components: +4
getting-started: +4

The chat box's button bar moved to the shared Button and Tip. The Studio's loading skeleton, in the boot chunk, now
draws the chat-mode button it lacked, so the bar does not shift when the chat loads, and declares the bar's
container query (+119 in panel-shells). The Button chunk exports `buttonVariants` to the attach button (+4 on every
route that loads it). Given back first: the classes only the live chat uses moved to the lazy `chat-bar.ts` (-51).
Measured locally with `measure-route-base.sh` against origin/main.
