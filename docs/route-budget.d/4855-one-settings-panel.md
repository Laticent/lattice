studio: +2

The key of the settings panel's header counts down (`~settingsShows`), so it never equals the key of the slide's body next to
it. With equal keys, React left one more copy of the header standing at every reopening. Given back first: the first version
put a word in front of both keys, for 10 bytes. Measured by CI's route budget at b1e6dce: StudioIsland +2.
