import DesignDemo, { type DesignDemoData } from './DesignDemo';
import VenueDemo, { type VenueDemoData } from './VenueDemo';

// The bodies of the home page's two deferred demos, in ONE lazy chunk: the venue scene's and the
// Thursday scene's slide. LiveDemos.tsx (the eager half) loads this file with a single import() and
// the island's data says which body to draw, so a second demo added no startup JavaScript.

/** What a deferred demo is told: which body to draw, and what its loader says until then. */
export type HomeDemoData = (({ kind: 'venue' } & VenueDemoData) | ({ kind: 'design' } & DesignDemoData)) & { loading: string };

export default function HomeDemo({ data }: { data: HomeDemoData }) {
	return data.kind === 'design' ? <DesignDemo data={data} /> : <VenueDemo data={data} />;
}
