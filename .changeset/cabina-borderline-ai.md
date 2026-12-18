---
---

The command center reads a borderline stop word with a small model before it asks the owner: `node tools/cabina/borderline.mjs`. A clear stop holds, a confident "not a stop" (0.9 or more) approves nothing and goes back in the merge question, and anything else asks the owner once. Every verdict is recorded by event id. The merge gate and arm-batch never call the model.
