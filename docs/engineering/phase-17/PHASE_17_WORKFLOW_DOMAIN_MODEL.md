# Domain model

- **Definition:** name, version, up to 20 steps, reason, author. Never edited.
- **Version state:** draft, active, retired. No row means active.
- **Run:** definition version and a copy of its steps, arguments, state, step, timer, deadline, start key, suspension, and the run it undoes.
- **History**, **signal**, **task** (open, claimed, completed, expired, cancelled), **fault** (failure count, next try, set aside).

Not modelled: parent and child runs, branches, parallel steps, output values.
