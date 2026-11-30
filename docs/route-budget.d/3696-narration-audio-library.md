plan: https://github.com/Laticent/lattice/issues/3581#issuecomment-7280231899
allowance: studio +128 of 4096
studio: +128
Storage slice 2b (#3696) measured studio eagerJsGz at +64 B vs main: StudioIsland +43, panel-shells +13 (the Library's Audio kind) and asset-store +8. The narration seam, the boot move and the Audio shelf all load lazily; the 64 B left over is margin for CI's merge-ref measurement.
