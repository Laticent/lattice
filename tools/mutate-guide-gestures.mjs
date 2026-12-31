#!/usr/bin/env node
/**
 * mutate-guide-gestures — break what each test NAMES, and watch it go red.
 *
 * THE GAP THIS CLOSES. "Verified by a test" is a claim about a test, and in this feature area
 * that claim has been wrong seven times: a spec that passed because a 20s timeout fired, one
 * that passed against the unfixed build because its matcher retried, one that drove a seam
 * bypassing the mechanism entirely, one that passed a signal no production call site produces.
 * The 2026-08-03 narration record writes the lesson down three separate times and it did not
 * prevent the next instance, so this is the operational form of it: a committed battery that
 * injects each defect a test is named for and reports every test that survives its own.
 *
 * It was itself the thing that caught the last four. The adversarial trio ran an independent
 * battery over this work and found four tests that could not fail for their stated reason —
 * every one because the FIXTURE could not reach the mechanism, not because the assertion was
 * wrong. Those are fixed; this keeps them fixed.
 *
 * A mutation that DID NOT APPLY is reported separately and counts as nothing: a harness that
 * silently edited no bytes and then read green is the same failure one level up.
 *
 * Usage:  node tools/mutate-guide-gestures.mjs
 * Restores every file it touches, including on a failing run. On-demand; not a CI gate — it
 * runs two vitest suites per mutation.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const MUTS = [
	// ── stage.ts / deictic.test.ts
	['stage', 'return { x: b.right + pad, y: r2(line).bottom + INK_GAP * u + pad };', 'return { x: box.left, y: box.top };', 'rest is the box own corner'],
	['stage', "const line = rects?.length ? (kind === 'underline' ? rects[0] : rects[rects.length - 1]) : box;", 'const line = box;', 'the rest ignores the ink rects'],
	// biome-ignore lint/suspicious/noTemplateCurlyInString: these ARE source fragments to match, not templates
	['stage', 'node.style.top = `${l.top + l.height + INK_GAP * u}px`;', 'node.style.top = `${l.top}px`;', 'underline drawn through the words'],
	['stage', '\t\trequestAnimationFrame(tick);\n\t\tlet stopped = false;', '\t\tlet stopped = false;', 'ink stops tracking its target'],
	['stage', '\t\t} catch (e) {\n\t\t\tstop();\n\t\t\tthrow e;\n\t\t}', '\t\t} catch (e) {\n\t\t\tthrow e;\n\t\t}', 'an abort leaves the ink painted'],
	['stage', 'const bands = liveRects(src) ?? [r0];', 'const bands = [r0];', 'wash ignores per-line rects'],
	['stage', "\t\t\t\t\tif (!b) {\n\t\t\t\t\t\tnode.style.width = '0px';\n\t\t\t\t\t\treturn;\n\t\t\t\t\t}", '\t\t\t\t\tif (!b) {\n\t\t\t\t\t\treturn;\n\t\t\t\t\t}', 'a stale wash band stays painted'],
	['stage', 'const out = clearanceOf(opts) ? INK_OUT * u + clearanceOf(opts) * (u / handScale(u)) : 0;', 'const out = INK_OUT * u + clearanceOf(opts) * (u / handScale(u));', 'circle inflates at clearance 0'],
	['stage', '\t\tif (reduced) {\n\t\t\tplace(rest.x, rest.y);\n\t\t\treturn wait(still ? 60 : 200, signal);\n\t\t}', '\t\tif (reduced) {\n\t\t\treturn wait(still ? 60 : 200, signal);\n\t\t}', 'legible never reaches rest'],
	['stage', "if (!el || silenced.has('underline')) return;", 'if (!el) return;', 'a silenced cue draws anyway'],
	['stage', 'const pad = Math.max(0, clearance);', 'const pad = 0;', 'gestureRest ignores clearance'],
	['stage', '\t\t\t\tconst l = rects()?.[0] ?? r;', '\t\t\t\tconst l = r;', 'underline ink ignores its line rect'],
	['stage', '\t\tif (reduced) {\n\t\t\tplace(rest.x, rest.y);\n\t\t\treturn wait(still ? 60 : 200, signal);\n\t\t}\n\t\tfor (let i = 0', '\t\tif (true) {\n\t\t\tplace(rest.x, rest.y);\n\t\t\treturn wait(still ? 60 : 200, signal);\n\t\t}\n\t\tfor (let i = 0', 'the sweep itself is deleted'],
	['stage', "return { notable, u, weight: (notable ? 5 : 3) * u, alpha: notable ? 1 : 0.9, hold: still ? 160 : notable ? 1500 : 1050 };", 'return { notable, u, weight: 3 * u, alpha: 0.9, hold: still ? 160 : 1050 };', 'strength does nothing'],
	['stage', 'const out = Array.from(list).filter((r) => Number.isFinite(r.left) && Number.isFinite(r.top) && Number.isFinite(r.width) && Number.isFinite(r.height) && r.width > 0 && r.height > 0);', 'const out = Array.from(list);', 'liveRects stops filtering nowhere-rects'],
	['stage', 'const clearanceOf = (o?: GestureOptions) => (Number.isFinite(o?.clearance) ? Math.max(0, o?.clearance as number) : 0);', 'const clearanceOf = (o?: GestureOptions) => Math.max(0, o?.clearance ?? 0);', 'a non-finite clearance is not guarded'],
	// ── present-guide.ts
	['guide', "\tif (role === 'phrase') return 'wash';", "\tif (false) return 'wash';", 'never washes a phrase'],
	['guide', "\tif (lines > LINES_BLOCK) return enclosed ? 'wash' : 'bracket';", "\tif (false) return 'bracket';", 'never brackets a block'],
	['guide', "\tif (lines > LINES_BLOCK) return enclosed ? 'wash' : 'bracket';", "\tif (lines > LINES_BLOCK) return 'bracket';", 'brackets a thing that already has a boundary'],
	['guide', "\tif (box.width <= TAP_WIDTH * slideW && lines <= 1) return 'tap';", "\tif (false) return 'tap';", 'never taps a small thing'],
	['guide', "\tif (box.width <= RING_WIDTH * slideW && box.width / Math.max(1, box.height) <= RING_ASPECT) return 'circle';", "\tif (false) return 'circle';", 'never rings a compact thing'],
	['guide', '\t\tbox: geo?.box ?? anchor.box,', '\t\tbox: t0,', 'classifies the padded box'],
	['guide', '\tconst inner = focus.inner;', '\tconst inner = null;', 'ignores an inner focused element'],
	['guide', '\tif (focus.self) return { el: block, notable: true };', '\tif (false) return { el: block, notable: true };', 'misses a block that IS focused'],
	['guide', "\tif (inner && inner !== block && loose(inner.textContent ?? '').includes(loose(text))) return { el: inner, notable: true };", '\tif (inner && inner !== block) return { el: inner, notable: true };', 'aims at a focused element that does not hold the words'],
	['guide', '\twhile (end + 1 < raw.length && !/[\\s\\p{L}\\p{N}]/u.test(raw[end + 1])) end++;', '\twhile (false) end++;', 'range stops short of the full stop'],
	['guide', '\treturn s === loose(raw) ? { s, map } : null;', '\treturn { s, map };', 'trusts an unverified reconstruction'],
	['guide', "\tconst rest = occupied ? pointerAnchor(keepOut, frame, obstacles, half, inner) : kind === 'circle' || marker ? natural : null;", '\tconst rest = null;', 'never hands back a rest'],
	['guide', '\tconst rects = rectsOf(range);', '\tconst rects = null;', 'drops the sentence rects'],
	['guide', "\t\tlines: geo?.lines ?? (anchor.role === 'marker' ? 1 : Math.max(1, Math.floor(t0.height / lineHeightOf(el)))),", '\t\tlines: 1,', 'never counts lines'],
	['guide', '\tconst range = sentence ?? own;', '\tconst range = sentence;', 'no ink when the sentence did not resolve'],
	['guide', '\tfor (let i = 1; i < tops.length; i++) if (tops[i] - tops[i - 1] > h * 0.6) lines += 1;', '\tfor (let i = 1; i < tops.length; i++) if (tops[i] !== tops[i - 1]) lines += 1;', 'counts inline fragments as lines'],
	['guide', '\t\tslideW: frame.width || 1280,', '\t\tslideW: 1280,', 'ignores the slide width'],
	['guide', '\tif (!(t0.width > 0 && t0.height > 0)) return null;', '\tif (false) return null;', 'gestures at a zero-area element'],
	['guide', '\tconst alive = () => el.isConnected;', '\tconst alive = () => true;', 'a detached element still reports a place'],
	['guide', '\t\tif (!n.data.trim() || !host || host.closest(UNPAINTED)) continue;', '\t\tcontinue;', 'the obstacle list is never populated'],
	['guide', '\t\tconst lines = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);', '\t\tconst lines: DOMRect[] = [];', 'obstacles are boxes again, not the words in them'],
	['stage', "? rects[0] : rects[rects.length - 1]) : box;", '? rects[rects.length - 1] : rects[rects.length - 1]) : box;', 'underline rest reads the wrong line'],
	['guide', '\tconst offCard = frame.width > 0 && frame.height > 0 && !inside(footprint(natural ?? { x: 0, y: 0 }), frame);', '\tconst offCard = false;', 'a rest off the slide card is accepted'],
	['guide', '\tconst score = hits * 1e6 + dist;', '\tconst score = dist;', 'the fallback ignores obstacles'],
	['guide', '\tconst clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);', '\tconst clamp = (v: number, _lo: number, _hi: number) => v;', 'the fallback does not clamp to the slide'],
	['stage', "\t\t\t\tif (destroyed) {\n\t\t\t\t\tstopTracking();\n\t\t\t\t\tsignal?.removeEventListener('abort', onAbort);\n\t\t\t\t\tresolve();\n\t\t\t\t\treturn;\n\t\t\t\t}\n\t\t\t\tif (signal?.aborted) return;", '\t\t\t\tif (destroyed || signal?.aborted) return;', 'circle never settles on teardown'],
	['stage', '\t\tif (reduced) return withInk(stopTracking, () => wait(500, signal));', '\t\tif (reduced) return wait(500, signal);', 'reduced-motion circle leaks its ink on abort'],
	['guide', '\tif (needle.length < 3 || !/[\\p{L}\\p{N}]/u.test(needle)) return null;', '\tif (false) return null;', 'a two-character needle is matched'],
	['guide', '\tconst toRoot = (handScale(unit) * inner) / unit;', '\tconst toRoot = 1;', 'the hand keep-out ignores the slide scale'],
	// ── proportional marks (2026-12-18): the slide's unit, and the two mixed-space reads
	['guide', '\tconst k = slideScale(el);\n\tconst drawn', '\tconst k = 1;\n\tconst drawn', 'a marker is measured in layout px against painted boxes'],
	['guide', '\tconst k = sec.getBoundingClientRect().width / w;', '\tconst k = 1;', 'the slide scale is always 1'],
	['stage', '\treturn { notable, u, weight: (notable ? 5 : 3) * u,', '\treturn { notable, u, weight: notable ? 5 : 3,', 'the stroke is fixed screen px'],
	['stage', "\t\tconst bw = (notable ? 4.5 : 3) * u;", "\t\tconst bw = notable ? 4.5 : 3;", 'the ring is fixed screen px'],
	['stage', '\t\tconst w = (notable ? 4 : 2.5) * u;', '\t\tconst w = notable ? 4 : 2.5;', 'the box is fixed screen px'],
	// biome-ignore lint/suspicious/noTemplateCurlyInString: a source fragment to match, not a template
	['stage', '\t\t(glyph as SVGElement).style.width = `${gw * h}px`;', '', 'the hand glyph does not scale with its box'],
	['guide', '\tfor (const gap of [5 * unit, 20 * unit, 44 * unit]) {', '\tfor (const gap of [5, 20, 44]) {', 'the resting ladder is fixed px'],
	['stage', '\tconst side = (r: number | undefined) => (r !== undefined && Number.isFinite(r) ? Math.max(0, Math.min(out, r - gap)) : out);', '\tconst side = (_r: number | undefined) => out;', 'a ring ignores the room the host gave it'],
	['stage', '\t\tif (opts?.room) return tapPill(src, opts, pad, signal);', '', 'the Guide\'s tap ripples past its words'],
	['stage', '\tconst v = Math.min(side(room?.top), side(room?.bottom));', '\tconst v = side(room?.top);', 'a mark is not centered on what it names'],
	// NOT dropping an `overlaps` skip in `roomAround`: that mutant was EQUIVALENT (`sideGaps` already finds an
	// overlapping word beyond no side), so the skip is gone from the code instead.
	['guide', '\tconst mine = obstacles.filter((_o, i) => !!owners[i] && scope.contains(owners[i]));', '\tconst mine = obstacles;', 'a ring takes in another item\'s words'],
	['guide', '\tkeepOut = marker ? keepOut : growEnclosure(', '\tkeepOut = growEnclosure(', 'a tap on a bullet dot inks its whole line'],
	['guide', '\treturn declared ? union(box, declared) : growToRoom(box, obstacles, owners, scope, min, reach);', '\treturn declared ? union(box, declared) : box;', 'a ring never takes in its item\'s close words'],
	// ── declared units and the painted dot (#4324)
	['guide', '\treturn declared ? union(box, declared) : growToRoom(box, obstacles, owners, scope, min, reach);', '\treturn growToRoom(box, obstacles, owners, scope, min, reach);', 'a declared unit is ignored for the distance rule'],
	['guide', "\t\t\tunit.setAttribute('data-guide-unit', row.unit);", '', 'the Guide stamps no unit'],
	['guide', '\tif (section) declareUnits(section);', '', 'a unit is looked up before its slide is stamped'],
	['guide', '\tconst cx = box.left - em * OUTSIDE_SYMBOL_CENTER_EM;', '\tconst cx = box.left - em * OUTSIDE_SYMBOL_EM / 2;', 'an outside dot is placed flush against its words'],
	['guide', "\tif (content === 'none' || content === '\"\"' || content === \"''\") return 'nothing';", '', 'a blanked marker still gets a dot'],
	['guide', "(role === 'part' ? null : itemOf(el));", '(itemOf(el));', 'a declared handle grows to its card'],
	['guide', '\treturn hull([asRect(box), ...inkRects(els)]);', '\treturn box;', 'a scene ring ignores the words it paints past its box'],
	['guide', "\td.role === 'marker' && d.kind === 'tap' ? undefined : scaleRoom(d.room, k);", '\tscaleRoom(d.room, k);', 'a tap on a bullet dot draws a pill'],

	// ── round three: the handle, the redundant-boundary rule, the piecewise matcher, the hand
	['guide', "\tif (role === 'marker') return Math.min(box.width, box.height) >= MARKER_RING * slideW ? 'circle' : 'tap';", "\tif (role === 'marker') return 'tap';", 'every marker taps, however substantial'],
	['guide', "\tif (role === 'marker') return Math.min(box.width, box.height) >= MARKER_RING * slideW ? 'circle' : 'tap';", "\tif (role === 'marker') return 'circle';", 'every marker rings, however small'],
	['guide', '\tif (!isTransparent(cs.backgroundColor)) return true;', '\tif (false) return true;', 'a filled card reads as having no boundary'],
	['guide', '\treturn !!shadow && shadow !== \'none\' && !isTransparent(shadow);', "\treturn !!shadow && shadow !== 'none';", 'a fully transparent shadow counts as a boundary'],
	['guide', "\tconst glyph = em * (MARKER_GLYPH_EM[cs.listStyleType] ?? MARKER_GLYPH_DEFAULT);", '\tconst glyph = em * MARKER_GLYPH_DEFAULT;', 'a disc bullet is measured at the width of a number'],
	['guide', '\tconst w = Math.min(gutter, glyph);', '\tconst w = gutter;', 'the marker is measured as its whole gutter'],
	['guide', "\t\tconst centered = Math.abs(firstLine.left + firstLine.width / 2 - (box.left + box.width / 2)) < box.width * 0.08;", '\t\tconst centered = false;', 'a centered rail disc is placed at the left edge'],
	['guide', '\tif (gapTop >= ph * 0.8) {', '\tif (true) {', 'a left-gutter index is placed above the text'],
	['guide', '\tif (gapLeft >= pw * 0.8) return { left: box.left, top: box.top + Math.max(0, (box.height - ph) / 2), width: pw, height: Math.min(ph, box.height) };\n\treturn null;', '\treturn { left: box.left, top: box.top, width: pw, height: Math.min(ph, box.height) };', 'a decorative ::before is located as a marker'],
	['guide', "\t\treturn /[\\p{L}\\p{N}]/u.test(r.toString()) ? r : null;", '\t\treturn r.toString().length >= 2 ? r : null;', 'a one-character stats value is not a header'],
	// NOT `cut <= 0` -> `cut < 0`: that mutation is EQUIVALENT, because a zero-length range fails the
	// content check one line later. A battery that reports an equivalent mutant as a survivor teaches
	// you to ignore survivors, which is the one thing it must never do.
	['guide', "\t\tif (n.nodeType === 1 && NESTED_BLOCK.has((n as Element).tagName)) {", '\t\tif (n.nodeType === 1) {', 'inline markup ends the header'],
	['guide', '\tif (parts.length < 2) return null;', '\tif (parts.filter((s) => loose(s).length >= 3).length < 2) return null;', 'a joined cue with one short half is thrown away'],
	['guide', '\t\tif (hay.length > budget) break;', '\t\tif (false) break;', 'the piecewise climb walks to the slide'],
	['guide', '\t\tif (pieces.every((p) => hay.includes(p))) return node;', '\t\treturn node;', 'the climb stops before it holds the whole cue'],
	['guide', 'Box => ({ left: x - half, top: y - half, width: half * 2, height: half * 2 });', 'Box => ({ left: x, top: y, width: half * 2, height: half * 2 });', 'checks a hand that hangs off its point, not the centered one the stage draws'],
	['guide', '\t\tfor (const x of [target.left - gap - half, target.left + target.width + gap + half]) {', '\t\tfor (const x of [] as number[]) {', 'a dot with a label on every side loses its hand to the margin'],
	['guide', '\t\tmarker ? { x: marker.left - pad, y: marker.top + marker.height / 2 } : gestureRest(kind, keepOut, rects?.map(boxOf) ?? null, pad, inner);', '\t\tgestureRest(kind, keepOut, rects?.map(boxOf) ?? null, pad, inner);', 'a marker rests on the words it labels'],
	['stage', "\t\tconst rest = restOf('underline', opts, r0, [l0], pad);", "\t\tconst rest = gestureRest('underline', r0, [l0], pad) as { x: number; y: number };", 'the stroke ignores the rest the host gave it'],
	['stage', "\t\tconst rest = restOf('tap', opts, r0, null, pad);", "\t\tconst rest = gestureRest('tap', r0, null, pad) as { x: number; y: number };", 'a tap ignores the rest the host gave it'],
	['stage', '\tconst env = Math.sin(Math.PI * u) ** 0.65;', '\tconst env = 1;', 'the hand does not settle at the endpoints'],
	['stage', '\tconst over = u < OVERSHOOT_AT ? 0 : Math.sin((Math.PI * (u - OVERSHOOT_AT)) / (1 - OVERSHOOT_AT)) * Math.min(dist * 0.02, 9);', '\tconst over = 0;', 'the overshoot does not exist'],
	['stage', '\tconst drift = Math.sin(2 * Math.PI * 1.7 * secs + phase) * span;\n\tconst micro = Math.sin(2 * Math.PI * 9 * secs + phase * 2.3) * span * 0.28;', '\tconst drift = Math.sin(u * 10.7 + phase) * span;\n\tconst micro = Math.sin(u * 55.0 + phase * 2.3) * span * 0.28;', 'the tremor is driven by progress, not the clock'],
	['stage', '\tconst secs = (Number.isFinite(elapsedMs) ? elapsedMs : 0) / 1000;', '\tconst secs = elapsedMs / 1000;', 'a non-finite clock emits NaN'],
	['guide', '\t\tconst slash = inner.indexOf(\'/\');', '\t\tconst slash = -1;', 'modern slash-alpha color syntax reads as opaque'],
	['guide', '\treturn colors.every((c) => {', '\treturn [colors[0]].every((c) => {', 'only the first color of a shadow list is read'],
	['guide', '\twhile (node && !STOP_CLIMB.has(node.tagName) && node !== root) {', '\twhile (node && node !== root) {', 'the climb can reach the slide itself'],
	['guide', '\treturn share >= LONGEST_SHARE ? longest : null;', '\treturn longest;', 'a partial answer is taken however little it holds'],
	// ── the MARK tier (findMarkTarget) — a cue whose words are not on the slide at all
	// Every guard here earns its arm the hard way: an independent check of the first version
	// found the lead rule was a CHARACTER prefix (`AI` led "Airlines"), corroboration was a bare
	// substring (`8` -> "eight" satisfied "eighteen", and `N/A` -> "na" satisfied "analysis"),
	// and BOTH sort keys could be deleted with the whole suite green.
	['guide', '\t\tif (!compound && (label.length < 2 || !leadsWord(needle, label))) continue;', '\t\tif (!compound && (label.length < 2 || !needle.startsWith(label))) continue;', 'a label leads on characters, not words'],
	['guide', '\t\tif (!compound && (label.length < 2 || !leadsWord(needle, label))) continue;', '\t\tif (!compound && (label.length < 1 || !leadsWord(needle, label))) continue;', 'a one-character label is allowed to lead'],
	['guide', '\tif (valueSpellings(raw).some((v) => saysValue(needle, v))) return true;', '\tif (valueSpellings(raw).some((v) => needle.includes(v))) return true;', 'a value corroborates on a substring'],
	['guide', '\t\t\tif (!corroborated) continue;', '', 'a mark whose value the cue never says is taken'],
	['guide', '\tpassed.sort((a, b) => b.labelLen - a.labelLen || Number(b.corroborated) - Number(a.corroborated));', '\tpassed.sort((a, b) => b.labelLen - a.labelLen);', 'corroboration stops breaking a label-length tie'],
	['guide', '\tpassed.sort((a, b) => b.labelLen - a.labelLen || Number(b.corroborated) - Number(a.corroborated));', '\tpassed.sort((a, b) => Number(b.corroborated) - Number(a.corroborated));', 'a short corroborated mark outranks the exact one'],
	['guide', '\t\tif (!one) return null;\n\t\tmarkHit += 1;', '\t\tif (!one) {\n\t\t\tmarkHit += 1;\n\t\t\treturn top.el;\n\t\t}\n\t\tmarkHit += 1;', 'an ambiguous pair is guessed at rather than refused'],
	['guide', '\t\tfindCueTargetIn(frameDoc, text) ??\n\t\tfindTableRowTarget(frameDoc, text) ??\n\t\tfindSpanningTarget(frameDoc, text) ??\n\t\tfindMarkTarget(frameDoc, text) ??', '\t\tfindMarkTarget(frameDoc, text) ??\n\t\tfindCueTargetIn(frameDoc, text) ??\n\t\tfindTableRowTarget(frameDoc, text) ??\n\t\tfindSpanningTarget(frameDoc, text) ??', 'the mark tier outranks a real block'],
	// ── the paraphrase tier (findParaphraseTarget): an authored caption in other words
	['guide', '\tconst floor = Math.max(PARAPHRASE_MIN_SHARED, cueWeight * PARAPHRASE_MIN_COVERAGE);', '\tconst floor = 1;', 'one shared word names any block'],
	['guide', '\tif (best && !(tied && !best.contains(tied) && !tied.contains(best))) {', '\tif (best) {', 'a tie between two blocks is guessed at'],
	['guide', "\tif (lang && !/^en\\b/i.test(lang)) return null;\n\tconst cue = contentKeys(text);\n\tif (!cue.size) return null;", '\tconst cue = contentKeys(text);\n\tif (!cue.size) return null;', 'the English stop list runs on another language'],
	['guide', '\tif (scope.querySelector(FIGURE_SELECTOR)) return null;\n\tconst head', '\tconst head', 'a chart frame sentence claims the headline'],
	// ── the period spellings, the label tier and the continuation tier (followups.d/2363-p3)
	['guide', "\t\tif (Object.hasOwn(ORDINALS, w) && words[i + 1] === 'quarter') {", "\t\tif (false) {", '"third quarter" is not heard as Q3'],
	['guide', "\t\tif (w === 'fiscal') {", '\t\tif (false) {', '"fiscal twenty-six" is not heard as FY26'],
	// NOT a mutation on `if (hit) return null` in findLabelTarget: the uniqueness check below it
	// already refuses a second label saying the word (it is painted text outside the first card), so
	// removing the guard is EQUIVALENT except for nested labeled items, which no deck writes.
	['guide', '\tif (!scope || scope.querySelector(FIGURE_SELECTOR)) return null;\n\tlet hit', '\tif (!scope) return null;\n\tlet hit', 'the label tier claims a chart slide\'s frame sentence'],
	['guide', '\tif (all.size > ASIDE_MAX_WORDS) return null;\n', '', 'a long sentence names a card by one incidental word'],
	['guide', '\tif (shared.some((k) => keys.has(k))) return null;', '', 'a label word the rest of the slide says still names the card'],
	['guide', "\tif (!ANAPHOR.test(norm(text).replace(/^[^\\p{L}]+/u, ''))) return null;", '', 'a sentence with no pronoun continues the last target'],
	['guide', '\tif (![...cue.keys()].some((k) => said.has(k))) return null;', '', 'a pronoun that shares nothing with the last target continues it'],
	['guide', '\t\tconst el = t ? aim(t, texts[i - 1] || undefined) : null;', '\t\tconst el = t ? aim(t) : null;', 'the plan never passes the sentence before'],
	// ── the value-led mark (findValueLedMark): a sentence that opens with one mark's number ──
	// Each guard was found by the independent check of the first version: a prefix stem let "sent"
	// name "sentence", `loose` let "1.2" lead "12 months", and nothing refused two marks.
	['guide', "\t\tif (![...label.keys()].some((k) => k.length >= 4 && !/\\p{N}/u.test(k) && cue.has(k))) continue;", '', 'a number leads a mark whose label the sentence never names'],
	['guide', '\tconst one = hits.length === 1 ? hits[0] : hits.length > 1 ? oneMark(hits) : null;\n\tif (one) valueLedHit', '\tconst one = hits[0] ?? null;\n\tif (one) valueLedHit', 'two different marks with the value are guessed at'],
	['guide', "const digitsOf = (s: string): string => s.replace(/[\\s,$€£¥]/g, '')", "const digitsOf = (s: string): string => s.replace(/[\\s,.$€£¥]/g, '')", 'a decimal value leads a whole number'],
	// ── a mark is geometry, not words
	['guide', "\tif (textless) return box.width <= RING_WIDTH * slideW ? 'circle' : 'tap';", '', 'a textless mark is underlined along its bounding box'],
	['guide', "\t\tif (fill && fill !== 'none' && !isTransparent(fill)) return true;", '', 'a filled SVG mark reports no boundary'],
	['guide', "\t\tif (fill && fill !== 'none' && !isTransparent(fill)) return true;", '\t\tif (fill) return true;', 'fill:none reads as a boundary'],
	['stage', '\t\t\tawait tweenTo(b.left + b.width, y, Math.max(300, Math.min(900, Math.abs(b.width) * 1.15)) * pace, signal);', '\t\t\tif (i < bands.length - 1) await tweenTo(b.left + b.width, y, 300 * pace, signal);', 'the last band is never swept'],
	['stage', '\t\t\tconst settleHand = () => {\n\t\t\t\tcx += hx;\n\t\t\t\tcy += hy;', '\t\t\tconst settleHand = () => {\n\t\t\t\tcx += 0;\n\t\t\t\tcy += 0;', 'an aborted glide snaps the cursor back'],
	['stage', '\tif (!(amount > 0) || !Number.isFinite(dist) || !Number.isFinite(t) || !Number.isFinite(phase)) return { along: 0, across: 0 };', '\tif (!(amount > 0)) return { along: 0, across: 0 };', 'a non-finite input emits NaN'],
	// NOT a mutation on `const hand = reduced ? 0 : …`: every `tween` call site is already gated on
	// `reduced`, so that guard is unreachable defense in depth and no fixture can kill a mutation of
	// it. A mutation that cannot fail is not evidence; listing it would teach us to ignore survivors.
	// NOT a mutation on the land-clean reset at t=1: `handOffset`'s envelope is already zero there,
	// so removing it is an EQUIVALENT mutation and would be reported as a survivor forever. The reset
	// stays as belt-and-braces against a future envelope that does not reach zero; it is not evidence.
	// NOT a mutation on `settleHand`'s `hx = 0; hy = 0;`: leaving them set is EQUIVALENT under the
	// current call graph, because every `place()` outside a tween is preceded by one in the same
	// gesture (which recomputes the offset from zero), and the reduced tiers that place without
	// tweening run with `hand` already at 0. The lines stay as defense against a future path that
	// places cold; a mutation nothing can kill is not evidence.
	['theme', '\t\thand: Number.isFinite(theme.hand) ? Math.min(2, Math.max(0, theme.hand as number)) : 1,', '\t\thand: theme.hand ?? 1,', 'a hostile hand value is not clamped'],
];

const FILE = { stage: 'src/lib/vetrina/stage.ts', guide: 'src/components/studio/present-guide.ts', theme: 'src/lib/vetrina/theme.ts' };
// A mutation is judged by EVERY suite that claims the mechanism, not one of them: the hand rides
// the same `tween` the deictic strokes do, so breaking it has to be visible to whichever suite
// names the broken property.
const SPEC = {
	stage: ['src/lib/vetrina/deictic.test.ts', 'src/lib/vetrina/hand.test.ts', 'src/lib/vetrina/motion.test.ts'],
	guide: ['src/components/studio/present-guide.test.ts'],
	theme: ['src/lib/vetrina/hand.test.ts', 'src/lib/vetrina/theme.test.ts'],
};

// HOW MANY TESTS FAILED, read from vitest's own JSON report file. It used to be parsed out of stdout,
// which vitest 5 no longer writes the report to: every parse threw, the catch read it as a failure, and
// every mutant counted as killed whatever the tests did (checker, #4303). An unreadable report is now an
// error that stops the run, never a kill.
const REPORT = path.join(os.tmpdir(), `mutate-guide-${process.pid}.json`);
function failures(which) {
	fs.rmSync(REPORT, { force: true });
	try {
		execFileSync('npx', ['vitest', 'run', ...SPEC[which], '--reporter=json', `--outputFile=${REPORT}`], { cwd: DOCS, stdio: 'ignore' });
	} catch {
		// A failing test exits non-zero; the report says how many.
	}
	let report;
	try {
		report = JSON.parse(fs.readFileSync(REPORT, 'utf8'));
	} catch (e) {
		throw new Error(`mutate-guide-gestures: no vitest report for ${which} (${e.message}); nothing can be counted`);
	}
	// A file that did not load reports no assertions; `numFailedTestSuites` counts failed `describe` blocks, so a
	// mutant that fails tests raises it too and cannot tell the two apart.
	const broken = (report.testResults ?? []).filter((t) => !t.assertionResults?.length).map((t) => path.basename(t.name));
	if (!(report.numTotalTests > 0) || broken.length) {
		throw new Error(`mutate-guide-gestures: the ${which} suite did not load (${report.numTotalTests} tests; broken: ${broken.join(', ') || 'none'})`);
	}
	return report.numFailedTests;
}

// THE CONTROL: unmutated, every suite loads and passes, or no kill below means anything.
for (const which of new Set(MUTS.map((m) => m[0]))) {
	const n = failures(which);
	if (n !== 0) throw new Error(`mutate-guide-gestures: the unmutated ${which} suite has ${n} failing tests`);
}

const survivors = [];
const notApplied = [];
let killed = 0;
for (const [which, from, to, name] of MUTS) {
	const abs = path.join(DOCS, FILE[which]);
	const orig = fs.readFileSync(abs, 'utf8');
	if (!orig.includes(from)) {
		notApplied.push(name);
		continue;
	}
	fs.writeFileSync(abs, orig.replace(from, to));
	let failed = 0;
	try {
		failed = failures(which);
	} finally {
		fs.writeFileSync(abs, orig);
	}
	if (failed > 0) killed += 1;
	else survivors.push(name);
	process.stderr.write(`${failed > 0 ? 'KILLED ' : 'SURVIVED'}  ${name}\n`);
}
console.log(`\n${MUTS.length} mutations · ${killed} killed · ${survivors.length} survived · ${notApplied.length} did not apply`);
if (survivors.length) console.log(`SURVIVORS:\n  ${survivors.join('\n  ')}`);
if (notApplied.length) console.log(`NOT APPLIED (proves nothing):\n  ${notApplied.join('\n  ')}`);
