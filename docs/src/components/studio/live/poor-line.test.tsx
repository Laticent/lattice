// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { MAX_MESSAGE } from '@/lib/tavola';
import { DECK_TOO_BIG, MAX_DECK_BYTES } from './deck-size';
import { LivePanel } from './LivePanel';
import { LivePill } from './LivePill';
import { IDLE_VIEW, type LiveActions, type LivePerson, type LiveView } from './live-model';

afterEach(cleanup);

const person = (p: Partial<LivePerson>): LivePerson => ({ id: 'a', name: 'Amina', color: 2, role: 'edit', slide: 1, editing: false, mic: 'off', link: { kind: 'local', detail: 'host→host (udp)' }, ...p });
const view = (...others: LivePerson[]): LiveView => ({ ...IDLE_VIEW, status: 'live', isHost: true, people: [person({ id: 'me', name: 'Sam', me: true, role: 'host', link: undefined }), ...others] });
const show = (v: LiveView) =>
	render(
		<>
			<LivePill view={v} onOpen={() => {}} onToggleMic={() => {}} />
			<LivePanel view={v} actions={{} as LiveActions} now={0} />
		</>,
	);

// #4874: the row said "On the same network" while nothing got through.
it('a line that carries nothing is named in the pill, the row and the panel, and no longer called connected', () => {
	show(view(person({ stuck: true }), person({ id: 'b', name: 'Ben' })));
	expect(screen.getByRole('button', { name: 'Live session with Amina, Ben; poor connection to Amina. Open the Live panel' })).toBeTruthy();
	expect(screen.getAllByRole('img', { name: 'Poor connection' })).toHaveLength(1);
	expect(screen.getAllByRole('img', { name: /^On the same network/ })).toHaveLength(1);
	expect(screen.getByRole('status').textContent).toBe("The connection to Amina is poor. Your latest changes may not have arrived yet. They get there on their own once it's better.");
});

it('says nothing when every line carries, or when the person is away (the row says that)', () => {
	show(view(person({}), person({ id: 'b', name: 'Ben', stuck: true, away: true })));
	expect(screen.queryByText(/poor/i)).toBeNull();
	expect(screen.queryByRole('img', { name: 'Poor connection' })).toBeNull();
});

it('a deck over the limit says so on the screen that starts a session, above the button', () => {
	expect(MAX_DECK_BYTES).toBe(MAX_MESSAGE - 1024 * 1024);
	const { rerender } = render(<LivePanel view={IDLE_VIEW} actions={{} as LiveActions} now={0} source={'x'.repeat(MAX_DECK_BYTES + 1)} />);
	const note = screen.getByText(DECK_TOO_BIG.message);
	expect(note.compareDocumentPosition(screen.getByRole('button', { name: 'Start live session' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
	rerender(<LivePanel view={IDLE_VIEW} actions={{} as LiveActions} now={0} source={'x'.repeat(MAX_DECK_BYTES)} />);
	expect(screen.queryByText(DECK_TOO_BIG.message)).toBeNull();
});
