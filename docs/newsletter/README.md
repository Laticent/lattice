# Newsletter archive

One Markdown file per email we have sent. The site lists them on <https://feybon.com/news/>, newest first, and gives
each one a page. To add one, after it is sent from Buttondown:

1. Save its text here as `YYYY-MM-DD-short-name.md`, with the day it was sent. That name becomes the address:
   `/news/YYYY-MM-DD-short-name/`.
2. Make the first line the subject, as `# Subject`. The first plain paragraph becomes the line under it in the list.
3. Open a pull request. The page appears with the next deploy.

The site never asks Buttondown for anything, so there is no API key to keep. Leave out anything personal: a greeting
with a name, an unsubscribe link, a tracking link.
