// Google Analytics 4 for the public site, in cookieless mode. ES5, because it runs in the <head> of every page,
// old browsers included. src/plugins/analytics.mjs fills in the ID and the host, minifies it and injects it.
//
// THREE RULES, and why (engineering/decisions/2026-12-06-site-analytics.md):
//   1. It runs only on the production host, and only for people. Local dev, the e2e build on localhost and the PR
//      previews never load Google's tag, so no preview pollutes the numbers. A browser a robot drives
//      (`navigator.webdriver`) loads nothing either: CI probes the live site (the iOS Safari suite's baseline arm),
//      and those visits must not count or weigh on that arm's memory reading.
//   2. Consent is DENIED before the tag loads and is never asked for. Google sets no cookie and gets
//      cookieless pings. It models no missing users for a site this size (it needs 1,000 consenting users a day), so
//      every page load counts as a new visitor; the owner accepted page counts only. A later banner grants it with one
//      `gtag('consent', 'update', { analytics_storage: 'granted' })`.
//   3. It never loads on a sign-in return. The Studio's OpenRouter sign-in comes back with `?code=…` (or `?error=…`)
//      in the URL, and Google records the full address, query included: measured, its tag ignores a `page_location`
//      override on the page views it sends by itself. So that page load sends Google nothing, and neither does the
//      next one when it came from there: Google records the referrer too, and the Studio can leave the code in its
//      URL (an exchange still in flight, or OpenRouter unreachable). Google drops the part after `#` on its own.
// biome-ignore lint/correctness/noUnusedVariables: called by the inlined script src/plugins/analytics.mjs builds.
function analytics(id, host) {
	var signIn = /[?&](?:code|error)=/;
	if (location.hostname !== host || navigator.webdriver || signIn.test(location.search) || signIn.test(document.referrer.split('#')[0])) return;
	window.dataLayer = window.dataLayer || [];
	window.gtag = function () {
		// biome-ignore lint/complexity/noArguments: Google's tag reads each entry as an Arguments object; an array is ignored.
		window.dataLayer.push(arguments);
	};
	window.gtag('consent', 'default', {
		ad_storage: 'denied',
		ad_user_data: 'denied',
		ad_personalization: 'denied',
		analytics_storage: 'denied',
	});
	window.gtag('set', 'ads_data_redaction', true);
	window.gtag('js', new Date());
	window.gtag('config', id);
	var tag = document.createElement('script');
	tag.async = true;
	tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + id;
	document.head.appendChild(tag);
}
