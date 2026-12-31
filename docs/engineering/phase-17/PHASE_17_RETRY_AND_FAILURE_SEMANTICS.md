# Retries and failures

**A move that errors:** retried after 30 seconds, doubling to at most an hour; set aside after eight. A person can ask for another try. Errors are not classified.

**An action:** its retries belong to execution. A denied, rejected, expired, cancelled or failed action fails the run. An unknown outcome waits for a person.

**Deadline:** fails the run, except while an action is executing, retrying or unknown.
