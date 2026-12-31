# Traceability

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

| Invariants | Mechanism | Test |
| --- | --- | --- |
| I001, I002, I006, I007 | run keeps dataset, version, fingerprint; checks carry evaluator id/version; gate keeps the profile | none |
| I003, I004 | truth source rules (case.ts and `eval_case_guard`) | none |
| I005, I015, I026, I027, I036 | append-only and state triggers | none |
| I008, I009 | run config, reproducibility label | none |
| I010 | metrics.ts, not yet validated | none |
| I011, I012 | warnings, per-class tables | none |
| I013, I034 | gate order and `eval_evidence_guard` | none |
| I014 | judge must differ from target; judge cannot pass critical or high | none |
| I016, I038 | forced row security | none |
| I017 | adapters have no write path to business data (retrieval log excepted) | none |
| I018-I021 | provider adapters, `validatePlan`, knowledge `search`, pure identity rules | none |
| I022, I023 | gate writes only its own table | none |
| I024, I025 | changed-configuration list, per-case digest | none |
| I028 | attack items keep output | none |
| I029, I030, I033 | catalogue rules, this register | none |
| I031, I032 | campaign documents | not started |
| I035 | decided_by, profile, findings | none |
| I037 | classification rules; erasure with the message and deletion by period (evaluation 002) | none |
| I039 | distinct item statuses | none |
| I040 | stated in the assessment | - |
