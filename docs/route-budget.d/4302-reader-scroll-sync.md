studio: +2300
playground: +20

A reader's scroll of Source or Compose now moves the Studio preview (#4302). The Studio's editors ship the reading-line
kernel (`fuoco/read.ts`), the follow glue that reports the slide at the line to the Fuoco hub (`reading-follow.ts`), and
the reader-intent watcher (`reader-intent.ts`), which tells a reader's scroll from the app's own. The intent rule is
QuickScroll's, moved rather than copied, so its bytes are not counted twice. The Playground grows by 11 bytes because it
shares the QuickScroll control, which now imports the moved rule. Measured by CI's route-budget check on 10999aa
(studio +2281, playground +11); the declared numbers leave a little room for the rename that followed.
