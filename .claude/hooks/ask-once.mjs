#!/usr/bin/env node
/**
 * Ask the owner each question once (owner, 2026-12-01, event 59c998c3-1c5b-4d3a-b0b1-a70d5b4dd3c8).
 * One script, two hook events, the rule in tools/ask-once.mjs:
 *   - PreToolUse on AskUserQuestion: a dialog that repeats an earlier one, same question, options
 *     and descriptions, with no `changed:`, is denied before the owner sees it;
 *   - Stop: a reply whose question line an earlier turn already asked, with no `changed: <what>`
 *     line, is blocked once, so the session rewrites it (`stop_hook_active` lets the rewrite end).
 * It FAILS OPEN: a transcript it cannot read lets the question through and says so on stderr,
 * because a missed repeat costs the owner one line and a false block costs a session its turn.
 * Contract: engineering/workflow/communication.md §Questions to the owner, "Asked once".
 */
import fs from 'node:fs';
import { repeatedInDialog, repeatedInReply } from '../../tools/ask-once.mjs';

/** The transcript's last 8 MB, one row per line; a line cut in half at the start is dropped. */
const TAIL = 8 * 1024 * 1024;
function readRows(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - TAIL);
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    const lines = buf.toString('utf8').split('\n');
    if (start > 0) lines.shift();
    return lines.filter(Boolean).flatMap((l) => {
      try {
        return [JSON.parse(l)];
      } catch {
        return [];
      }
    });
  } finally {
    fs.closeSync(fd);
  }
}

const FIX = 'Ask each owner question once (communication.md §Questions to the owner). The owner reads pending items with /queue. Drop the repeat, or, if its facts changed, open with one line: "changed: <what>".';

/** The hook's answer for one event, or '' to let it through. */
function decide(input, rows) {
  if (input.hook_event_name === 'PreToolUse') {
    const repeats = repeatedInDialog(rows, input.tool_input, input.tool_use_id);
    if (!repeats.length) return '';
    return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `${repeats.join('; ')}. ${FIX}` } });
  }
  if (input.hook_event_name !== 'Stop' || input.stop_hook_active) return '';
  // The harness may hand over the reply before the transcript has it.
  const last = input.last_assistant_message;
  const tail = rows.at(-1);
  const tailText = tail?.type === 'assistant' ? (tail.message?.content || []).filter((b) => b?.type === 'text').at(-1)?.text : undefined;
  if (typeof last === 'string' && last && last !== tailText) rows.push({ type: 'assistant', message: { content: [{ type: 'text', text: last }] } });
  const repeats = repeatedInReply(rows);
  return repeats.length ? JSON.stringify({ decision: 'block', reason: `${repeats.join('; ')}. ${FIX}` }) : '';
}

// Every failure, from reading stdin to a malformed old dialog, lets the question through and says so.
try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  process.stdout.write(decide(input, readRows(input.transcript_path)));
} catch (err) {
  console.error(`ask-once: check skipped (${err.message}); the question was not checked`);
}
process.exit(0);
