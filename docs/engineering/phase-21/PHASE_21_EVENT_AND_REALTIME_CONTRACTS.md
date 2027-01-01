# Updates

No new events and no subscriptions. `GET /api/workspace/changes` returns a hash of the viewer's open cases and unread notifications, or a case's last history number, plus sweep time. The page reports a change and offers reload; it never overwrites input. Interval 15 to 600 seconds (default 30), backing off on failure to four times, paused when hidden or idle ten minutes. State is read fresh each time, so there is nothing to replay or reorder.
