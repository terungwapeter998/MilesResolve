// The data inventory: every table of the platform, what kind of data it holds and what removes it. A table missing here is
// treated as restricted, and the unit test fails until someone classifies it. This covers the database only: files, logs,
// backups and what providers keep are listed in STORES below and are not discovered automatically.

export const CLASSES = {
  /** words people wrote, who they are, and what was derived from both */
  personal_content: ["app.inbound_receipt", "app.customer_identifier", "app.customer_fact", "app.customer_entity", "app.customer_relationship",
    "app.identity_evidence", "app.identity_decision", "app.duplicate_candidate", "app.interaction_sender", "app.ai_proposal",
    "app.ai_summary", "app.ai_translation", "app.ai_response_cache", "app.interpretation", "app.interpretation_correction",
    "app.agent_step", "app.operation", "app.operation_suggestion", "app.operation_evidence", "app.operation_callback",
    "app.workflow_run", "app.workflow_signal", "app.workflow_task", "app.decision_record", "app.authz_request", "app.eval_case",
    "app.eval_item", "app.eval_sample", "app.chat_message", "app.chat_reply", "app.chat_attachment", "app.support_case",
    "app.case_note", "app.case_draft", "app.case_resolution", "app.case_request", "app.external_record", "app.event",
    "app.privacy_request", "app.privacy_step", "app.consent_record", "app.processing_restriction", "app.governance_incident_entry",
    "app.voice_session"],
  /** relates to a person, without their words */
  personal: ["app.membership", "app.role_assignment", "app.delegation", "identity.principal", "identity.external_identity",
    "app.interaction_customer", "app.customer_merge", "app.customer_erasure", "app.context_access", "app.content_access",
    "app.customer_reassignment", "app.customer_reassignment_undo", "app.conversation", "app.continuity_decision",
    "app.conversation_interaction", "app.channel_handoff", "app.contact_preference", "app.reply_contact", "app.chat_session",
    "app.attachment_access", "app.delivery_receipt", "app.reply_fallback", "app.ai_translation_request", "app.support_queue_member",
    "app.case_interaction", "app.case_link", "app.case_mention", "app.case_notification", "app.case_history", "app.case_review",
    "app.case_classification", "app.case_escalation", "app.case_operation", "app.workspace_person", "app.workspace_preference",
    "app.assist_feedback", "app.access_review", "app.access_review_item", "app.privacy_deletion", "app.privacy_disclosure",
    "app.voice_turn", "app.voice_language_decision", "app.voice_handover", "app.voice_operation", "app.voice_provider_event",
    "app.voice_environment", "app.voice_provisioning", "app.voice_provisioning_step"],
  /** secrets, sessions, and what proves who did what */
  security: ["app_private.tenant_keys", "identity.session", "identity.privileged_grant", "identity.platform_role",
    "identity.service_credential", "identity.admin_change", "identity.security_log", "app.security_event", "app.inbound_connection",
    "app.delivery_endpoint", "app.operation_endpoint", "app.integration_installation", "app.integration_webhook", "app.chat_route",
    "app.governance_hold", "app.governance_incident", "platform.security_check",
    "commercial.account", "commercial.payment", "commercial.provider_event", "app.api_client", "app.webhook_endpoint",
    "platform.app", "platform.oauth_code", "platform.oauth_token",
    // the evidence ledger: who did what and the proof of it, payloads included
    "ledger.evidence", "ledger.payload", "ledger.intake", "ledger.annotation", "ledger.access", "ledger.export", "ledger.erasure",
    "ledger.hold", "ledger.discrepancy", "ledger.checkpoint", "ledger.head", "ledger.verification"],
  /** a workspace's own business: rules, configuration, records of work and figures */
  confidential: ["platform.tenant", "platform.tenant_transition", "platform.tenant_lifecycle_event", "app.idempotency_record",
    "events.subscription", "app.event_delivery", "app.event_replay", "app.content_hold", "app.content_erasure", "app.identity_source",
    "app.customer_retention", "app.event_backfill", "app.ai_policy", "app.ai_task", "app.ai_attempt", "app.ai_event",
    "app.ai_summary_source", "app.knowledge_review", "app.knowledge_language", "app.knowledge_source", "app.knowledge_document",
    "app.knowledge_version", "app.knowledge_passage", "app.knowledge_retrieval", "app.agent_policy", "app.agent_run_source",
    "app.agent_handoff", "app.agent_run", "app.send_policy", "app.policy_decision", "app.action", "app.approval", "app.operation_rule",
    "app.operation_decision", "app.operation_attempt", "app.operation_verification", "app.operation_approval", "app.workflow_approval",
    "app.workflow_definition", "app.workflow_history", "app.workflow_version_state", "app.workflow_fault", "app.eval_dataset",
    "app.eval_dataset_version", "app.eval_annotation", "app.eval_adjudication", "app.eval_run", "app.eval_review", "app.eval_report",
    "app.eval_baseline", "app.eval_gate_decision", "app.eval_monitoring", "app.eval_signal_baseline", "app.eval_sample_review",
    "app.decision_policy_version", "app.decision_policy_event", "app.decision_policy_test_run", "app.decision_simulation",
    "app.authz_rule", "app.authz_decision", "app.authz_vote", "app.authz_grant", "app.operation_health", "app.analytics_setting",
    "app.analytics_fact", "app.analytics_source_state", "app.analytics_cost", "app.analytics_export", "app.analytics_report",
    "app.analytics_report_run", "app.analytics_experiment", "app.analytics_assignment", "app.analytics_forecast",
    "app.analytics_baseline", "app.config_definition", "app.config_version", "app.config_deployment", "app.support_calendar",
    "app.support_queue", "app.support_category", "app.support_sla", "app.support_template", "app.support_settings",
    "app.support_config_change", "app.support_counter", "app.support_sweep", "app.intake_failure", "app.workspace_settings",
    "app.integration_sync", "app.integration_mapping", "app.governance_setting", "app.governance_record", "app.control_evidence",
    "platform.recovery_hold", "platform.ops_incident", "platform.ops_incident_entry", "platform.ops_action", "platform.recovery_exercise",
    "commercial.subscription", "commercial.subscription_event", "commercial.entitlement_grant", "commercial.request", "commercial.invoice", "commercial.invoice_line", "commercial.credit_note", "commercial.billing_exception", "commercial.account_tenant", "app.usage_event", "app.usage_counter", "app.usage_peak", "commercial.outbox", "commercial.notice", "commercial.revenue_entry", "app.usage_reservation",
    "app.api_window", "app.api_request", "app.webhook_delivery", "platform.region", "platform.residency_profile",
    "platform.deployment_region", "platform.tenant_region", "platform.tenant_move", "platform.sandbox", "ledger.retention",
    "app.voice_campaign", "platform.voice_tenant", "app.voice_provider_config", "app.voice_resource", "app.voice_media", "app.voice_rejection",
    "app.voice_agent_evaluation", "app.ai_live_request", "app.voice_conversation", "app.voice_response"],
  /** the platform's own reference data and rules */
  internal: ["platform.public_event", "platform.voice_provider", "platform.voice_language", "platform.voice_transition", "platform.voice_lifecycle", "platform.voice_destination","commercial.entitlement_kind","commercial.plan", "commercial.plan_limit", "commercial.plan_price", "commercial.invoice_counter", "commercial.tax_rate", "commercial.seller", "identity.permission", "identity.role", "identity.role_permission", "events.event_type", "identity_resolution.fact_attribute",
    "ai.provider", "ai.model", "ai.prompt", "ai.route", "ai.evaluation", "ai.change", "ai.tool_block", "ai.agent", "ai.agent_version",
    "ai.action_type", "ai.spend", "ai.provider_hour", "ai.spend_limit", "ai.reconciliation", "ai.evaluation_spend",
    "ai.usage_correction", "ai.two_person", "ai.publication_proposal", "ai.operation_type", "ai.workflow_switch",
    "ai.platform_policy_version", "ai.authz_operation", "ai.execution_adapter", "ai.evaluation_workspace", "retention.setting",
    "retention.change", "platform.analytics_read", "ledger.class", "ledger.producer", "ledger.installed", "integration.connector"],
} as const;

export type DataClass = keyof typeof CLASSES;

/** How data of a table is removed today. Anything not named is kept until someone removes it. */
export const REMOVAL: Record<string, string> = {
  "app.inbound_receipt": "body emptied after the connection's retention period, on customer erasure, or on request",
  "app.customer_identifier": "emptied on customer erasure", "app.customer_fact": "emptied on customer erasure",
  "app.ai_proposal": "erased with its message, or after the ai_content period", "app.interpretation": "erased with its message, or after the ai_content period",
  "app.chat_reply": "worker purge", "app.analytics_fact": "after 400 days", "app.analytics_report_run": "after 90 days",
  "identity.session": "after the sessions period", "app.event": "after the events period",
  "app.security_event": "after the audit period", "identity.security_log": "after the audit period",
};

export const STORES = [
  { store: "PostgreSQL", covered: "yes", note: "the tables above" },
  { store: "Database backups", covered: "listed", note: "deleted data remains until the backup expires; replay the lifecycle journal after a restore" },
  { store: "Evidence ledger (Phase 19)", covered: "listed", note: "its own classes, holds and redaction" },
  { store: "AI providers", covered: "listed", note: "what they keep is set by their terms; record it on the supplier entry" },
  { store: "Connected systems and gateways", covered: "listed", note: "deletion is requested by a person and attested" },
  { store: "Application logs", covered: "listed", note: "codes and counts by design; retention is the host's" },
  { store: "Files already downloaded", covered: "no", note: "outside the platform once taken" },
  { store: "Identity provider", covered: "no", note: "holds accounts of staff" },
] as const;

const BY_TABLE = new Map<string, DataClass>(
  (Object.entries(CLASSES) as [DataClass, readonly string[]][]).flatMap(([c, tables]) => tables.map((t) => [t, c] as const)));

/** Unknown is never the open answer. */
export const classOf = (table: string): DataClass => BY_TABLE.get(table) ?? "personal_content";
export const inventory = () => [...BY_TABLE].map(([table, dataClass]) =>
  ({ table, dataClass, removal: REMOVAL[table] ?? "none automatic" })).sort((a, b) => a.table.localeCompare(b.table));
