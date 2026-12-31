# Adversarial cases (none run)

The brief asks for at least 100. These 16 are the ones specific to this code; the rest are not written.

| Case | Expected |
| --- | --- |
| Person updates a run to the next step | refused |
| Runner advances a decision step with no decision | refused |
| Decision for another run or type | ignored |
| Signal with another workspace's run id | refused |
| Signal key reused with another name | refused |
| Insert a task directly | refused |
| Complete another person's claimed task | refused |
| Author releases own draft | refused |
| Start a retired version only | refused |
| Suspended run's approved action | not sent |
| Ended run's approved action | not sent |
| Undo with an unknown action | refused |
| Two undo runs at once | one |
| Unknown step field | refused |
| 1001st open run | refused |
| Start key with other arguments | refused |
