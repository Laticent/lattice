studio: +8
The chat header asks whether the chosen model is retired before it shows a figure, so the chat imports one more small file (lib/model-retired.js). The file loads with the chat, not at startup; only the startup list of files to load grew, by 1 byte in CI. 8 leaves room for how that list compresses.
