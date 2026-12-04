studio: +9700
playground: +8100
home: +6100
components: +6200
getting-started: +6500
The December docs routine dependency group (#3735, landed in #3787). Most of it is radix-ui 1.5 → 1.8:
the shared Radix chunk +4.2 KB gz on every route, plus tooltip, select and popover (about +1.1 KB). That
release gives single-select toggle groups the radiogroup role screen readers expect. The rest is
lucide-react 1.18 → 1.87 (createLucideIcon +0.8 KB) and tailwind-merge 3.6 → 3.7 (utils +0.6 KB).
Numbers measured locally against main d061dd6 (measure-route-base.sh), rounded up.
Given back first: React 19.3 (+8.4 to +8.7 KB on every route, past two ceilings) and
react-resizable-panels 4.27 (+6.7 KB on studio and playground) stay on main's versions.
