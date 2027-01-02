studio: +72

The slide map's preview pool now waits for a slow slide before it asks for its still picture, so the pool that every
Studio page loads gained that wait. The checks it makes stay in `pool-capture.ts`, which loads on the first still.
