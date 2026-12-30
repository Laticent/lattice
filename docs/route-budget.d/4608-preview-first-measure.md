studio: +90
The preview holder's first measure now subtracts its padding, and the observer's first real size commits before paint, so the slide box lays out once at its settled width instead of at 40 px first (#4608).
Not given back: the immediate measure is what lets the phone lay out at 358 px straight away; dropping it to save these bytes would add a layout there.
