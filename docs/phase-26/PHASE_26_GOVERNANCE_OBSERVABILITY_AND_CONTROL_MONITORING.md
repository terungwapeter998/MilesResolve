# Phase 26: monitoring

The Governance screen counts: requests and incidents past their date, register entries and holds past review, approved
controls with no evidence in a year, controls whose latest evidence failed, and access decided for revocation but active.

The worker publishes `mr_governance_findings{finding}` for four of them, counts only, and one alert
(`PrivacyObligationOverdue`) covers overdue requests and notifications.

Not built: checking that the enforcement triggers are present and working, counts of refusals caused by them on a dashboard,
continuous control tests.
