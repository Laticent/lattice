/**
 * The Feybon symbol for the site's own pages: the small drawing, inline, with its lines in the
 * page's `--brand-bond` (feybon-tokens.generated.css).
 *
 * Not `<img src="/feybon-mark-min.svg">`: that file picks its dark colors with
 * `prefers-color-scheme`. Inside an <img> Chromium and Firefox answer that from the page, but
 * WebKit kept the light answer on a light system, so a visitor who set the site to dark got navy
 * lines on a dark page (docs/e2e/brand-mark.spec.ts). A token is the site's own answer in every browser.
 *
 * The dots are design/logo/feybon-mark-min.svg's; test/unit/tools/brand-kit.test.js fails if they differ.
 * The lines stop short of the dots, so the gap around a dot shows the page and needs no halo color.
 *
 * Pages render this to HTML and ship no script for it. The header gives its drawing an `id`, and the phone
 * menu (NavActions.tsx, which does ship as script on every page) points to it with <use>.
 */
export function BrandMark({ size, className, id }: { size: number; className?: string; id?: string }) {
	return (
		<svg viewBox="0 0 128 128" width={size} height={size} aria-hidden="true" data-brand-mark className={className}>
			<g id={id} fill="none">
				<path className="brand-bond" d="M74.95 23.76L104.24 53.05A12.7 12.7 0 0 0 99.72 57.57L70.43 28.28A12.7 12.7 0 0 0 74.95 23.76ZM104.24 74.95L74.95 104.24A12.7 12.7 0 0 0 70.43 99.72L99.72 70.43A12.7 12.7 0 0 0 104.24 74.95ZM53.05 104.24L23.76 74.95A12.7 12.7 0 0 0 28.28 70.43L57.57 99.72A12.7 12.7 0 0 0 53.05 104.24ZM23.76 53.05L53.05 23.76A12.7 12.7 0 0 0 57.57 28.28L28.28 57.57A12.7 12.7 0 0 0 23.76 53.05Z" />
				<circle cx="64" cy="17.33" r="11" fill="#5B86B8" />
				<circle cx="110.67" cy="64" r="11" fill="#A8628A" />
				<circle cx="64" cy="110.67" r="11" fill="#D08C42" />
				<circle cx="17.33" cy="64" r="11" fill="#7B72C0" />
				<circle cx="64" cy="64" r="14" fill="#C8A040" />
				<circle cx="64" cy="64" r="10.4" stroke="#7A5A10" strokeWidth="1.5" opacity=".55" />
			</g>
		</svg>
	);
}
