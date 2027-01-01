# Figures

Population: cases created in the window that the reader may see.

| Figure | Definition |
| --- | --- |
| open | not resolved, closed or cancelled, now |
| breached | a response or resolution breach recorded (a reopen clears the resolution mark) |
| first response | first_responded_at minus created_at, elapsed; mean and median over cases that have one |
| resolution | accepted resolution time (resolved_at) minus created_at; reopened cases count their latest |
| without target | no service level was configured |

No data is "not measured", not zero. One row per case, so repeats cannot double count. Not built: category and channel distribution, queue ageing per queue, compliance rate.
