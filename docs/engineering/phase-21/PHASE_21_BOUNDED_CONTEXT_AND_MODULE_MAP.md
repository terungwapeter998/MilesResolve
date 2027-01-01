# Modules

| Module | Owns |
| --- | --- |
| support | cases, requests, mentions, drafts, notifications, sweep time |
| workspace | names, preferences, settings, quality reviews, assistance feedback, metric definitions |

Neither imports another module; the console composes them. `workspace` reads tables of support, execution, interaction and AI by SQL, read only, under their row security. This is the one deliberate cross-module access: overviews join them in one query.
