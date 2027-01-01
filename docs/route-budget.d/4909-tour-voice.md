studio: +256
playground: +16
The tour card and both "Show me" menus fetch the tours' clip lists when they open, so on a slow connection a tour's first line is spoken instead of shown in silence. Only the trigger is eager (`tours/use-warm-tours.ts` and one effect in the Studio shell); the voice module itself stays behind `import()`. Measured: 224 to 243 bytes in the Studio and 4 to 5 in the Playground. The compressed size moves by a few bytes with the hashes in the file names, so the numbers leave room for that.
