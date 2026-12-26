studio: +96
Present's loading cover took a tap as a cancel, so a second tap on a slow phone canceled the open (#4561). The cover is now a status label plus a small Cancel button, and while it shows, Tab goes to Cancel instead of the hidden Studio behind it. The 96 bytes are that markup and the Tab branch in the existing loading-only key listener; nothing new is imported.
