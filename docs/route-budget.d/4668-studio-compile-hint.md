studio: +4200
playground: +1200
home: +640
components: +720
getting-started: +640
Each of the Studio's 178 startup files opens with a 29-byte line that asks Chromium to compile it whole, about 23 bytes per
file once compressed. Launches 2 to 5 reach the live slide 5.8 to 7.0% sooner for it on the phone profile
(engineering/decisions/2026-12-27-studio-repeat-launches.md). The other routes load some of the same files. The line cannot be
shared or shortened: Chromium reads it only at the top of each file. Each figure has about 70 bytes for how gzip drifts as
main moves.
