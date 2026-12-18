---
---

Typing in the Studio chat stays fast however long the conversation gets. Each keystroke used to redraw every earlier reply, and each change card in it checked its rows against the deck again, so the box got slower with every card in the thread. A keystroke now redraws no earlier reply: at 40 turns with a card each, the main thread's script time per keystroke fell from 48 ms to 9 ms on a 4× slowed CPU, the same as on an empty chat. The `/` menu also stopped redrawing the whole chat panel a second time on every keystroke.
