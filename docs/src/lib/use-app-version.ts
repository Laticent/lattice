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
