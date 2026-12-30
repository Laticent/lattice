playground: +130
The CSS reader that the export and the sanitizers share now works out which declaration an address sits in only for a
rule that holds one. Doing it for every rule froze an export for 50 to 130 ms longer on its first slide. It comes to about
70 bytes gzipped, plus 60 for how gzip drifts as main moves. Given back first: the tracker was written shorter, from 146
bytes to 78 in the file on its own. A shorter form that read with one regular expression was dropped: it saved 33 bytes
and is harder to check in code the sanitizers rely on.
