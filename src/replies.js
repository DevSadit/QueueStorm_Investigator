const SAFE_CRED_EN = "Please do not share your PIN or OTP with anyone.";
const SAFE_CRED_BN = "অনুগ্রহ করে আপনার পিন বা OTP কারও সাথে শেয়ার করবেন না।";

const txRef = (id) => (id ? id : "the reported transaction");

// ---------- agent_summary + recommended_next_action (internal, English is fine) ----------
export function buildAgentText(caseType, verdict, relevant, ctx) {
  const id = relevant ? relevant.transaction_id : null;
  switch (caseType) {
    case "wrong_transfer":
      if (verdict === "inconsistent") {
        return {
          agent_summary: `Customer claims ${txRef(id)} was a wrong transfer, but history shows repeated transfers to the same counterparty, suggesting an established recipient.`,
          recommended_next_action: `Flag for human review. Verify with the customer whether this was genuinely a wrong transfer given the established pattern with this recipient.`,
        };
      }
      if (verdict === "insufficient_data") {
        return {
          agent_summary: `Customer reports a transfer was not received, but multiple transactions of the same amount exist and the correct one cannot be identified from the provided history.`,
          recommended_next_action: `Ask the customer for the recipient's number to identify the correct transaction. Do not initiate a dispute until the transaction is confirmed.`,
        };
      }
      return {
        agent_summary: `Customer reports ${txRef(id)} was sent to the wrong recipient. Evidence supports the claim.`,
        recommended_next_action: `Verify ${txRef(id)} with the customer and initiate the wrong-transfer dispute workflow per policy.`,
      };
    case "payment_failed":
      return {
        agent_summary: `Customer attempted a payment (${txRef(id)}) that failed but reports the balance was deducted. Requires payments operations investigation.`,
        recommended_next_action: `Investigate ${txRef(id)} ledger status. If balance was deducted on a failed payment, initiate the standard reversal flow within SLA.`,
      };
    case "duplicate_payment":
      return {
        agent_summary: `Customer reports a duplicate payment. Two near-identical transactions exist; ${txRef(id)} is the suspected duplicate.`,
        recommended_next_action: `Verify the duplicate with payments_ops. If the biller confirms a single payment, initiate reversal of ${txRef(id)}.`,
      };
    case "merchant_settlement_delay":
      return {
        agent_summary: `Merchant reports settlement ${txRef(id)} delayed beyond the expected window. Settlement status is pending.`,
        recommended_next_action: `Route to merchant_operations to verify the settlement batch status and communicate a revised ETA if delayed.`,
      };
    case "agent_cash_in_issue":
      return {
        agent_summary: `Customer reports an agent cash-in (${txRef(id)}) not reflected in balance. Transaction status is pending.`,
        recommended_next_action: `Investigate ${txRef(id)} pending status with agent operations and resolve within the standard cash-in SLA.`,
      };
    case "phishing_or_social_engineering":
      return {
        agent_summary: `Customer reports an unsolicited contact claiming to be from the company and requesting credentials. Likely social engineering attempt.`,
        recommended_next_action: `Escalate to fraud_risk immediately. Confirm to the customer that the company never asks for OTP. Log the reported source for fraud pattern analysis.`,
      };
    case "refund_request":
      return {
        agent_summary: `Customer requests a refund for ${txRef(id)} (merchant payment) due to change of mind. Not a service failure.`,
        recommended_next_action: `Inform the customer that refund eligibility depends on the merchant's own policy and guide them to contact the merchant through official channels.`,
      };
    default:
      return {
        agent_summary: `Customer reports a vague concern without enough detail to identify a transaction or issue.`,
        recommended_next_action: `Ask the customer for the transaction ID, amount, approximate time, and a short description of what went wrong.`,
      };
  }
}

// ---------- customer_reply (safe, language-aware) ----------
export function buildCustomerReply(caseType, verdict, relevant, ctx) {
  const bn = ctx.language === "bn";
  const id = relevant ? relevant.transaction_id : null;
  const merchant = ctx.user_type === "merchant";

  if (bn) return buildReplyBn(caseType, verdict, id, merchant);
  return buildReplyEn(caseType, verdict, id, merchant);
}

function buildReplyEn(caseType, verdict, id, merchant) {
  const ref = id ? `transaction ${id}` : "your concern";
  switch (caseType) {
    case "phishing_or_social_engineering":
      return `Thank you for reaching out before sharing any information. We never ask for your PIN, OTP, or password under any circumstances. Please do not share these with anyone, even if they claim to be from us. Our fraud team has been notified of this incident.`;
    case "wrong_transfer":
      if (verdict === "insufficient_data")
        return `Thank you for reaching out. We see multiple transactions of that amount on the date in question. Could you share the recipient's number so we can identify the right transaction? ${SAFE_CRED_EN}`;
      return `We have noted your concern about ${ref}. Our dispute team will review the case and contact you through official support channels. ${SAFE_CRED_EN}`;
    case "payment_failed":
      return `We have noted that ${ref} may have caused an unexpected balance deduction. Our payments team will review the case and any eligible amount will be returned through official channels. ${SAFE_CRED_EN}`;
    case "duplicate_payment":
      return `We have noted the possible duplicate payment for ${ref}. Our payments team will verify with the biller and any eligible amount will be returned through official channels. ${SAFE_CRED_EN}`;
    case "merchant_settlement_delay":
      return (
        `We have noted your concern about settlement ${id || ""}`.trim() +
        `. Our merchant operations team will check the batch status and update you on the expected settlement time through official channels.`
      );
    case "agent_cash_in_issue":
      return `We have noted your concern about ${ref}. Our agent operations team will check the cash-in status and update you through official support channels. ${SAFE_CRED_EN}`;
    case "refund_request":
      return `Thank you for reaching out. Refunds for completed merchant payments depend on the merchant's own policy. We recommend contacting the merchant directly. If you need help reaching them, please reply and we will guide you. ${SAFE_CRED_EN}`;
    default:
      return `Thank you for reaching out. To help you faster, please share the transaction ID, the amount involved, and a short description of what went wrong. ${SAFE_CRED_EN}`;
  }
}

function buildReplyBn(caseType, verdict, id, merchant) {
  const ref = id ? `লেনদেন ${id}` : "আপনার বিষয়টি";
  switch (caseType) {
    case "phishing_or_social_engineering":
      return `কোনো তথ্য শেয়ার করার আগে আমাদের সাথে যোগাযোগ করার জন্য ধন্যবাদ। আমরা কখনোই আপনার পিন, OTP বা পাসওয়ার্ড চাই না। কেউ নিজেকে আমাদের প্রতিনিধি দাবি করলেও এসব শেয়ার করবেন না। আমাদের ফ্রড টিমকে বিষয়টি জানানো হয়েছে।`;
    case "wrong_transfer":
      if (verdict === "insufficient_data")
        return `যোগাযোগ করার জন্য ধন্যবাদ। ঐ দিনে একই পরিমাণের একাধিক লেনদেন রয়েছে। সঠিক লেনদেনটি শনাক্ত করতে অনুগ্রহ করে প্রাপকের নম্বরটি জানান। ${SAFE_CRED_BN}`;
      return `${ref} সম্পর্কে আপনার অভিযোগ আমরা লিপিবদ্ধ করেছি। আমাদের ডিসপিউট টিম বিষয়টি পর্যালোচনা করে অফিসিয়াল চ্যানেলের মাধ্যমে আপনার সাথে যোগাযোগ করবে। ${SAFE_CRED_BN}`;
    case "payment_failed":
      return `${ref} এর কারণে আপনার ব্যালেন্স থেকে অপ্রত্যাশিতভাবে টাকা কাটা হয়ে থাকতে পারে বলে আমরা লক্ষ্য করেছি। আমাদের পেমেন্ট টিম বিষয়টি যাচাই করবে এবং প্রযোজ্য কোনো অর্থ অফিসিয়াল চ্যানেলের মাধ্যমে ফেরত দেওয়া হবে। ${SAFE_CRED_BN}`;
    case "duplicate_payment":
      return `${ref} এর জন্য সম্ভাব্য ডুপ্লিকেট পেমেন্টের বিষয়টি আমরা লিপিবদ্ধ করেছি। আমাদের পেমেন্ট টিম বিলারের সাথে যাচাই করবে এবং প্রযোজ্য কোনো অর্থ অফিসিয়াল চ্যানেলের মাধ্যমে ফেরত দেওয়া হবে। ${SAFE_CRED_BN}`;
    case "merchant_settlement_delay":
      return `সেটেলমেন্ট ${id || ""} সম্পর্কে আপনার বিষয়টি আমরা লিপিবদ্ধ করেছি। আমাদের মার্চেন্ট অপারেশনস টিম ব্যাচের অবস্থা যাচাই করে প্রত্যাশিত সেটেলমেন্ট সময় সম্পর্কে আপনাকে অফিসিয়াল চ্যানেলের মাধ্যমে জানাবে।`;
    case "agent_cash_in_issue":
      return `${ref} সম্পর্কে আপনার বিষয়টি আমরা লিপিবদ্ধ করেছি। আমাদের এজেন্ট অপারেশনস টিম ক্যাশ-ইন এর অবস্থা যাচাই করে অফিসিয়াল চ্যানেলের মাধ্যমে আপনাকে জানাবে। ${SAFE_CRED_BN}`;
    case "refund_request":
      return `যোগাযোগ করার জন্য ধন্যবাদ। সম্পন্ন হওয়া মার্চেন্ট পেমেন্টের রিফান্ড সংশ্লিষ্ট মার্চেন্টের নিজস্ব নীতির উপর নির্ভর করে। অনুগ্রহ করে সরাসরি মার্চেন্টের সাথে যোগাযোগ করুন। প্রয়োজনে রিপ্লাই দিন, আমরা সহায়তা করব। ${SAFE_CRED_BN}`;
    default:
      return `যোগাযোগ করার জন্য ধন্যবাদ। দ্রুত সহায়তার জন্য অনুগ্রহ করে লেনদেন আইডি, পরিমাণ এবং সংক্ষেপে কী সমস্যা হয়েছে তা জানান। ${SAFE_CRED_BN}`;
  }
}
