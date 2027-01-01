# Phase 25: export

- Needs analytics.export at the moment of export, and again for a scheduled result's download.
- Only computed tables, never raw records. At most 1,000 points per measure, 20 measures.
- CSV cells starting `= + - @`, tab or return are prefixed; spreadsheet cells are inline text or numbers, never formulas;
  PDF text is escaped.
- File names come from the registry or the report name with other characters replaced.
- Every file is logged per measure. The log cannot be edited.
- Nothing is sent outside. Once downloaded, a file is outside the product's control; no watermark or expiry.
