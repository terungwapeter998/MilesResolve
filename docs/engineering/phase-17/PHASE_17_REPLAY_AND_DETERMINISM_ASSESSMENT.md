# Replay

Nothing is replayed: state is stored, not rebuilt from history. `next()` is a pure function of current facts. No model or external call happens inside a move.
