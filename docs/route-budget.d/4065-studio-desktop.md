studio: +84
playground: +37
The desktop app (plan #4024, S2 + S3, allowance studio +1024, playground +128): the Studio's OpenRouter Connect reports the desktop sign-in result (StudioIsland +47), and the video overlay declines to mount a provider's player inside the app, where YouTube and Vimeo cannot play (video-overlay +37). Given back first: the overlay reads the app's marker itself instead of importing lib/host.js, which kept a 130-byte host chunk out of every route.
