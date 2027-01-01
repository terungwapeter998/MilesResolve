# Calendars

Time zone, windows per weekday (several allowed, none across midnight; 24:00 allowed as an end), holidays. No calendar means round the clock. Local times are converted by PostgreSQL's zone data, so clock changes change day length. A target that never falls within about ten years is refused. A warning counts business minutes. Averages in figures are elapsed time.

Calendar edits reach cases at their next retarget. **No time calculation has been tested.**
