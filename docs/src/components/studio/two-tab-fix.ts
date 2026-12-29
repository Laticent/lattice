// Which way this page saves beside other tabs (#4618). The fix is on only where we can tell this is a computer. A phone or
// tablet can stop a tab before its save lands, and there the fix did not do better than the old way on the iPhone Simulator,
// so those keep the old way exactly. The full repair (#4617) replaces both ways, and this file with them.

const nav = (): Partial<Navigator> => (typeof navigator === 'undefined' ? {} : navigator);

/** Windows, or a device that reports no touch points. An iPad says it is a Mac, and Android asking for desktop sites says it is
 *  Linux, but both report touch points. A Linux laptop or Chromebook with a touch screen looks the same, so it is off there too. */
export function surelyComputer({ userAgent = '', platform = '', maxTouchPoints = 0 } = nav()): boolean {
	if (/iPhone|iPad|iPod|Android|Mobile|Windows Phone/i.test(userAgent) || /^(iPhone|iPad|iPod)/.test(platform)) return false;
	return /Windows NT/.test(userAgent) || maxTouchPoints === 0;
}

/** Read once, as the page starts, so a page never changes its way halfway. */
export const twoTabFix = surelyComputer();
