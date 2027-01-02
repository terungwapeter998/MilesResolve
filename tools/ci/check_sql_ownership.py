"""FF-05: the SQL of a module touches only tables its bounded context owns (architecture/data-ownership.json). Standard
library only.

It reads the text after FROM, JOIN, INTO and UPDATE in modules/*, so it sees schema-qualified names only; SQL assembled from
pieces is not analysed. Platform-kernel tables are open to every module. A deliberate reach into another context is listed
below, by module and table: adding one is a reviewed change.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OWNER = {
    "identity-access": "BC-02 identity-access", "interaction": "BC-03 interaction", "customer": "BC-04 customer",
    "knowledge": "BC-06 knowledge", "ai-runtime": "BC-07 ai-runtime", "interpretation": "BC-08 interpretation",
    "agent-runtime": "agent-runtime", "policy": "policy", "approval": "approval", "execution": "execution", "workflow": "workflow",
    "authorization": "authorization", "evaluation": "evaluation", "evidence": "evidence", "support": "support",
    "workspace": "workspace", "integration": "integration", "configuration": "configuration", "continuity": "continuity", "analytics": "analytics",
    "governance": "governance",
    "reliability": "reliability",
    "commercial": "commercial",
    "developer": "developer",
    "voice": "voice",
}
ALLOWED = {
    # a send reads the approved draft, its approval, its destination and the message it answers
    ("execution", "app.ai_proposal"), ("execution", "app.approval"), ("execution", "app.delivery_endpoint"),
    ("execution", "app.inbound_receipt"),
    ("execution", "app.operation_endpoint"),  # a further action is sent to the endpoint the operator configured
    # an authorization decision reads the action it is about and who is involved
    ("authorization", "app.decision_record"), ("authorization", "app.delegation"), ("authorization", "app.operation"),
    ("authorization", "app.operation_approval"), ("authorization", "identity.principal"),
    ("workflow", "app.decision_record"),  # a decision step reads the decision it waited for
    # a case shows what was received and what was done about it
    ("support", "app.action"), ("support", "app.inbound_receipt"), ("support", "app.operation"),
    # the workspace's overviews are one read-only query across cases, proposals and actions (Phase 21)
    *(("workspace", "app." + t) for t in (
        "ai_proposal", "case_escalation", "case_history", "case_interaction", "case_notification", "case_operation", "case_request",
        "case_resolution", "inbound_connection", "inbound_receipt", "intake_failure", "operation", "support_case", "support_queue",
        "support_queue_member", "support_sweep")),
    # continuity decides where a message belongs from who sent it and what Phase 9 linked, and rebuilds the history of a
    # conversation from what was received and answered (Phase 24). All reads; it writes only its own tables.
    *(("continuity", "app." + t) for t in (
        "case_interaction", "case_operation", "customer_identifier", "inbound_connection", "inbound_receipt",
        "interaction_customer", "interaction_sender", "operation")),
    # analytics rebuilds content-free facts from the records of their owners (Phase 25). Reads only; it writes only its own.
    *(("analytics", "app." + t) for t in (
        "agent_run", "ai_attempt", "ai_proposal", "ai_task", "case_resolution", "continuity_decision", "inbound_connection",
        "inbound_receipt", "integration_installation", "integration_sync", "operation", "policy_decision", "support_case",
        "support_category", "support_queue", "workflow_run", "action", "approval", "case_history", "eval_report", "eval_run",
        "operation_approval", "workflow_approval", "workflow_history")),
    # governance looks for a person's data, previews what its rules would stop, and snapshots who has access (Phase 26).
    # Reads only; it writes only its own tables, and erasure goes through the owner's function.
    *(("governance", "app." + t) for t in (
        "ai_attempt", "ai_proposal", "customer_entity", "customer_fact", "customer_identifier", "inbound_receipt",
        "integration_installation", "interaction_customer", "interpretation", "membership", "operation", "role_assignment",
        "support_case")),
    ("governance", "ai.model"),
}
TABLE = re.compile(r"\b(?:FROM|JOIN|INTO|UPDATE)\s+((?:app|app_private|ai|identity|platform|events|identity_resolution|commercial)\.[a-z_]+)\b")


def check(owners, sources):
    """sources: (module, file name, text)."""
    problems = []
    for module, name, text in sources:
        if module not in OWNER:
            problems.append(f"FF-05 {name}: module '{module}' has no owner in this check")
            continue
        for match in TABLE.finditer(text):
            table = match.group(1)
            owner = owners.get(table)
            if owner is None or owner.startswith(OWNER[module]) or owner == "platform kernel" or (module, table) in ALLOWED:
                continue  # a name that is no table (a function, say) has no owner
            line = text.count("\n", 0, match.start()) + 1
            problems.append(f"FF-05 {name}:{line}: {module} touches {table}, owned by {owner}")
    return problems


def main():
    owners = json.loads((ROOT / "architecture" / "data-ownership.json").read_text(encoding="utf-8"))
    sources = []
    for path in sorted((ROOT / "modules").glob("*/**/*.ts")):
        relative = path.relative_to(ROOT).as_posix()
        parts = relative.split("/")
        if "test" not in parts:
            sources.append((parts[1], relative, path.read_text(encoding="utf-8")))
    problems = check(owners, sources)
    for problem in problems:
        print(problem, file=sys.stderr)
    print(f"SQL ownership: {len(sources)} file(s), {len(problems)} violation(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
