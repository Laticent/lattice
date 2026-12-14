---
"@laticent/lattice": patch
---

The Studio no longer fills the browser console. A deck with no diagrams now logs nothing: the runtime stopped waiting ten seconds for Mermaid in a document with no Mermaid fences, and the `[lattice-runtime] bootstrap` and Mermaid `init OK` lines only print when you ask for them (`localStorage.setItem('lattice-runtime-debug', '1')`, then reload). The bootstrap line still prints in a VS Code preview, where a missing line is how you learn the runtime's script never ran. A diagram that falls back to its source still logs a warning. Firefox also stops warning about the preview's script policy and the WebGL probe, and the preview's "Layout was forced" warning, which Firefox 161 and older logged on every write, now shows up only now and then there (Firefox 162 never logs it).
