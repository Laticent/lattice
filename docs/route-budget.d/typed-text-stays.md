studio: +480

What a person types in Source stays when text from elsewhere comes at the same moment (#4916). The shell keeps the text its
editor doesn't show yet and places the typing in it, and reads what waits before every press outside the typing: both act on
the first keystroke and the first press, so they can't load later. Measured by CI at 5bd49ac24 (418), plus some bytes for two
letters typed while another deck opens. CodeMirror itself stays out of the start-up bundle.
