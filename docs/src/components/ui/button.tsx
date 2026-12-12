import { cva, type VariantProps } from "class-variance-authority"
import { Slot } from "radix-ui"
import * as React from "react"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-nowrap transition-all outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        destructive:
          "bg-destructive-mark text-destructive-foreground hover:bg-destructive-mark/90 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40",
        outline:
          "border bg-background shadow-xs hover:bg-accent hover:text-accent-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost:
          "hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9 px-4 py-2 has-[>svg]:px-3",
        xs: "h-6 gap-1 rounded-md px-2 text-xs has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1.5 rounded-md px-3 has-[>svg]:px-2.5",
        lg: "h-10 rounded-md px-6 has-[>svg]:px-4",
        icon: "size-9",
        "icon-xs": "size-6 rounded-md [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-8",
        "icon-lg": "size-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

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

export { Button, buttonVariants }
