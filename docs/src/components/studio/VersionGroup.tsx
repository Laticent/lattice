// Settings › Tours and help › Version: which copy of Feybon this is (lib/running-build.mjs). In the desktop
// app a line above names the app itself, whose version is its own and is the one its update prompt names.

import { Tag } from 'lucide-react';
import * as React from 'react';
import { isDesktop } from '@/lib/host.js';
import { buildLine, runningBuild } from '@/lib/running-build.mjs';
import { WorkspaceGroupLabel } from './panel-shells';

export function VersionGroup() {
	const [build] = React.useState(runningBuild);
	const [app, setApp] = React.useState<string | null>(null);
	React.useEffect(() => {
		if (!isDesktop()) return;
		let alive = true;
		void import('@/lib/platform.js').then((m) => m.appVersion()).then((v) => { if (alive) setApp(v); });
		return () => { alive = false; };
	}, []);
	if (!build) return null;
	return (
		<div className="flex flex-col gap-2">
			<WorkspaceGroupLabel icon={<Tag className="size-3.5" />}>Version</WorkspaceGroupLabel>
			<div data-testid="version" className="flex select-text flex-col gap-0.5 rounded-xl border border-border bg-background px-3 py-2.5">
				{app ? <p className="text-[12.5px] font-semibold text-[var(--text-heading)]">Feybon Studio Desktop {app}</p> : null}
				<p className="text-[12.5px] font-semibold text-[var(--text-heading)]">Feybon {build.version}</p>
				<p className="text-[11px] text-muted-foreground">{buildLine(build)}</p>
			</div>
			<p className="text-[11px] text-muted-foreground">Feybon changes often between versions. The build says exactly which copy you have, so include both when you report a problem.</p>
		</div>
	);
}
