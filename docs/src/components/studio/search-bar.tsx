import type * as React from 'react';
import { type OpenGate, useGateOpen } from './open-gate';

// The two parts of the Studio's header that change while search is open. Each listens to search's gate itself and takes
// what it draws as elements the shell already made, so opening search renders these, not the Studio (open-gate.tsx).
// A phone's search is a sheet over the page: its header never changes.

type SearchPart = { search: OpenGate; mobile: boolean; children: React.ReactNode };

export function SearchBar({ search, mobile, className, children }: SearchPart & { className: (searching: boolean) => string }) {
	return <header className={className(useGateOpen(search) && !mobile)}>{children}</header>;
}

/** The controls right of the search field, or `instead` while it is open. */
export function WhileSearching({ search, mobile, instead, children }: SearchPart & { instead: React.ReactNode }) {
	return useGateOpen(search) && !mobile ? instead : children;
}
