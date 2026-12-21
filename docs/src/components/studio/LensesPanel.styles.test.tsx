// The Lenses panel's style check (Lente note §12; the plan's PR 8): Check styles shows the slides that look different once
// the others are dropped, and Approve binds that check's digest into the lens's `styles:`, only when the check ran on the
// deck as it stands.
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { StyleCheck } from '@/lib/lens-style-check';
import { approvalHashV2, catalogFromComponents, openDoc, parseLensRegistry } from '@/lib/lente';
import { latticeCutAdapter } from '../../../../lib/core/lente-cut.mjs';
import { LensesPanel } from './LensesPanel';

const deckOf = (fm: string, list: string[]) => `---\n${fm}\n---\n\n${list.join('\n\n---\n\n')}\n`;
const catalog = catalogFromComponents([{ name: 'title', bucket: 'anchor', function: 'anchor', form: 'bookend' }]);
const fm = 'lenses:\n  brief: { label: "Bottom line", base: none }';
const tagged = ['# Cover', '<!-- @meta{lens=brief} -->\n# The number'];
const DIGEST = `styles1:${'a'.repeat(64)}`;
const found: StyleCheck = { drift: [{ page: 1, differences: ['p: display: none → block, size: 0x0 → 770x36'], entries: [[1, 'p', 'display', 'none', 'block']] }], unpaired: [], compared: 1, digest: DIGEST };
const clean: StyleCheck = { drift: [], unpaired: [], compared: 1, digest: null };

function mount(check: StyleCheck, list = tagged) {
	const onWriteRegistry = vi.fn();
	const onCheckStyles = vi.fn(async (_lensText: string) => check);
	const utils = render(<LensesPanel source={deckOf(fm, list)} slides={list} registry={parseLensRegistry(fm)} catalog={catalog} activeLens="full" onPreview={() => {}} onCheckStyles={onCheckStyles} onWriteRegistry={onWriteRegistry} onTag={() => {}} onRemoveLens={() => {}} />);
	return { ...utils, onWriteRegistry, onCheckStyles };
}
const written = (fn: ReturnType<typeof vi.fn>) => fn.mock.calls.at(-1)?.[1].lenses.find((l: { id: string }) => l.id === 'brief');

describe('LensesPanel: Check styles and Approve (§12)', () => {
	it('shows the differences, and Approve binds their digest, hashed with it', async () => {
		const user = userEvent.setup();
		const { onWriteRegistry, onCheckStyles } = mount(found);
		await user.click(screen.getByRole('button', { name: /Bottom line/ }));
		await user.click(screen.getByRole('button', { name: /^Check styles$/ }));
		expect(onCheckStyles).toHaveBeenCalledTimes(1);
		expect(onCheckStyles.mock.calls[0][0]).toContain('# The number');
		expect(await screen.findByText(/1 slide looks different once the other slides are dropped/)).toBeInTheDocument();
		expect(screen.getByText(/display: none → block, size: 0x0 → 770x36/)).toBeInTheDocument();
		// Said plainly: the view shows something the full deck hides.
		expect(screen.getByText(/Slide 1 shows something the full deck hides/)).toBeInTheDocument();
		await user.click(screen.getByRole('checkbox', { name: /Approve the view with these differences: readers will see what the full deck hides/ }));
		await user.click(screen.getByRole('button', { name: /^Preview$/ }));
		await user.click(screen.getByRole('button', { name: /Approve for readers/ }));
		const lens = written(onWriteRegistry);
		expect(lens.styles).toBe(DIGEST);
		expect(lens.approved).toBe(approvalHashV2(openDoc(latticeCutAdapter, deckOf(fm, tagged)), 'brief', lens));
	});

	it('the failing arm: a check the author did not accept binds nothing, so the export refuses', async () => {
		const user = userEvent.setup();
		const { onWriteRegistry } = mount(found);
		await user.click(screen.getByRole('button', { name: /Bottom line/ }));
		await user.click(screen.getByRole('button', { name: /^Check styles$/ }));
		await screen.findByText(/1 slide looks different/);
		await user.click(screen.getByRole('button', { name: /^Preview$/ }));
		await user.click(screen.getByRole('button', { name: /Approve for readers/ }));
		expect(written(onWriteRegistry).styles).toBeUndefined();
	});

	it('a check that found nothing binds nothing, and Approve with no check binds nothing', async () => {
		const user = userEvent.setup();
		const a = mount(clean);
		await user.click(screen.getByRole('button', { name: /Bottom line/ }));
		await user.click(screen.getByRole('button', { name: /^Check styles$/ }));
		expect(await screen.findByText(/Every kept slide looks the same/)).toBeInTheDocument();
		await user.click(screen.getByRole('button', { name: /^Preview$/ }));
		await user.click(screen.getByRole('button', { name: /Approve for readers/ }));
		expect(written(a.onWriteRegistry).styles).toBeUndefined();
		a.unmount();
		const b = mount(found);
		await user.click(screen.getByRole('button', { name: /Bottom line/ }));
		await user.click(screen.getByRole('button', { name: /^Preview$/ }));
		await user.click(screen.getByRole('button', { name: /Approve for readers/ }));
		expect(written(b.onWriteRegistry).styles).toBeUndefined();
	});

	it('a check the deck has moved past binds nothing: an edit after the check clears it', async () => {
		const user = userEvent.setup();
		const { rerender, onWriteRegistry } = mount(found);
		await user.click(screen.getByRole('button', { name: /Bottom line/ }));
		await user.click(screen.getByRole('button', { name: /^Check styles$/ }));
		await screen.findByText(/1 slide looks different/);
		await user.click(screen.getByRole('checkbox', { name: /Approve the view with these differences/ }));
		const edited = ['# Cover', '<!-- @meta{lens=brief} -->\n# The number, revised'];
		rerender(<LensesPanel source={deckOf(fm, edited)} slides={edited} registry={parseLensRegistry(fm)} catalog={catalog} activeLens="full" onPreview={() => {}} onCheckStyles={async () => found} onWriteRegistry={onWriteRegistry} onTag={() => {}} onRemoveLens={() => {}} />);
		expect(screen.queryByText(/1 slide looks different/)).not.toBeInTheDocument();
		await user.click(screen.getByRole('button', { name: /^Preview$/ }));
		await user.click(screen.getByRole('button', { name: /Approve for readers/ }));
		expect(written(onWriteRegistry).styles).toBeUndefined();
	});
});
