/**
 * Calco — rendered slides to office documents you can edit. A reader turns a laid-out slide
 * into text frames and hides that text for a clean background photo; writers turn the
 * result into an OpenDocument (.odp) or PowerPoint (.pptx) file with real text boxes, or a
 * picture-per-slide file when the text does not need to move. Plain boxes and rules can
 * come out of the picture too, as native shapes grouped with their text (shapes.ts).
 * Design: engineering/decisions/2026-10-06-calco-office-export-library.md.
 */

export type { CapturedSlide, CaptureHost, CaptureOptions, CropEncoding, Shot } from './capture.js';
export { captureOfficeSlides, cropPictures, describeBackground, logoKey, placePictures, readsPaintBehind, resolvePalette, splitError, toBase64 } from './capture.js';
export type { FaceUse, FontHost, FontMetrics, FontSkipReason } from './fonts.js';
export { embeddingAllowed, emojiSpans, faceFamilyName, faceFor, facesUsed, nearestFace, pinFeatures, prepareFonts, readFontMetrics, splitEmojiRuns, uniqueFaceNames } from './fonts.js';
export type { PlacedBox } from './layout.js';
export { applyTransform, dominantStyle, placeFrame, spacingMultiple } from './layout.js';
export type { ChromeRole, Layout, LayoutKind, MasterPlan } from './masters.js';
export { CHROME_ROLES, planMasters, withoutHoisted } from './masters.js';
export { buildOdp, ODP_MIMETYPE, odpPageSize, odpZipOptions, writeOdp, xmlEscape } from './odp.js';
export { imageExt, imageMime, isContinuousTone } from './picture.js';
export type { EmbeddingPlan } from './pptx.js';
export { buildPptx, PPTX_MIMETYPE, planEmbedding, pptxFaceName, pptxPageSize, pptxZipOptions, writePptx, xmlSafe } from './pptx.js';
export type { CalcoCssReader, CalcoSvgMatrix, ReadOptions, ReadResult, Refusal } from './reader.js';
export { readLinks, readSlide, restoreSlide, restoreSplit, splitKey, splitSlide } from './reader.js';
export { canEmbedAsEot, familyNameOf, renameFace, toEot } from './sfnt.js';
export type { Drawn, DrawnGroup, Insets, PathCmd, ShapeGeometry } from './shapes.js';
export { drawOrder, labelInsets, shapeGeometry } from './shapes.js';
export type { ColorSlot, DeckTheme } from './theme.js';
export { COLOR_SLOTS, luminance, readTheme } from './theme.js';
export type * from './types.js';
