# Verification report

**No test, typecheck, lint, migration or script of the platform was run**, by instruction to build first.

Written: `apps/test/commercial.test.ts`, 5 tests (arithmetic, overage, proration, signatures, provider outcomes). No database, route or trigger tests exist.

Commands for the test campaign:

```
npx tsc --noEmit
node --test apps/test/commercial.test.ts
node --test modules/identity-access/test/catalogue-parity.test.ts
python tools/ci/check_sql_ownership.py
python security/tests/rls/run_rls_tests.py
```
