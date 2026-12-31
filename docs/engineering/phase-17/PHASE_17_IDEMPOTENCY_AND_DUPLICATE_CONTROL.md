# Duplicates

| What | Protection |
| --- | --- |
| Start | optional start key, unique per workspace; different request under it is refused; kept with the run |
| Signal | unique key per run; each signal satisfies one step |
| Move | row lock and state checks |
| Task | one per run and step |
| Undo | one live undo run per run |
| Sending | execution's own controls, unchanged |
