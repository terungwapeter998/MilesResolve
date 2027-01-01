# Phase 25: language and runtime

**Decision: TypeScript and PostgreSQL SQL only. No new service and no new dependency.**

| Candidate | Would serve | Why not now |
|---|---|---|
| Python | forecasting, causal methods | Two forecasting methods and five statistical formulas are a few dozen lines; no model library is used |
| Go or Rust | heavy projection | The work is set-based SQL inside the database; no bottleneck has been measured |
| Column store or warehouse | large scans | No volume figures exist to justify a second copy of tenant data |
| Spreadsheet and PDF libraries | file export | A stored zip and a text PDF are small; their limits are listed below |

Limits accepted with the hand-written files: no styling, column widths or charts in the spreadsheet; the PDF is fixed-width
Latin-1 text, other characters shown as `?`.

Reconsider when: one workspace's rebuild exceeds a minute, analytical queries measurably slow transactions, or a
forecasting or causal method needs a real library. None of this has been benchmarked.
