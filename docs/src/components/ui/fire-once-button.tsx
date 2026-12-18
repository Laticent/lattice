import * as React from 'react';

// A button that applies a fix fires ONCE: the first press runs `onClick` and disables the button in the same event, so a
// double tap or a double click cannot run it twice (lib/fire-once.js says why, and holds the same rule for the editor's
// lint buttons). The check is a ref, not state: two clicks can land before React re-renders, and state would let both by.
//
// The spent look is the caller's (`disabled:` classes): the toolbar's Fix all ships in the Studio's first HTML, whose
// bytes are budgeted (docs/route-budget.json), so the component adds none of its own. A native `disabled` is what a
// screen reader announces; no `aria-disabled` beside it.
//
// `rearm`:
//   - 'never' (the default): spent until the element is replaced. A card's button goes when its finding changes; give the
//     button a `key` that changes with what it would do, so a new fix gets a fresh button.
//   - 'settled': for a button that stays on screen (a toolbar's Fix all). `onClick` returns a promise, and the button is
//     usable again once it settles; a click before then does nothing.

type Props = Omit<React.ComponentProps<'button'>, 'onClick'> & {
	onClick: (e: React.MouseEvent<HTMLButtonElement>) => unknown;
	rearm?: 'never' | 'settled';
};

export function FireOnceButton({ onClick, rearm = 'never', disabled, className, ...rest }: Props): React.ReactElement {
	const spent = React.useRef(false);
	const [off, setOff] = React.useState(false);
	const live = React.useRef(true);
	React.useEffect(() => {
		live.current = true;
		return () => {
			live.current = false;
		};
	}, []);
	return (
		<button
			type="button"
			{...rest}
			disabled={disabled || off}
			className={className}
			onClick={(e) => {
				if (spent.current) {
					e.preventDefault();
					return;
				}
				spent.current = true;
				setOff(true);
				const out = onClick(e);
				if (rearm === 'settled')
					void Promise.resolve(out).finally(() => {
						spent.current = false;
						if (live.current) setOff(false);
					});
			}}
		/>
	);
}
