// The desktop app's update prompt. StudioShell imports this on demand, in the desktop app
// only, so the website's bundle never carries it. The work is a seam in platform.js; this
// file only decides what the person sees.
//
// One check per launch, a few seconds after the Studio opens, so it never competes with the
// first render. A newer release raises one sticky notice: "Restart to update" where the
// updater replaces the app (Windows, macOS, the Linux AppImage), "Download" for a deb or rpm
// install, which opens the release page in the browser. No release, no network: no notice.
//
// Plain JavaScript, like platform.js: Node-run tests import it.

import { notify, notifySticky } from './notify';
import { checkForUpdate, installUpdate } from './platform.js';

/**
 * Check once and offer what was found.
 * @param {{ check?: typeof checkForUpdate, install?: typeof installUpdate, open?: (url: string) => void }} [deps] injectable, for the test
 */
export async function offerUpdate(deps = {}) {
	const check = deps.check ?? checkForUpdate;
	const install = deps.install ?? installUpdate;
	// The app sends every outside link to the default browser (lib.rs `on_new_window`).
	const open = deps.open ?? ((url) => window.open(url, '_blank', 'noopener'));
	const offer = await check();
	if (!offer) return;
	if (offer.installsItself) {
		notifySticky(`Lattice Studio ${offer.version} is ready.`, {
			label: 'Restart to update',
			onClick: () => {
				notify('Updating Lattice Studio…');
				void install().then((ok) => { if (!ok) notify('The update failed. Try again later.', { tone: 'error' }); });
			},
		});
		return;
	}
	notifySticky(`Lattice Studio ${offer.version} is out.`, { label: 'Download', onClick: () => open(offer.page) });
}
