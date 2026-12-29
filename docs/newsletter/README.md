# Newsletter archive

One Markdown file per email we have sent. <https://feybon.com/news/> features the newest one and lists the rest under
"Past newsletters", newest first. Each email gets its own page. With no file here, neither part shows.

To add one, after it is sent from Buttondown:

1. Save its text here as `YYYY-MM-DD-short-name.md`, with the day it was sent. That name becomes the address:
   `/news/YYYY-MM-DD-short-name/`.
2. From `docs/`, run `npm run build`, then `npm run routes:record`. The build stops at the new address until the second
   command adds it to the list of pages we never lose; commit that list too.
3. Open a pull request. The page appears with the next deploy.

What the file needs:

- **A title.** The first line is the email's subject, as `# Subject`.
- **A summary.** The first plain paragraph under it. It shows beside the title on the newsletter page.
- **Pictures, if it has any.** Save each one in `assets/` here and show it as `![What it shows](assets/name.webp)`. The
  first one shows beside the newest email.
- **At least 200 characters in all.** The build refuses a page with less on it.
- **Nothing personal.** Leave out a greeting with a name, an unsubscribe link and a tracking link.

A file with no date in its name, no summary, or a picture that is not in `assets/` stops the build and says why. The
site never asks Buttondown for anything, so there is no API key to keep.
