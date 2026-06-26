const BN_DIGITS = {
  "০": "0",
  "১": "1",
  "২": "2",
  "৩": "3",
  "৪": "4",
  "৫": "5",
  "৬": "6",
  "৭": "7",
  "৮": "8",
  "৯": "9",
};

function normalizeDigits(s) {
  return String(s).replace(/[০-৯]/g, (d) => BN_DIGITS[d]);
}

// Pull candidate money amounts out of free text.
// We strip obvious time tokens (2pm, 14:08) so they don't masquerade as amounts,
// then keep every number. Matching later only cares about numbers that actually
// equal a transaction amount, so stray phone numbers / IDs are harmless.
function extractAmounts(complaint) {
  const text = normalizeDigits(complaint || "")
    .replace(/\b\d{1,2}\s*(am|pm)\b/gi, " ")
    .replace(/\b\d{1,2}:\d{2}\b/g, " ");
  const nums = (text.match(/\d[\d,]*/g) || [])
    .map((n) => parseInt(n.replace(/,/g, ""), 10))
    .filter((n) => Number.isFinite(n) && n > 0);
  return nums;
}

function has(text, ...patterns) {
  return patterns.some((p) => p.test(text));
}

// ---------- 1. case_type classification ----------
// Priority order matters. Phishing first (overrides everything), then the
// specific financial cases, then the catch-alls.
export function classifyCaseType(complaint, history = [], userType = "") {
  const c = normalizeDigits(complaint || "").toLowerCase();

  // Phishing / social engineering — credential harvesting attempts.
  const mentionsCreds = has(
    c,
    /\b(otp|pin|password|verification code)\b/,
    /ওটিপি|পিন|পাসওয়ার্ড/,
  );
  const socialContext = has(
    c,
    /\b(call|called|caller|sms|message|someone|stranger|share|gave|block|blocked|claim|claiming|link|click)\b/,
    /কল|এসএমএস|মেসেজ|ব্লক|শেয়ার|লিংক/,
  );
  const strongPhish = has(
    c,
    /\b(scam|phishing|fraud)\b/,
    /from bkash|claiming to be|account will be blocked/,
    /প্রতারণা|স্ক্যাম/,
  );
  if ((mentionsCreds && socialContext) || strongPhish) {
    return "phishing_or_social_engineering";
  }

  // Duplicate payment — explicit wording OR two near-identical transactions.
  const dupWords = has(
    c,
    /\b(twice|two times|2 times|double|duplicate|deducted twice|charged twice)\b/,
    /দুইবার|দুবার/,
  );
  if (dupWords || hasDuplicatePair(history)) {
    return "duplicate_payment";
  }

  // Payment failed but balance deducted.
  if (
    has(c, /\b(fail|failed|unsuccessful|declined)\b/, /ব্যর্থ|হয়নি/) &&
    has(c, /\b(deduct|deducted|cut|gone|taken|debited)\b/, /কাটা|কেটে/)
  ) {
    return "payment_failed";
  }

  // Merchant settlement delay.
  if (
    has(c, /\b(settle|settled|settlement)\b/, /সেটেলমেন্ট|সেটেল/) ||
    (userType === "merchant" && has(c, /\b(payout|payment).*(not|delay)/))
  ) {
    return "merchant_settlement_delay";
  }

  // Agent cash-in not reflected.
  if (has(c, /\bcash[- ]?in\b/, /\bagent\b/, /ক্যাশ.?ইন|এজেন্ট/)) {
    return "agent_cash_in_issue";
  }

  // Wrong transfer: explicit "wrong recipient" OR "sent X, recipient didn't receive".
  const wrongRecipient = has(
    c,
    /\bwrong (number|person|recipient|account)\b/,
    /ভুল (নম্বর|মানুষ|নাম্বার)/,
  );
  const sentNotReceived =
    has(c, /\b(sent|transfer|transferred)\b/, /পাঠিয়েছি|পাঠাইছি|ট্রান্সফার/) &&
    has(
      c,
      /didn'?t (get|receive)|did not (get|receive)|not received|haven'?t received|hasn'?t received|never received/,
      /পায়নি|পাইনি|পাননি/,
    );
  if (wrongRecipient || sentNotReceived) {
    return "wrong_transfer";
  }

  // Refund request (change of mind, "refund", "money back" without a wrong/failed signal).
  if (has(c, /\b(refund|money back|return my money)\b/, /রিফান্ড|ফেরত/)) {
    return "refund_request";
  }

  return "other";
}

function hasDuplicatePair(history = []) {
  for (let i = 0; i < history.length; i++) {
    for (let j = i + 1; j < history.length; j++) {
      const a = history[i],
        b = history[j];
      if (
        a.amount != null &&
        a.amount === b.amount &&
        a.timestamp &&
        b.timestamp
      ) {
        const dt =
          Math.abs(new Date(a.timestamp) - new Date(b.timestamp)) / 1000;
        if (Number.isFinite(dt) && dt <= 120) return true;
      }
    }
  }
  return false;
}

// ---------- 2. find the relevant transaction ----------
const CASE_TO_TXTYPE = {
  wrong_transfer: "transfer",
  payment_failed: "payment",
  duplicate_payment: "payment",
  merchant_settlement_delay: "settlement",
  agent_cash_in_issue: "cash_in",
  refund_request: "payment",
};

export function findRelevantTransaction(complaint, history = [], caseType) {
  if (!Array.isArray(history) || history.length === 0) {
    return { id: null, tx: null, ambiguous: false };
  }

  // Duplicate: point at the LATER of a near-identical pair (the suspected duplicate).
  if (caseType === "duplicate_payment") {
    const sorted = [...history].sort(
      (a, b) => new Date(a.timestamp) - new Date(b.timestamp),
    );
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        if (sorted[i].amount != null && sorted[i].amount === sorted[j].amount) {
          const dt =
            Math.abs(
              new Date(sorted[j].timestamp) - new Date(sorted[i].timestamp),
            ) / 1000;
          if (Number.isFinite(dt) && dt <= 120) {
            const later =
              new Date(sorted[j].timestamp) >= new Date(sorted[i].timestamp)
                ? sorted[j]
                : sorted[i];
            return { id: later.transaction_id, tx: later, ambiguous: false };
          }
        }
      }
    }
  }

  const amounts = extractAmounts(complaint);
  let candidates = history;

  // Narrow by amount first (strongest signal).
  if (amounts.length) {
    const m = history.filter(
      (t) => t.amount != null && amounts.includes(t.amount),
    );
    if (m.length >= 1) candidates = m;
  }

  // Then narrow by the transaction type implied by the case.
  const want = CASE_TO_TXTYPE[caseType];
  if (want) {
    const typed = candidates.filter((t) => t.type === want);
    if (typed.length >= 1) candidates = typed;
  }

  if (candidates.length === 1) {
    return {
      id: candidates[0].transaction_id,
      tx: candidates[0],
      ambiguous: false,
    };
  }
  if (candidates.length > 1) {
    // Multiple plausible matches -> do NOT guess. Ask for clarification.
    return { id: null, tx: null, ambiguous: true };
  }
  return { id: null, tx: null, ambiguous: false };
}

// ---------- 3. evidence verdict ----------
export function decideVerdict(caseType, relevant, history = [], ambiguous) {
  if (ambiguous) return "insufficient_data";
  if (!relevant) return "insufficient_data";

  // Established-recipient pattern contradicts a "wrong transfer" claim.
  if (caseType === "wrong_transfer") {
    const sameRecipient = history.filter(
      (t) =>
        t.type === "transfer" &&
        relevant.counterparty &&
        t.counterparty === relevant.counterparty,
    );
    if (sameRecipient.length >= 2) return "inconsistent";
  }
  return "consistent";
}

// ---------- 4. severity ----------
export function decideSeverity(caseType, verdict) {
  if (caseType === "phishing_or_social_engineering") return "critical";
  if (caseType === "wrong_transfer")
    return verdict === "consistent" ? "high" : "medium";
  if (
    ["payment_failed", "duplicate_payment", "agent_cash_in_issue"].includes(
      caseType,
    )
  )
    return "high";
  if (caseType === "merchant_settlement_delay") return "medium";
  return "low"; // refund_request, other
}

// ---------- 5. department routing ----------
export function decideDepartment(caseType) {
  switch (caseType) {
    case "wrong_transfer":
      return "dispute_resolution";
    case "payment_failed":
      return "payments_ops";
    case "duplicate_payment":
      return "payments_ops";
    case "merchant_settlement_delay":
      return "merchant_operations";
    case "agent_cash_in_issue":
      return "agent_operations";
    case "phishing_or_social_engineering":
      return "fraud_risk";
    case "refund_request":
      return "customer_support";
    default:
      return "customer_support";
  }
}

// ---------- 6. human review ----------
export function decideHumanReview(caseType, verdict) {
  if (caseType === "phishing_or_social_engineering") return true;
  // If we can't pin down the transaction, we're asking the customer for info,
  // not opening a dispute yet -> no human review needed.
  if (verdict === "insufficient_data") return false;
  return [
    "wrong_transfer",
    "duplicate_payment",
    "agent_cash_in_issue",
  ].includes(caseType);
}

// ---------- 7. confidence + reason codes (optional fields) ----------
export function decideConfidence(verdict, caseType) {
  if (caseType === "phishing_or_social_engineering") return 0.95;
  if (verdict === "consistent") return 0.9;
  if (verdict === "inconsistent") return 0.6;
  return 0.4; // insufficient_data
}

export function buildReasonCodes(caseType, verdict, relevant) {
  const codes = [caseType];
  if (caseType === "phishing_or_social_engineering")
    codes.push("credential_protection", "critical_escalation");
  else if (verdict === "consistent" && relevant)
    codes.push("transaction_match");
  else if (verdict === "inconsistent")
    codes.push("evidence_inconsistent", "established_recipient_pattern");
  else if (verdict === "insufficient_data") codes.push("needs_clarification");
  return codes;
}
