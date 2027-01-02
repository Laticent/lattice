import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { type TermRecord, TermsEditor } from './TermsEditor';

// The deck-scope Terms editor over `terms:`. It commits
// the WHOLE registry on blur / add / remove / silence; the serialization is covered in
// front-matter.test.ts (`setFrontMatterTerms`).

const speak = vi.hoisted(() => vi.fn(async () => ({ ok: true })));
vi.mock('./read-aloud', () => ({ speakLinePreview: speak }));

const map = (o: Record<string, TermRecord>) => new Map(Object.entries(o));

describe('TermsEditor', () => {
	it('seeds one list from the registry and shows an empty-state hint when none', () => {
		const { rerender } = render(<TermsEditor terms={new Map()} deck="" onChange={() => ''} />);
		expect(screen.getByText(/No terms yet/i)).toBeTruthy();
		rerender(
			<TermsEditor
				terms={map({ CRO: { expansion: 'chief revenue officer' }, Derby: { pronounce: 'Darby' } })}
				deck=""
				onChange={() => ''}
			/>,
		);
		expect(screen.getByDisplayValue('CRO')).toBeTruthy();
		expect(screen.getByDisplayValue('chief revenue officer')).toBeTruthy();
		expect(screen.getByDisplayValue('Darby')).toBeTruthy();
	});

	it('commits a pronunciation beside the meaning it keeps', () => {
		const onChange = vi.fn();
		render(<TermsEditor terms={map({ EBITDA: { expansion: 'earnings before interest' } })} deck="" onChange={onChange} />);
		const say = screen.getByLabelText('Say it as');
		fireEvent.change(say, { target: { value: 'ee bit dah' } });
		fireEvent.blur(say);
		expect(onChange).toHaveBeenCalledWith([['EBITDA', { expansion: 'earnings before interest', pronounce: 'ee bit dah' }]], '');
	});

	it('saves a term when its panel closes with the caret still in the field', () => {
		const onChange = vi.fn();
		const { unmount } = render(<TermsEditor terms={map({ Derby: { pronounce: 'Dar' } })} deck="" onChange={onChange} />);
		fireEvent.change(screen.getByLabelText('Say it as'), { target: { value: 'Darby' } });
		unmount();
		expect(onChange).toHaveBeenCalledExactlyOnceWith([['Derby', { pronounce: 'Darby' }]], '');
	});

	it('adds a term with a definition', () => {
		const onChange = vi.fn();
		render(<TermsEditor terms={new Map()} deck="" onChange={onChange} />);
		fireEvent.click(screen.getByRole('button', { name: /add term/i }));
		fireEvent.change(screen.getByLabelText('Term'), { target: { value: 'ARR' } });
		fireEvent.change(screen.getByLabelText('Stands for'), { target: { value: 'annual recurring revenue' } });
		const def = screen.getByLabelText('Definition');
		fireEvent.change(def, { target: { value: 'Revenue that recurs yearly.' } });
		fireEvent.blur(def);
		expect(onChange).toHaveBeenCalledWith([['ARR', { expansion: 'annual recurring revenue', definition: 'Revenue that recurs yearly.' }]], '');
	});

	it('silences a term, and an untouched deck is never rewritten by a focus change', () => {
		const onChange = vi.fn();
		render(<TermsEditor terms={map({ '🎯': { pronounce: 'target' } })} deck="" onChange={onChange} />);
		fireEvent.blur(screen.getByLabelText('Say it as')); // no edit: nothing to write
		expect(onChange).not.toHaveBeenCalled();
		fireEvent.click(screen.getByRole('button', { name: /silence 🎯/i }));
		expect(onChange).toHaveBeenCalledWith([['🎯', { pronounce: '' }]], '');
	});

	it('an echo of identical content does not clobber an in-progress edit', () => {
		const same = () => map({ CRO: { expansion: 'chief revenue officer' } });
		const { rerender } = render(<TermsEditor terms={same()} deck="" onChange={() => ''} />);
		const exp = screen.getByDisplayValue('chief revenue officer');
		fireEvent.change(exp, { target: { value: 'chief revenue offi' } });
		rerender(<TermsEditor terms={same()} deck="" onChange={() => ''} />);
		expect(screen.getByDisplayValue('chief revenue offi')).toBeTruthy();
	});

	it('re-seeds for two registries that would collide without the field separator', () => {
		const { rerender } = render(<TermsEditor terms={map({ AB: { pronounce: 'C' } })} deck="" onChange={() => ''} />);
		rerender(<TermsEditor terms={map({ A: { pronounce: 'BC' } })} deck="" onChange={() => ''} />);
		expect(screen.getByDisplayValue('A')).toBeTruthy();
		expect(screen.getByDisplayValue('BC')).toBeTruthy();
	});

	it('removing a row commits the rest at once', () => {
		const onChange = vi.fn();
		render(<TermsEditor terms={map({ CRO: { expansion: 'chief revenue officer' }, GTM: { pronounce: 'go to market' } })} deck="" onChange={onChange} />);
		fireEvent.click(screen.getByRole('button', { name: /remove CRO/i }));
		expect(onChange).toHaveBeenCalledWith([['GTM', { pronounce: 'go to market' }]], '');
	});

	it('plays the term the way a slide says it, uncommitted edits included', async () => {
		speak.mockClear();
		render(<TermsEditor terms={map({ EBITDA: { expansion: 'earnings before interest' } })} deck="" onChange={() => ''} />);
		fireEvent.change(screen.getByLabelText('Say it as'), { target: { value: 'ee bit dah' } }); // not blurred
		fireEvent.click(screen.getByRole('button', { name: /hear EBITDA/i }));
		await waitFor(() => expect(speak).toHaveBeenCalledWith('ee bit dah', undefined));
	});

	it('names the deck its rows came from, and after its own save the deck with that save', () => {
		const onChange = vi.fn((_: unknown, on: string) => `${on}+saved`);
		const terms = map({ CRO: { expansion: 'chief revenue officer' } });
		const editor = (t: typeof terms, deck: string) => <TermsEditor terms={t} deck={deck} onChange={onChange} />;
		const { rerender } = render(editor(terms, 'deck 1'));
		rerender(editor(terms, 'deck 2')); // the same terms in a newer deck
		const say = screen.getByLabelText('Say it as');
		fireEvent.change(say, { target: { value: 'see row' } });
		fireEvent.blur(say);
		expect(onChange.mock.calls.at(-1)?.[1]).toBe('deck 2');
		// Saved again before the Studio has drawn the first save.
		fireEvent.click(screen.getByRole('button', { name: /silence CRO/i }));
		expect(onChange.mock.calls.at(-1)?.[1]).toBe('deck 2+saved');
	});

	it('keeps words not saved yet when terms arrive from elsewhere, and saves them beside those', () => {
		const onChange = vi.fn((_: unknown, on: string) => on);
		const editor = (t: ReturnType<typeof map>, deck: string) => <TermsEditor terms={t} deck={deck} onChange={onChange} />;
		const { rerender } = render(editor(map({ CRO: { expansion: 'chief revenue officer' }, ARR: { expansion: 'recurring' } }), 'deck 1'));
		const says = () => screen.getAllByLabelText('Say it as') as HTMLInputElement[];
		fireEvent.change(says()[0], { target: { value: 'see row' } });
		fireEvent.click(screen.getByRole('button', { name: /add term/i })); // a row with nothing in it yet
		rerender(editor(map({ GTM: { expansion: 'go to market' }, CRO: { expansion: 'chief revenue officer' } }), 'deck 2')); // GTM added, ARR removed
		expect(says().map((i) => i.value)).toEqual(['', 'see row', '']);
		fireEvent.blur(says()[1]);
		expect(onChange).toHaveBeenCalledExactlyOnceWith([['GTM', { expansion: 'go to market' }], ['CRO', { expansion: 'chief revenue officer', pronounce: 'see row' }]], 'deck 2');
		rerender(editor(map({ GTM: { expansion: 'go to market' } }), 'deck 3')); // saved words follow the deck
		expect(says()).toHaveLength(2);
	});
});
