# Phase 24: test strategy

Pure rules exhaustively by unit test (`apps/test/continuity.test.ts`); invariants and routes against a throwaway
PostgreSQL (`run_continuity_tests.py`), including two real concurrency races. Test fixtures write identity links and
messages directly, bypassing Phases 8 and 9. Not covered: Phase 18 send path, worker process, screen, load, failure
injection, end-to-end journeys.
