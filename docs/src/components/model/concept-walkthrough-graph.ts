/**
 * The concepts hero's graph (ConceptWalkthrough.astro): its nodes, edges and the
 * pose math. One source for both renders: the server draws the opening pose into
 * the markup, so the first paint is already Act 1, and the script animates from it.
 */
export type GNode = { id: string; l: string; s: string; c: string; keep: boolean;
  x: number; y: number; z: number; dx: number; dy: number; dz: number };
export type GEdge = { a: string; b: string; kind: string };

export const NODES: GNode[] = [
  { id: 'purpose', l: 'Purpose', s: 'the point', c: 'axis', keep: false, x: -250, y: -150, z: -10, dx: -380, dy: -240, dz: -40 },
  { id: 'layout', l: 'Layout', s: 'the join', c: 'form', keep: true, x: -80, y: -158, z: 40, dx: 0, dy: -150, dz: 60 },
  { id: 'content', l: 'Content', s: 'what fills it', c: 'axis', keep: false, x: 95, y: -150, z: -10, dx: 320, dy: -230, dz: -40 },
  { id: 'theme', l: 'Theme', s: 'the look', c: 'axis', keep: false, x: 255, y: -145, z: -35, dx: 450, dy: -150, dz: -60 },
  { id: 'frame', l: 'Frame', s: 'slicer', c: 'noun', keep: true, x: -165, y: 35, z: -140, dx: 0, dy: -20, dz: -150 },
  { id: 'cell', l: 'Cell', s: 'slot', c: 'noun', keep: true, x: -35, y: 100, z: -25, dx: 0, dy: 40, dz: -15 },
  { id: 'tile', l: 'Tile', s: 'filler', c: 'noun', keep: true, x: 80, y: 155, z: 85, dx: 0, dy: 100, dz: 120 },
  { id: 'bucket', l: 'Bucket', s: 'grouping', c: 'group', keep: false, x: 255, y: 80, z: -75, dx: 450, dy: 150, dz: -90 },
];

export const EDGES: GEdge[] = ([
  ['purpose', 'layout', 'ortho'], ['layout', 'content', 'ortho'], ['content', 'theme', 'ortho'],
  ['layout', 'frame', 'struct'], ['layout', 'cell', 'struct'], ['layout', 'tile', 'struct'],
  ['frame', 'cell', 'struct'], ['cell', 'tile', 'struct'], ['tile', 'cell', 'struct'],
  ['layout', 'purpose', 'join'], ['layout', 'theme', 'join'], ['layout', 'bucket', 'join'],
] as const).map(([a, b, kind]) => ({ a, b, kind }));

/** The opening pose: the graph's tilt and turn before any drill, drag or idle turn. */
export const OPEN_RX = -8;
export const OPEN_RY = 18;

const byId: Record<string, GNode> = Object.fromEntries(NODES.map((n) => [n.id, n]));

/** A node's point at drill depth d (0 = the lattice, 1 = drilled into Layout). */
export function gpos(n: GNode, d: number) {
  return { x: n.x + (n.dx - n.x) * d, y: n.y + (n.dy - n.y) * d, z: n.z + (n.dz - n.z) * d };
}

/** A node card's style: placed on its point and counter-rotated (billboard) so it faces the viewer. */
export function nodeStyle(n: GNode, d: number, rx: number, ry: number) {
  const q = gpos(n, d);
  return {
    opacity: String(n.keep ? 1 : (1 - d) * (1 - d)),
    transform: `translate3d(${q.x}px,${q.y}px,${q.z}px) rotateY(${-ry}deg) rotateX(${-rx}deg) translate(-50%,-50%)`,
  };
}

/** An edge's style: a bar from node a's point toward node b's. */
export function edgeStyle(e: GEdge, d: number) {
  const A = gpos(byId[e.a], d), B = gpos(byId[e.b], d);
  const dx = B.x - A.x, dy = B.y - A.y, dz = B.z - A.z;
  return {
    width: Math.hypot(dx, dy, dz) + 'px',
    transform: `translate3d(${A.x}px,${A.y}px,${A.z}px) rotateY(${Math.atan2(-dz, dx) * 180 / Math.PI}deg) rotateZ(${Math.atan2(dy, Math.hypot(dx, dz)) * 180 / Math.PI}deg)`,
    opacity: String(e.kind === 'struct' ? (0.45 + 0.55 * d) : (1 - d)),
  };
}

/** The graph's own transform; scale fits the graph to the stage width. */
export function graphTransform(rx: number, ry: number, scale: number) {
  return `rotateX(${rx}deg) rotateY(${ry}deg) scale(${scale})`;
}

/** The fit scale for a stage width: the script measures it; the CSS default computes the same from --cw-w. */
export const fitScale = (stageWidth: number) => Math.max(0.4, Math.min(0.8, stageWidth / 620));

/** The caption per phase: 0 the lattice, 1 drilling in, 2 the slide. The markup opens on CAPS[0]. */
export const CAPS = [
  '<span class="cw-cap-lead">Scroll</span> — the concept lattice, a 3D map of the model. Keep scrolling to drill into <b>Layout</b>.',
  '<span class="cw-cap-lead">Drilling in</span> — the other decisions fall away; <b>Layout</b> opens into <b>Frame · Cell · Tile</b>.',
  '<span class="cw-cap-lead">The slide</span> — those layers are a real slide’s z-planes, assembling into one composed slide.',
];
