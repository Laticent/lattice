import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// The library's own sender, as installed and patched (docs/patches/README.md). It is not exported, so it is reached by path.
// @ts-expect-error: the file has no types of its own.
import { createActionWireManager } from '../../../../node_modules/@trystero-p2p/core/dist/action-wire.mjs';

/** A data channel whose send buffer is as full as the test says. */
class Channel extends EventTarget {
	readyState = 'open';
	bufferedAmount = 0;
	bufferedAmountLowThreshold = 65_535;
	clear() {
		this.bufferedAmount = 0;
		this.dispatchEvent(new Event('bufferedamountlow'));
	}
	close() {
		this.readyState = 'closed';
		this.dispatchEvent(new Event('close'));
	}
}

function sender() {
	const channel = new Channel();
	const sent: string[] = [];
	const peer = { channel, sendData: (d: Uint8Array) => sent.push(new TextDecoder().decode(d.subarray(36))) };
	const wire = createActionWireManager({ getPeer: () => peer, getPeerIds: () => ['guest'], canReceiveFromPeer: () => true, onPeerError: () => {} });
	const action = wire.makeInternalAction('test');
	return { channel, sent, send: (text: string) => action.send(new TextEncoder().encode(text), 'guest') as Promise<void> };
}

// #4874: on a poor line the buffer can stay full for minutes while the connection is up. A message given up in that time is
// never sent again, and the other side holds back everything that builds on it.
describe('a message behind a full send buffer', () => {
	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => void vi.useRealTimers());

	it('waits for as long as the connection is up, and then goes out', async () => {
		const { channel, sent, send } = sender();
		channel.bufferedAmount = 70_000;
		let end = 'waiting';
		const done = send('one letter').then(
			() => (end = 'sent'),
			(e: Error) => (end = e.message),
		);
		await vi.advanceTimersByTimeAsync(10 * 60_000);
		expect(end).toBe('waiting');
		channel.clear();
		await done;
		expect(end).toBe('sent');
		expect(sent).toEqual(['one letter']);
	});

	it('fails when the connection closes, so nothing waits forever', async () => {
		const { channel, sent, send } = sender();
		channel.bufferedAmount = 70_000;
		const done = expect(send('one letter')).rejects.toThrow('data channel stopped draining');
		await vi.advanceTimersByTimeAsync(0);
		channel.close();
		await done;
		expect(sent).toEqual([]);
	});
});
