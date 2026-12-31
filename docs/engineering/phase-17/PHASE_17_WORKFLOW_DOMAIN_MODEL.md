# Domain model

- **Definition:** name, version, up to 20 steps, reason, author. Never edited.
- **Version state:** draft, active, retired. No row means active.
- **Step kinds:** action, approval, wait, decision, signal, task, event, branch, parallel (2 to 8 tasks and signals), end.
- **Run:** definition version and a copy of its steps, arguments, state, step, timer, deadline, start key, subject, used events, suspension, and the run it undoes.
- **History**, **signal**, **task** (open, claimed, completed, expired, cancelled), **fault** (failure count, next try, set aside).

Not modelled: parent and child runs, actions in parallel, output values. A branch can skip any step between it and its target, including an approval step; whoever releases a version is approving its paths. Each action still follows its own approval rule.
