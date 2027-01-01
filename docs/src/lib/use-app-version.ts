import * as React from 'react';
import { isDesktop } from './host.js';

/** The desktop app's own version once the app has answered, '' until then. Undefined in a browser, which has no such version. */
export function useAppVersion(): string | undefined {
	const [version, setVersion] = React.useState<string | undefined>(() => (isDesktop() ? '' : undefined));
	React.useEffect(() => {
		if (!isDesktop()) return;
		let alive = true;
		void import('./platform.js').then((m) => m.appVersion()).then((v) => { if (alive) setVersion(v ?? ''); });
		return () => { alive = false; };
	}, []);
	return version;
}

/** Which copy this page is, as its own tag says it (running-build.mjs), for the crash record and the feedback report. */
export const BUILD_TAG = typeof document === 'undefined' ? '' : (document.querySelector<HTMLMetaElement>('meta[name="feybon-build"]')?.content ?? '');

/** The same with the desktop app's own version behind it, once the app has answered. */
export function useVersionLine(): string {
	const app = useAppVersion();
	return app ? `${BUILD_TAG}, desktop app ${app}` : BUILD_TAG;
}
