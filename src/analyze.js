import {
  classifyCaseType,
  findRelevantTransaction,
  decideVerdict,
  decideSeverity,
  decideDepartment,
  decideHumanReview,
  decideConfidence,
  buildReasonCodes,
} from "./reasoning.js";
import { buildAgentText, buildCustomerReply } from "./replies.js";
import { enforceSafeReply, scanReply } from "./safety.js";

export function analyzeTicket(req) {
  const history = Array.isArray(req.transaction_history)
    ? req.transaction_history
    : [];
  const ctx = {
    language: req.language || "en",
    channel: req.channel || null,
    user_type: req.user_type || "customer",
  };

  // 1. classify
  const caseType = classifyCaseType(req.complaint, history, ctx.user_type);

  // 2. find the relevant transaction
  const {
    id: relevantId,
    tx: relevant,
    ambiguous,
  } = findRelevantTransaction(req.complaint, history, caseType);

  // 3-6. reason about it
  const verdict = decideVerdict(caseType, relevant, history, ambiguous);
  const severity = decideSeverity(caseType, verdict);
  const department = decideDepartment(caseType);
  const humanReview = decideHumanReview(caseType, verdict);

  // text
  const { agent_summary, recommended_next_action } = buildAgentText(
    caseType,
    verdict,
    relevant,
    ctx,
  );
  const draftReply = buildCustomerReply(caseType, verdict, relevant, ctx);
  const customer_reply = enforceSafeReply(draftReply, ctx.language);

  const response = {
    ticket_id: req.ticket_id,
    relevant_transaction_id: relevantId,
    evidence_verdict: verdict,
    case_type: caseType,
    severity,
    department,
    agent_summary,
    recommended_next_action,
    customer_reply,
    human_review_required: humanReview,
    confidence: decideConfidence(verdict, caseType),
    reason_codes: buildReasonCodes(caseType, verdict, relevant),
  };

  // Internal debug only — never leaked to the customer.
  const _safety = scanReply(customer_reply);
  return { response, _safety };
}
