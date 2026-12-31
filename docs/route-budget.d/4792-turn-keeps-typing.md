studio: +1076
playground: +27
home: +3
components: +3
getting-started: +3

A phone turned while someone types keeps every letter. The code that keeps the editor in place, sends the keyboard away and
brings it back has to be there before the first turn, so it ships with the Studio and not in a lazy chunk. A second layout for
the phone went in the same change. The few bytes elsewhere are in the shared panel code. Measured by CI's route budget at c915b678: a note
typed during a turn is saved too, and a screen reader is given the text behind the slide once.
