# Test strategy

The owner designs the tests. Suggested order:

1. The code compiles and the migration applies, fresh and as an upgrade.
2. **Existing action sending still works with no rule** (the claim query and a trigger changed).
3. Enforcement: nothing is sent without a release; a release is used once.
4. Self-approval, delegated approval, approver losing the role.
5. Cross-workspace access on every table.
6. Revocation and rule change between grant and use.
7. Concurrent votes, grants and claims.
8. Properties: removing a permission, approval or factor never produces a permit.
