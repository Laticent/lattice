playground: +5

`setStatusLine` closes the phone's error detail when the status is clean (`if (!err) setErrorOpen(false)`), so the next
error shows the badge rather than opening the detail by itself. Measured by CI's check-route-budget on 4e14a0d.
