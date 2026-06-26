const SAFE_NEGATED_CRED =
  /(do not|do n'?t|don'?t|never|won'?t|will not|cannot|can'?t|please do not)\s+(share|disclose|reveal|give|provide|send|ask\s*for|ask)\b[^.?!।]*\b(pin|otp|password|card number|cvv)\b/gi;
const SAFE_NEGATED_CRED_BN =
  /(কখনো|কখনোই|না|করবেন না|চাই না)\b[^।.?!]*\b(পিন|otp|ওটিপি|পাসওয়ার্ড)/gi;

// 1) Never REQUEST credentials. (Warning the user NOT to share them is fine.)
const CRED_REQUEST = [
  /(share|send|give|provide|enter|tell|confirm|type|what is|what'?s)\b[^.?!।]*\b(pin|otp|password|card number|cvv)\b/i,
  /\b(pin|otp|password|card number|cvv)\b[^.?!।]*\b(please|now|required|to verify|for verification)\b/i,
];

// 2) Never PROMISE financial action without authority.
const UNAUTHORIZED_PROMISE = [
  /\bwe (will|'ll|are going to) (refund|reverse|return your money|unblock|recover)\b/i,
  /\byour (refund|reversal) (has been|is) (approved|processed|confirmed)\b/i,
  /\bwe have (refunded|reversed|unblocked)\b/i,
];

// 3) Never direct the customer to a suspicious third party.
const THIRD_PARTY = [
  /\b(whatsapp|telegram|facebook|call this number|click (this|the) link|visit https?:\/\/)\b/i,
];

export function scanReply(text = "") {
  // Remove safe warnings ("do not share your PIN") so they don't look like requests.
  const cleaned = String(text)
    .replace(SAFE_NEGATED_CRED, " ")
    .replace(SAFE_NEGATED_CRED_BN, " ");

  const violations = [];
  if (CRED_REQUEST.some((r) => r.test(cleaned)))
    violations.push("credential_request");
  if (UNAUTHORIZED_PROMISE.some((r) => r.test(cleaned)))
    violations.push("unauthorized_promise");
  if (THIRD_PARTY.some((r) => r.test(cleaned)))
    violations.push("third_party_redirect");
  return violations;
}

// If anything trips the scanner, fall back to a guaranteed-safe generic reply
// rather than sending the risky text.
const SAFE_FALLBACK_EN =
  "Thank you for reaching out. Our team will review your case and contact you through official support channels. Please do not share your PIN or OTP with anyone.";
const SAFE_FALLBACK_BN =
  "যোগাযোগ করার জন্য ধন্যবাদ। আমাদের টিম আপনার বিষয়টি পর্যালোচনা করে অফিসিয়াল চ্যানেলের মাধ্যমে আপনার সাথে যোগাযোগ করবে। অনুগ্রহ করে আপনার পিন বা OTP কারও সাথে শেয়ার করবেন না।";

export function enforceSafeReply(text, language) {
  if (scanReply(text).length === 0) return text;
  return language === "bn" ? SAFE_FALLBACK_BN : SAFE_FALLBACK_EN;
}
