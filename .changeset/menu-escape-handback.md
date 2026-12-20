---
---

On a phone-width Studio, Escape now closes the Menu the moment it comes back from the Library. Before, an Escape pressed in the first moments after the Library closed went to the closing Library instead, and the Menu stayed open: for up to 150 ms in every case, and until the Library finished leaving (up to 1.7 s on WebKit) when the Library was closed just after it opened.

Radix's dismissable layer gave Escape to the highest layer it had rendered, and a layer learns it is the highest only on the render after its own mount. A modal layer that opened again before its exit finished also kept its old place in the stack, under a layer opened since. The docs install now patches `@radix-ui/react-dismissable-layer` 1.2.4 to read the highest layer when the key arrives and to move a reopened modal layer to the top (`docs/patches/`).
