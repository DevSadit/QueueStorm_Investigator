import { z } from "zod";

// ---- Output enums (the judge checks these exactly) ----
export const EVIDENCE_VERDICTS = [
  "consistent",
  "inconsistent",
  "insufficient_data",
];
export const CASE_TYPES = [
  "wrong_transfer",
  "payment_failed",
  "refund_request",
  "duplicate_payment",
  "merchant_settlement_delay",
  "agent_cash_in_issue",
  "phishing_or_social_engineering",
  "other",
];
export const SEVERITIES = ["low", "medium", "high", "critical"];
export const DEPARTMENTS = [
  "customer_support",
  "dispute_resolution",
  "payments_ops",
  "merchant_operations",
  "agent_operations",
  "fraud_risk",
];

// ---- Input enums (used only loosely; we accept unknowns gracefully) ----
const LANGUAGES = ["en", "bn", "mixed"];
const CHANNELS = [
  "in_app_chat",
  "call_center",
  "email",
  "merchant_portal",
  "field_agent",
];
const USER_TYPES = ["customer", "merchant", "agent", "unknown"];
const TX_TYPES = [
  "transfer",
  "payment",
  "cash_in",
  "cash_out",
  "settlement",
  "refund",
];
const TX_STATUS = ["completed", "failed", "pending", "reversed"];

// A transaction entry. We keep it permissive so odd-but-harmless inputs don't 400.
const transactionSchema = z
  .object({
    transaction_id: z.string(),
    timestamp: z.string().optional(),
    type: z.string().optional(), // typically one of TX_TYPES
    amount: z.number().optional(),
    counterparty: z.string().optional(),
    status: z.string().optional(), // typically one of TX_STATUS
  })
  .passthrough();

// The request body. Only ticket_id + complaint are truly required.
export const requestSchema = z
  .object({
    ticket_id: z.string().min(1, "ticket_id is required"),
    complaint: z.string().min(1, "complaint is required"),
    language: z.string().optional(),
    channel: z.string().optional(),
    user_type: z.string().optional(),
    campaign_context: z.string().optional(),
    transaction_history: z.array(transactionSchema).optional(),
    metadata: z.object({}).passthrough().optional(),
  })
  .passthrough();

export const ENUM_HINTS = {
  LANGUAGES,
  CHANNELS,
  USER_TYPES,
  TX_TYPES,
  TX_STATUS,
};
