# Design

```
browser: app.js, support-views.js, workspace-views.js
   └─ console routes ─► modules/workspace (reads; names, preferences, settings, reviews, feedback)
                    ├─► modules/support   (every case change)
                    ├─► modules/interaction (opening message words)
                    └─► modules/execution (replies as actions)
```

Overviews are queries at request time; there is no projection or cache to go stale or leak. Assistance from records is a pure function (`domain/assist.ts`). Model output comes from existing tasks. Updates are polled.
