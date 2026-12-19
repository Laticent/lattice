studio: +1

DeleteBtn's 3 s disarm timer moves into the shared `useDisarmAfter` hook in `delete-btn.tsx`, which the Foundry's close X
and Fields toggle now use too. Measured by CI's check-route-budget on 7dfd9b0.
