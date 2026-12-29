studio: +259

A press on Present made while the Studio loads is kept, and the app opens Present for it (#4778). The app's side has to be
in the startup code: it reads the kept press when it takes over from the loading screen, and waits for the deck's own text.
