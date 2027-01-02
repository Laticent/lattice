// Settings › Tours and help › Version: which copy of Feybon this is (lib/running-build.mjs). In the desktop
// app a line above names the app itself, whose version is its own and is the one its update prompt names. That line is
// there from the first draw and its number joins it, so nothing below moves.

import { Tag } from 'lucide-react';
import * as React from 'react';
import { buildLine, isTestBuild, runningBuild } from '@/lib/running-build.mjs';
import { useAppVersion } from '@/lib/use-app-version';
import { WorkspaceGroupLabel } from './panel-shells';

export function VersionGroup() {
	const [build] = React.useState(runningBuild);
	const app = useAppVersion();
	if (!build) return null;
	return (
		<div className="flex flex-col gap-2">
			<WorkspaceGroupLabel icon={<Tag className="size-3.5" />}>Version</WorkspaceGroupLabel>
			<div data-testid="version" className="flex select-text flex-col gap-0.5 rounded-xl border border-border bg-background px-3 py-2.5">
				{app !== undefined ? <p className="text-[12.5px] font-semibold text-[var(--text-heading)]">{`Feybon Studio Desktop ${app}`.trim()}</p> : null}
				<p className="text-[12.5px] font-semibold text-[var(--text-heading)]">Feybon {build.version}</p>
				<p className="text-[11px] text-muted-foreground">{buildLine(build)}</p>
				{isTestBuild(build) ? <p className="mt-1.5 text-[11px] text-[var(--text-body)]">This is the test version. Its decks stay on this address; the Studio for your own work is at feybon.studio.</p> : null}
			</div>
			<p className="text-[11px] text-muted-foreground">Many builds share one version number, so the build tells them apart. “Send feedback” adds these lines to your report.</p>
		</div>
	);
}
