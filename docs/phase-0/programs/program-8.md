# Program VIII — Independent Assurance and Production Certification (Phase 30)

Status: PROPOSED. Not authorized. No implementing agent may perform this program's assessment.

## Charter

| Element | Content |
|---------|---------|
| Mission and scope | Independently establish whether the system meets approved requirements and is fit for production |
| Exclusions | Fixing what is assessed; regulatory certification |
| Requirements | SR-43–SR-44 |
| Architecture | Reviews the whole; adds nothing |
| Prerequisites | Frozen candidate; appointed assessor independent of implementers (OD-10) |
| Work packages | Phase 30 |
| Data and authority | Assessor owns findings; owner owns the launch decision |
| Security and privacy | Authorized testing scope; synthetic data |
| Reliability and failure | Load, failure injection, recovery |
| Implementation | Assessment plan agreed before testing; criteria not changed after results |
| Verification | Assessor reproduces evidence, not only reads reports |
| Artifacts | verification and security reports, evidence package, risk register, readiness assessment, recommendation; per phase in [work-items.md](work-items.md) |
| Unresolved decisions | Assessor and budget (OD-10) |
| Exit gates | Program VIII row, `06` §4 |
| Risks | No budget or assessor; late discovery of structural defects |
| Change control | A changed candidate is reassessed where affected |

Smaller independent reviews at IG-1, IG-3 and IG-4 are recommended so structural defects are not first found here.

## Phase 30 — Verification, Security Assessment, Launch Certification
- **Scope:** traceability, architecture review, adversarial security, tenant isolation, authorization and policy, AI containment, execution and outcome integrity, evidence, performance, failure and recovery, backup and DR, operations, deployment and rollback, open risks, launch decision.
- **Depends:** all authorized programs. **Work:** WP30.1 plan; WP30.2 assessment; WP30.3 remediation and retest; WP30.4 decision record.
- **Outputs:** verification report, security assessment, test evidence package, risk disposition register, readiness assessment, certification recommendation.
- **Accept when:** every critical requirement has reproduced evidence or an owner-approved exception with expiry; failed gates have recorded remediation; the owner records the decision.

Work items with acceptance evidence for each phase: [work-items.md](work-items.md).
