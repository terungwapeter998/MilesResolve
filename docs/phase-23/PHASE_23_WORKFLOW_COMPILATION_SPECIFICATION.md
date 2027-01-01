# Phase 23: compilation (`config-compiler-1`)

1. Check shape, node types, ports, required connections, settings and references.
2. Check cycles and reachability.
3. Each run of `next` connections becomes one block; a node is entered by `next` from one place only.
4. Order blocks so every branch or declined jump points forward, ties broken by node id.
5. A block that is not last ends with an `end` step.
6. Fields are emitted in registry order, so equal drawings give equal bytes.

Refused: `cannot_join`, `cannot_order`, more than 20 steps. These are limits of Phase 17's linear step list.
The version records compiler version and digest. Publication writes the stored steps without recompiling.
Warning only: an action reachable with no approval before it.
