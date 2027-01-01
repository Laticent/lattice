studio: +243
playground: +4
The tour card and both "Show me" menus fetch the tours' clip lists when they open, so on a slow connection a tour's first line is spoken instead of shown in silence. Only the trigger is eager (`tours/use-warm-tours.ts` and one effect in the Studio shell); the voice module itself stays behind `import()`.
