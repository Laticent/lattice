// The live preview stands in as its label: a Studio test that asserts shell behavior (text, decks, notices) does not
// load the engine. `vi.mock('@/components/DeckPreview', () => import('@/test/deck-preview.stub'))`.
export default function DeckPreviewStub({ 'aria-label': label }: { 'aria-label'?: string }) {
	return <div data-testid="deck-preview">{label}</div>;
}
