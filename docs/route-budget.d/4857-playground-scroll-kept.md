playground: +260
The Playground now tells a key that scrolls the preview from one that does not (docs/src/lib/native-scroll-key.ts, about 240 bytes), so a scroll made while the page is still placing the deck stays where the reader put it. It has to know at the first key press, so it cannot load later.
