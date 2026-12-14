studio: +179
Breaking the 12 import cycles in docs/src moved shared state into leaf modules: the tours default became its own tiny
chunk (+51), the deck store binds its internals for the vault side (+77), and lente's normalization is its own module.
The reshuffle moved code between chunks (tours +549, live-store −604); the net is 158 to 179 bytes as main moves, and nothing shorter
keeps the cycles broken. The total eager JS of the route did not otherwise change.
