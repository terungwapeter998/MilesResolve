# Independent assessment

**Not independent and not done.** The author of the code wrote every document here, and no review board convened. An independent reviewer should start with the trigger interaction on `app.operation`, the callback intake and the outbound path.

Disagreement worth recording: extending the old guard would keep one place for state rules; adding `h_verification` beside it avoids rewriting untested rules that already work on paper. The second was chosen, at the cost of rules in two functions. Revisit once tests exist.
