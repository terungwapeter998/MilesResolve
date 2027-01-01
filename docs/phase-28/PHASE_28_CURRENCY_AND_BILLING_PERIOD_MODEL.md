# Currency and periods

One currency per plan version; no conversion anywhere. A change of plan must keep currency and interval.

Periods are `[start, end)` in UTC, computed from the anchor so 31 January yields 28 February then 31 March. Yearly anchored on 29 February falls on 28 February in other years. Trials run whole days; the anchor resets to the trial's end.

Workspaces without a paid period count usage by UTC calendar month.
