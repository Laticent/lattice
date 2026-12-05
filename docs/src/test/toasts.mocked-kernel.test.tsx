import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Toaster } from '@/components/ui/sonner';

// A file that mocks the notify kernel without `__resetNotify` (ChatCost.test.tsx does) and still mounts the real
// Toaster: the setup's resetToasts runs here, and must pass over the missing export instead of failing the test.
vi.mock('@/lib/notify', () => ({ notify: () => {} }));

it('a file that mocks the kernel and mounts the real Toaster survives the per-test toast reset', () => {
	render(<Toaster />);
	// Sonner's injected style is what tells the setup hook to run the reset at all.
	expect(document.head.innerHTML).toContain('[data-sonner-toaster]');
});
