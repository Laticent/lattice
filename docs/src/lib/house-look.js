// THE HOUSE LOOK FOR A MESSAGE THAT CANNOT COUNT ON THE SITE'S STYLE SHEET: the offline page, the Stage window before its
// deck is in, a player that did not load. One set of values, so these never drift into the browser's own font and colors.
//
// Inside a page of ours, write `house('accent')`: the person's palette, or this value when no style sheet came. A document
// with no palette of its own takes `HOUSE` directly. The values are the site's default palette, and house-look.test.ts
// fails when they differ from styles/feybon-tokens.generated.css.

export const HOUSE = {
	light: {
		bg: '#FAF7F2',
		'bg-alt': '#F3EDE4',
		border: '#8F887D',
		'text-heading': '#1E1A15',
		'text-body': '#544639',
		accent: '#7A5A10',
		'on-accent': '#FFFFFF',
	},
	dark: {
		bg: '#15110D',
		'bg-alt': '#1E1A15',
		border: '#716454',
		'text-heading': '#FAF7F2',
		'text-body': '#D6C4A8',
		accent: '#C8A040',
		'on-accent': '#1E1A15',
	},
};

/** The site's two faces by name, then what stands in when they cannot load. */
export const HOUSE_BODY = "Outfit,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif";
export const HOUSE_DISPLAY = "'Playfair Display',Georgia,'Times New Roman',serif";

/**
 * A color of the page's palette, with the house value behind it.
 * @param {keyof typeof HOUSE.light} token
 */
export const house = (token) => `var(--${token},light-dark(${HOUSE.light[token]},${HOUSE.dark[token]}))`;

/** The body face of the page, with the same stand-ins. */
export const houseFont = `var(--font-body,${HOUSE_BODY})`;

/** The site's button: 44 px tall, a full touch target, 6 px corners, 14 px at weight 500. */
export const HOUSE_BUTTON = 'display:inline-flex;align-items:center;justify-content:center;gap:8px;box-sizing:border-box;min-height:44px;padding:10px 16px;border-radius:6px;font-size:14px;font-weight:500;line-height:24px;cursor:pointer;text-decoration:none;';
