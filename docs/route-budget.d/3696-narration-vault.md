plan: https://github.com/Laticent/lattice/issues/3581#issuecomment-7280231899
allowance: studio +64 of 4096
studio: +64
Storage slice 2b (#3696) measured studio eagerJsGz at +42 B vs main: StudioIsland +38, asset-store +8 and remote-ref -4, from the narration vault seam and the shared vault opener (docs/src/lib/vault/shared.ts). The seam and the boot move load lazily; the Library's Audio kind came out before merge (owner, 2026-11-30). The 22 B left over is margin for CI's merge-ref measurement.
