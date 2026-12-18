import type { BrowserContext } from '@playwright/test';

/**
 * Log every request the page's content security policy REFUSED that names `host`, from the page and every frame in the
 * context, into `log` as `(refused) <url>`. Call before the first navigation.
 *
 * Under the site's strict policy (#4042) a request to an outside host is refused before the network, so a request log
 * alone stays empty whether or not our code tried. The browser still fires `securitypolicyviolation` for the attempt,
 * so an oracle that also reads these fails when our code builds an outside address, not only when one gets through.
 */
export async function logPolicyRefusals(context: BrowserContext, host: string, log: string[]): Promise<void> {
	await context.exposeBinding('__latticePolicyRefused', (_source, url: string) => {
		if (String(url).includes(host)) log.push(`(refused) ${url}`);
	});
	await context.addInitScript(() => {
		addEventListener(
			'securitypolicyviolation',
			(e) => {
				const report = (window as unknown as { __latticePolicyRefused?: (u: string) => void }).__latticePolicyRefused;
				report?.(String((e as SecurityPolicyViolationEvent).blockedURI));
			},
			true,
		);
	});
}
