import { render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { Toaster } from '@/components/ui/sonner';
import { notify } from '@/lib/notify';
import { renderNotices } from './notices';

// A drawn toast that closes in a file's last moments must not outlive the file. Sonner removes a closed toast 200 ms
// later on a timer its unmount does not clear (`removeToast`, sonner dist/index.mjs:1011), and if jsdom is gone by
// then React throws `ReferenceError: window is not defined` as an unhandled error, which fails the whole run although
// every test passed (merge-queue run 47887743785 ejected #3959 that way). `renderNotices` drains that exit before
// teardown. This file ends on a toast that is still up, so the hook's own dismiss is the last close.
//
// The leak itself needs the worker to outlive the file by 200 ms, which a run does not promise, so this reads its
// precondition: once renderNotices' hooks are done, no closed toast may still be waiting on its removal timer.
// Registered BEFORE renderNotices, so it runs after its hook (vitest runs afterEach last-registered first) and before
// Testing Library's cleanup, which would empty the page either way.
afterEach(() => {
	expect(document.querySelector('[data-sonner-toast]'), 'a closed toast still waits on its removal timer').toBeNull();
});
renderNotices();

it('ends with a drawn toast still up', async () => {
	render(<Toaster />);
	notify('Saved.');
	expect(await screen.findByText('Saved.')).toBeInTheDocument();
});
