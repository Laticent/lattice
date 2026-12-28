#!/usr/bin/env python3
"""Failing arms for the new unit tests (#34): change ONE source line, run the tests that should
catch it, put the file back, and check it is byte-identical to before."""
import hashlib, subprocess, sys, os, re, time
ROOT='/home/user/feybon-s2/docs'
OUT='/tmp/claude-0/s/295132634508/scratchpad/s2/umut'
L='src/components/landing/'
T_DEMO=L+'DesignDemo.test.tsx'; T_SLIDES=L+'design-slides.test.ts'; T_DEFS=L+'bake-defs.test.ts'; T_CEIL='scripts/lib/bake-ceiling.test.mjs'
T_INERT='scripts/lib/bake-inert.test.mjs'; INERT='scripts/lib/bake-inert.mjs'
T_GLYPH='src/styles/masked-icons.test.ts'
M=[
 ('u1-inert', L+'DesignDemo.tsx', "inert={s.id !== on}", "inert={false}", [T_DEMO], 'shows one slide, keeps the other two from assistive tech'),
 ('u2-not-ready', L+'DesignDemo.tsx', "frame.setAttribute('data-ready', '');", "", [T_DEMO], 'marks the frame ready'),
 ('u3-ready-stays', L+'DesignDemo.tsx', "\t\t\tframe.removeAttribute('data-ready');\n", "", [T_DEMO], 'leaves the frame as the page rendered it'),
 ('u4-expand-first', L+'DesignDemo.tsx', "SLIDES.find((x) => x.id === shown.current) ?? SLIDES[0]", "SLIDES[0]", [T_DEMO], 'expands the layout on show'),
 ('u15-no-initial-read', L+'DesignDemo.tsx', "\t\tread();\n\t\tframe.addEventListener('change', choice);", "\t\tframe.addEventListener('change', choice);", [T_DEMO], 'takes up the choice the radios already hold'),
 ('u16-no-change-listener', L+'DesignDemo.tsx', "\t\tframe.addEventListener('change', choice);\n", "", [T_DEMO], 'shows one slide / expands the layout on show / a choice draws all three'),
 ('u17-keys-any-key', L+'DesignDemo.tsx', "if (arrow && (e.target as Element).closest('.ds-pick'))", "if ((e.target as Element).closest('.ds-pick'))", [T_DEMO], 'says when an arrow key moved the choice (not every key)'),
 ('u18-keys-anywhere', L+'DesignDemo.tsx', "if (arrow && (e.target as Element).closest('.ds-pick'))", "if (arrow)", [T_DEMO], 'says when an arrow key moved the choice (only in the switch)'),
 ('u19-no-keys-listener', L+'DesignDemo.tsx', "\t\tframe.addEventListener('keydown', keys);\n", "", [T_DEMO], 'says when an arrow key moved the choice'),
 ('u20-pointer-keeps', L+'DesignDemo.tsx', "\t\tframe.addEventListener('pointerdown', pointer);\n", "", [T_DEMO], 'a pointer takes it back'),
 ('u21-keys-stay-on-unmount', L+'DesignDemo.tsx', "\t\t\tframe.removeAttribute('data-ready');\n\t\t\tframe.removeAttribute('data-keys');\n", "\t\t\tframe.removeAttribute('data-ready');\n", [T_DEMO], 'leaves the frame as the page rendered it'),
 ('u7-no-switch', L+'sections.tsx', 'tools={<LayoutSwitch />} ', '', [T_DEMO], 'is a whole frame without the island'),
 ('u22-radios-ungrouped', L+'sections.tsx', ' name="ds-layout"', '', [T_DEMO], 'one radio checked at a time'),
 ('u23-none-chosen', L+'sections.tsx', 'defaultChecked={i === 0}', 'defaultChecked={false}', [T_DEMO], 'with the waterfall chosen'),
 ('u24-group-unnamed', L+'sections.tsx', ' aria-label="Slide layout"', '', [T_DEMO], 'a named radio group'),
 ('u25-no-script-line', L+'sections.tsx', '<p className="ds-off">Turn on JavaScript to see the slide.</p>', '', [T_DEMO], 'a line for no script'),
 ('u27-no-failure-line', L+'sections.tsx', '<p className="ds-off ds-failed">The slide did not load. Reload the page to see it.</p>', '', [T_DEMO], 'a line for a script that did not load'),
 ('u28-inert-no-script-check', INERT, "\tif (/<script[\\s>/]/i.test(markup)) return `${name} holds a <script> element`;\n", "", [T_INERT], 'refuses a script element'),
 ('u29-inert-no-handler-check', INERT, "\tif (handler) return `${name} holds an event handler (${handler[1]})`;\n", "", [T_INERT], 'refuses an event handler'),
 ('u30-inert-no-address-check', INERT, "\tif (/=\\s*[\"']?\\s*javascript\\s*:/i.test(markup)) return `${name} holds a javascript: address`;\n", "", [T_INERT], 'refuses a javascript: address'),
 ('u31-inert-no-stylesheet-check', INERT, "if (clean(css) !== css) return", "if (false) return", [T_INERT], 'refuses a stylesheet the sanitizer would change'),
 ('u32-inert-handler-in-words', INERT, "/<[a-z][^>]*?\\s(on[a-z]+)\\s*=/i.exec(markup)", "/\\s(on[a-z]+)\\s*=/i.exec(markup)", [T_INERT], 'passes a document as the engine draws it (words are not attributes)'),
 ('u33-inert-address-in-words', INERT, "/=\\s*[\"']?\\s*javascript\\s*:/i.test(markup)", "/javascript\\s*:/i.test(markup)", [T_INERT], 'passes a document as the engine draws it (words are not addresses)'),
 ('u34-all-at-once', L+'DesignDemo.tsx', "const [rest, setRest] = React.useState(false);", "const [rest, setRest] = React.useState(true);", [T_DEMO], 'draws the slide on show first'),
 ('u35-shown-not-drawn', L+'DesignDemo.tsx', "!(rest || s.id === on)", "!rest", [T_DEMO], 'draws the slide on show first (it draws nothing)'),
 ('u36-never-idles', L+'DesignDemo.tsx', "\t\tidle.current ??= whenIdle(() => setRest(true));\n", "", [T_DEMO], 'the other two once it is in and the browser is idle'),
 ('u37-idles-every-time', L+'DesignDemo.tsx', "idle.current ??= whenIdle(", "idle.current = whenIdle(", [T_DEMO], 'asked for once'),
 ('u38-live-says-nothing', L+'DesignDemo.tsx', " onFirstRender={firstIn}", "", [T_DEMO], 'the other two once it is in (the live preview never says so)'),
 ('u39-press-does-not-draw', L+'DesignDemo.tsx', "frame.removeAttribute('data-keys');\n\t\t\tsetRest(true);", "frame.removeAttribute('data-keys');", [T_DEMO], 'draws all three at the first sign of a switch: a press'),
 ('u40-focus-does-not-draw', L+'DesignDemo.tsx', "\t\tframe.addEventListener('focusin', focus);\n", "", [T_DEMO], 'draws all three at the first sign of a switch: focus'),
 ('u41-choice-does-not-draw', L+'DesignDemo.tsx', "\t\t\tread();\n\t\t\tsetRest(true);", "\t\t\tread();", [T_DEMO], 'draws all three at the first sign of a switch: a choice'),
 ('u42-idle-not-called-off', L+'DesignDemo.tsx', "\tReact.useEffect(() => () => idle.current?.(), []);\n", "", [T_DEMO], 'leaves the frame as the page rendered it (the idle work is called off)'),
 ('u26-tools-dropped', L+'LiveFrame.tsx', '{tools ? <span className="live-frame-tools">{tools}</span> : null}', '{null}', [T_DEMO], 'is a whole frame without the island'),
 ('u5-table-drops-a-line', L+'room-decks.ts', "export const designSlide = (meta: string) => `<!-- @meta{${meta}} -->\\n\\n${DESIGN_BODY}`;", "export const designSlide = (meta: string) => `<!-- @meta{${meta}} -->\\n\\n${meta.startsWith('list') ? DESIGN_BODY.replace('- Currency `−$0.1M`\\n', '') : DESIGN_BODY}`;", [T_SLIDES], 'one body under three @meta lines'),
 ('u6-figure-off', L+'memo-figures.ts', "['Churn', '−$1.2M'],", "['Churn', '−$1.3M'],", [T_SLIDES, T_DEMO], 'add up / the memo names every figure'),
 ('u8-dollar-pattern', L+'bake-defs.mjs', "doc.replace(DEFS_MARK, () => defs)", "doc.replace(DEFS_MARK, defs)", [T_DEFS], 'puts it back byte for byte'),
 ('u9-shares-one', L+'bake-defs.mjs', "blocks.length < 2 ||", "blocks.length < 1 ||", [T_DEFS], 'leaves a bake it cannot share whole'),
 ('u10-shares-unequal', L+'bake-defs.mjs', "blocks.some((b) => b !== defs) || ", "", [T_DEFS], 'leaves a bake it cannot share whole'),
 ('u11-marker-clash', L+'bake-defs.mjs', " || docs.some((doc) => doc.includes(DEFS_MARK))", "", [T_DEFS], 'leaves a bake it cannot share whole'),
 ('u12-ceiling-off-by-one', 'scripts/lib/bake-ceiling.mjs', "if (gz <= ceiling) return '';", "if (gz < ceiling) return '';", [T_CEIL], 'passes a bake at the ceiling'),
 ('u13-ceiling-raised', 'scripts/lib/bake-ceiling.mjs', "export const BAKE_GZ_CEILING = 33_000;", "export const BAKE_GZ_CEILING = 34_000;", [T_CEIL], 'is 33,000 gzipped bytes'),
 ('u41-ico-unguarded', 'src/styles/landing.css', "\tmask: var(--ico) center / contain no-repeat;\n\tforced-color-adjust: preserve-parent-color;\n", "\tmask: var(--ico) center / contain no-repeat;\n", [T_GLYPH], 'keeps its forced color: .ico'),
 ('u42-menu-unguarded', 'src/styles/components.css', "\tmask: var(--icon-menu) center / contain no-repeat;\n\tforced-color-adjust: preserve-parent-color;\n", "\tmask: var(--icon-menu) center / contain no-repeat;\n", [T_GLYPH], 'keeps its forced color: the catalog menu glyph'),
 ('u43-lab-unguarded', 'src/components/craft/CraftLab.tsx', "bg-current [forced-color-adjust:preserve-parent-color] [mask:", "bg-current [mask:", [T_GLYPH], 'keeps its forced color: the craft lab glyph'),
 ('u44-caret-unguarded', 'src/components/SidebarSublist.astro', "\t\t\tforced-color-adjust: preserve-parent-color;\n", "", [T_GLYPH], 'keeps its forced color: the sidebar arrow'),
 ('u45-known-is-fixed', 'src/components/studio/motion/MotionStage.tsx', '.motion-stage .scene-control::before{content:"";', '.motion-stage .scene-control::before{forced-color-adjust:preserve-parent-color;content:"";', [T_GLYPH], 'a fixed glyph may not stay on the known list'),
 ('u46-new-glyph', 'src/styles/catalog.css', "\n.cat-deeper .ico {\n", "\n.cat-new-glyph {\n\tbackground-color: currentColor;\n\tmask: var(--ico) center / contain no-repeat;\n}\n.cat-deeper .ico {\n", [T_GLYPH], 'a new masked glyph without the declaration is caught'),
 ('u47-none-is-not-enough', 'src/styles/landing.css', "\tmask: var(--ico) center / contain no-repeat;\n\tforced-color-adjust: preserve-parent-color;\n", "\tmask: var(--ico) center / contain no-repeat;\n\tforced-color-adjust: none;\n", [T_GLYPH], 'keeps its forced color: `none` does not'),
 ('u14-bars-layout', L+'room-decks.ts', "meta: 'bar, class=row' }", "meta: 'bar, class=rows' }", [T_SLIDES, T_DEMO], 'a clean one-slide deck / each layer holds its own layout'),
]
only=sys.argv[1:]
STATUS='status-glyph.log' if only else 'status.log'
sha=lambda p: hashlib.sha256(open(p,'rb').read()).hexdigest()
rows=[]
for name,f,a,b,tests,want in M:
    if only and name not in only: continue
    p=os.path.join(ROOT,f); src=open(p,encoding='utf8').read(); before=sha(p)
    if src.count(a)!=1:
        rows.append(f'{name}\tNOT-APPLIED (found {src.count(a)} times)'); continue
    try:
        open(p,'w',encoding='utf8').write(src.replace(a,b))
        r=subprocess.run(['npx','vitest','run',*tests,'--reporter=verbose'],cwd=ROOT,capture_output=True,text=True,timeout=280)
    finally:
        open(p,'w',encoding='utf8').write(src)
    assert sha(p)==before, f'{f} not restored'
    out=re.sub(r'\x1b\[[0-9;]*m','',r.stdout+r.stderr)
    open(f'{OUT}/{name}.log','w').write(out)
    failed=[re.sub(r'\s+\d+ms$','',l.strip())[:150] for l in out.split('\n') if re.match(r'^\s*(×|✗|FAIL)\s',l) or ' × ' in l[:6]]
    tally=re.search(r'Tests\s+(.*)',out)
    rows.append(f'{name}\texit={r.returncode}\t{tally.group(1).strip() if tally else "?"}\twant: {want}\n    ' + '\n    '.join(sorted(set(failed))[:5]))
    open(f'{OUT}/'+STATUS,'w').write('\n'.join(rows)+'\n')
open(f'{OUT}/'+STATUS,'a').write('DONE\n')
