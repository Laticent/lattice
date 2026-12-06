studio: +34
playground: +36
home: +36
components: +36
getting-started: +36

The feedback sheet's and crash report's GitHub links stop their click before Google Analytics sees it
(`keepFromAnalytics` in `docs/src/lib/feedback-issue.ts`): GA's outbound-click event sent the full link,
and its query carries what the user typed. The handler rides in the shared chunk the site's nav loads on
every route. Nothing to give back: it is one exported function and two `onClick`/`onAuxClick` props.
