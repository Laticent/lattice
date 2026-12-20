---
origin: 4402
priority: P1
recorded: 2026-12-20
area: website
severity: medium
swimlane: docs/src/components/ui/SKILL.md
deferred: large — about 300 call sites in about 60 files; the owner chose the kit only for #4402 (2026-12-20, event 4320319b)
source: https://github.com/Laticent/lattice/pull/4402#issuecomment-7891438467
---

# Sweep the Studio onto the kit's full reset, so the site loads `ui/tokens.css`

The ui kit's reset zeroes the browser's margin and padding on block text inside `.lx-ui`
(`docs/src/components/ui/tokens.css`). The site does not load it yet: Studio paragraphs and
fieldsets lean on the browser's spacing, and under the rule they tighten. The owner chose "Kit
only for now" on #4402 (2026-12-20, command center event `4320319b-730c-4598-99bc-debd2a6bf6de`),
with this sweep as the tracked follow-up so the gap does not linger.

## What moves today, measured

Production builds of `main` and of #4402 with the rule on, 1440px, every Studio rail panel and
every Settings section (#4402's census comment). Settings does not move: its own rule zeroes it.

| Elements | Where | Lost under the rule |
|---|---|---|
| `p.mt-1` setting descriptions | Slide and Deck inspectors: `SlideContext.tsx` (desc), `StudioShell.tsx`, `PresetPicker.tsx` | 11px below each |
| `fieldset` axis groups | Deck inspector: `StudioShell.tsx` `KEY_GROUP_AXES` | 2px side margins; 5.6 / 12 / 10px padding |
| inspector intro `p` | Deck and Slide inspector heads (`mb-2.5`, `mb-3`) | 11 to 11.5px above |
| intro and status `p` | Coach, Live, Library, Reader views | 10 to 13px above and below |

Those are the default states only. A static count finds 314 `p`, `h4`–`h6`, `figure`,
`blockquote`, `dl`, `dd`, `hr`, `fieldset` and `legend` elements in 84 files under `docs/src`
whose classes do not set both vertical margins (list below). Some sit inside Settings and do not
move; the component reference pages render Markdown prose inside `.lx-ui` and were not measured.

## Plan, ready to run

1. **Census, every state.** Extend #4402's census script (production build, `npm run build:e2e`
   then `preview:e2e`) to open every rail panel, every Settings section, the Coach with findings,
   a Mastro reply with lists, Live connected, the Library with items, the export and share
   dialogs, the component reference pages and the landing islands, at 1440, 820 and 390. Run it
   with and without `tokens.css` imported after `tailwind.css`; the diff is the work list.
2. **Make each spacing explicit, one surface per commit.** For each moved element, write the
   spacing it had as gap on its parent (preferred) or padding on itself, so it no longer depends on
   the browser. Never a margin: the kit banned them (owner, 2026-12-12).
3. **Flip the site.** Import `components/ui/tokens.css` after `tailwind.css`, delete the
   Settings-only rule in `tailwind.css`, and flip the second half of
   `docs/e2e/lx-ui-reset.spec.ts` (it pins the narrow rule on purpose, naming the owner's call).
4. **Prove nothing moved.** The census diff is empty, and 36+ shots match before and after (the
   #4402 method: box dumps are exact; pixels within the two-run noise floor).

done when — the site imports `ui/tokens.css`, the Settings-only rule is gone, and a full-state
census shows zero changed boxes between `main` before the sweep and after.
evidence — the census diff (empty) and the before/after shot set, on the PR.
verify — one checker reads the diff and the census output.

## Candidate files (static count, not every one moves)

```text
  41  components/studio/WorkspaceSheet.tsx
  18  components/studio/StudioShell.tsx
  14  components/studio/NarrationExportOptions.tsx
  12  components/studio/LensesPanel.tsx
   9  components/landing/sections.tsx
   9  components/studio/live/LivePanel.tsx
   8  components/studio/TtsSettings.tsx
   8  components/studio/Foundry.tsx
   8  components/studio/motion/MotionInspector.tsx
   8  components/studio/motion/MotionStudio.tsx
   6  components/studio/CrashReportSheet.tsx
   6  components/studio/MediaDetailDialog.tsx
   6  components/studio/FinishStudio.tsx
   6  components/studio/live/LiveLobby.tsx
   6  components/studio/MotionTargets.tsx
   5  components/studio/SlideContext.tsx
   5  components/studio/PluginKindPanel.tsx
   4  components/ErrorBoundary.tsx
   4  components/landing/HeroWalkthrough.tsx
   4  components/studio/AiModelSections.tsx
   4  components/studio/PluginsSettings.tsx
   4  components/studio/motion/MotionParts.tsx
   4  components/studio/motion/MotionReceipt.tsx
   4  components/studio/SlidePicker.tsx
   3  components/site/FeedbackSheet.tsx
   3  components/studio/MastroChat.tsx
   3  components/studio/IconPanel.tsx
   3  components/studio/ModelPicker.tsx
   3  components/studio/ImagePanel.tsx
   3  components/studio/AvatarPanel.tsx
   3  components/studio/ApiKeyPanel.tsx
   3  components/studio/PresentOverlay.tsx
   3  components/studio/WebpageOptionsPanel.tsx
   3  components/studio/code-record-editor.tsx
   3  components/studio/PillEditor.tsx
   3  components/studio/OnDeviceTier.tsx
   3  components/studio/BackupRestore.tsx
   3  components/studio/panel-shells.tsx
   3  components/studio/SlashMenu.tsx
   3  components/studio/DeletedList.tsx
   3  components/studio/ChatTraceDialog.tsx
   2  components/site/MetricDetail.tsx
   2  components/playground/DeckConfigPanel.tsx
   2  components/studio/PrintOptionsPanel.tsx
   2  components/studio/ChatAttach.tsx
   2  components/studio/TermsEditor.tsx
   2  components/studio/code-controls.tsx
   2  components/studio/TtsModelPicker.tsx
   2  components/studio/SlideComments.tsx
   2  components/studio/CodePackagesNotice.tsx
   2  components/studio/chrome-parts.tsx
   2  components/studio/motion/MotionStage.tsx
   2  components/studio/LayoutStudio.tsx
   2  components/studio/VoicePicker.tsx
   2  components/studio/AssetVersions.tsx
   2  components/studio/ChatCost.tsx
   2  components/studio/RawPanel.tsx
   2  lib/announce.tsx
   1  components/craft/CraftLab.tsx
   1  components/DeckPreview.tsx
   1  components/components-ref/ComponentIndexIsland.tsx
   1  components/components-ref/ComponentNavIsland.tsx
   1  components/site/FeedbackAttachLog.tsx
   1  components/playground/WalkBar.tsx
   1  components/playground/DeckSetupSheet.tsx
   1  components/studio/LatticeOptionsPanel.tsx
   1  components/studio/ReadArticle.tsx
   1  components/studio/ImageSetOptionsPanel.tsx
   1  components/studio/PhotoFormatDialog.tsx
   1  components/studio/coach/FindingCard.tsx
   1  components/studio/PresetPicker.tsx
   1  components/studio/PhotoPicker.tsx
   1  components/studio/ChatActivityRow.tsx
   1  components/studio/Library.tsx
   1  components/studio/IconGrid.tsx
   1  components/studio/ExportOptionsPanel.tsx
   1  components/studio/LinkPanel.tsx
   1  components/studio/SparkPanel.tsx
   1  components/studio/ViewportDebugOverlay.tsx
   1  components/studio/AccountChip.tsx
   1  components/studio/motion/MotionFrames.tsx
   1  components/studio/GeminiVoicePanel.tsx
   1  components/studio/WelcomeCard.tsx
   1  components/studio/MarpOptionsPanel.tsx```
