---
origin: 3581
priority: P2
recorded: 2026-12-11
area: website
severity: low
swimlane: engineering/decisions/2026-12-11-studio-csp.md §4
deferred: large — three heavy runtimes enter the docs build (web-llm alone is 6.0 MB of JavaScript, 2.1 MB gzipped), each a new npm dependency with its own build and offline story, and none of it can be verified past model load in this sandbox (WebGPU needs a real device, HARD RULE #23)
source: https://github.com/Laticent/lattice/issues/3581
---

# Self-host the on-device runtimes, so script-src stays 'self'

why now   — the Studio's strict policy (#3581 slice C) admits the three on-device runtimes from
            jsDelivr by PINNED package path (docs/scripts/csp.mjs IMPORTED_RUNTIMES), not by host. That
            closes the open-CDN hole, but the page still runs code from a third party, and one path
            floats: both transformers bundles import `onnxruntime-common/+esm` with no version, so
            what that one path serves follows the package's latest release. Self-hosted, every
            runtime is a same-origin chunk, `script-src` names no CDN, and only the model weights
            (huggingface.co, *.hf.co) stay remote.
where     — docs/src/components/studio/ai/mastro-model.js (WEBLLM_URL, TRANSFORMERS_URL),
            docs/src/playground/voice-model.js (KOKORO_URL), kokoro-worker.js;
            docs/scripts/csp.mjs IMPORTED_RUNTIMES; test/unit/docs/no-cdn-runtime.test.js.
cost      — measured 2026-12-11 on jsDelivr (raw / gzip -9):
            web-llm 0.2.89 +esm: 6,034 KB / 2,140 KB (npm unpacked 14.1 MB)
            transformers 4.3.2: +esm 448 KB / 125 KB, dist/transformers.web.js 1,132 KB / 221 KB,
              onnxruntime-web webgpu bundle 115 KB / 38 KB, plus its wasm
            kokoro-js 1.2.1 +esm: 11 KB / 4 KB, on transformers 3.5.1 (451 KB / 117 KB)
              and phonemizer 1.2.1 (1,314 KB / 678 KB); npm unpacked 29.7 MB
            All load on demand only, so no route's eager bytes change.
done when — the three imports are same-origin chunks (or vendored files) loaded on demand, the
            onnxruntime wasm is served from our origin, IMPORTED_RUNTIMES is empty, and the
            sanctioned CDN imports in no-cdn-runtime.test.js are gone. Model weights stay on
            Hugging Face.
verify    — the Studio's on-device chat, embedder and voice load under the policy with no
            refusal (docs/e2e/site-csp.spec.ts), and the route budgets hold (check-route-budget).
