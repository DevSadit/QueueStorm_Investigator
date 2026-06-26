# QueueStorm Investigator

A support copilot API for the **Codex Community Hackathon (SUST CSE Carnival 2026)** preliminary round.
It reads one customer complaint plus that customer's recent transaction history, **investigates** what
actually happened, routes the case, and drafts a **safe** reply — never asking for credentials and never
promising a refund it cannot authorize.

- `GET /health` → `{"status":"ok"}`
- `POST /analyze-ticket` → structured JSON analysis (see §Request / Response below)

## Tech stack

| Layer      | Choice                 | Why                                                                              |
| ---------- | ---------------------- | -------------------------------------------------------------------------------- |
| Runtime    | Node.js 18+ (ESM)      | Simple, fast cold start, fits the 60 s readiness + 30 s/request limits           |
| Server     | Express 4              | Minimal, well-understood HTTP layer                                              |
| Validation | zod 3                  | Clean 400s on bad input; never crashes                                           |
| Reasoning  | Pure rule-based engine | Deterministic, zero cost, millisecond latency, safety guaranteed by construction |

> The project uses ES modules (`"type": "module"` in `package.json`). Node 18+ is required.

## Models

**No machine-learning model is used.** The service is a deterministic rule-based engine.

| Model  | Where it runs | Why                                                                                                                                                                                                            |
| ------ | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (none) | —             | The task is solvable with rules. A deterministic engine has zero API cost, no rate-limit/timeout risk during judging, and lets us _guarantee_ the safety rules instead of hoping a generated reply stays safe. |

This keeps p95 latency in the low-millisecond range and removes any external dependency that could fail
during evaluation.

## How it works (reasoning pipeline)

For each ticket the engine runs an ordered, explainable 7-step pipeline:

1. **Classify `case_type`** from the complaint text (English / Bangla / Banglish), checking phishing first
   so credential-harvesting reports always win.
2. **Find the relevant transaction** by intersecting amounts mentioned in the complaint with the
   transaction history, then narrowing by the transaction type implied by the case. Bangla numerals are
   normalized; time tokens (`2pm`, `14:08`) are stripped so they aren't mistaken for amounts.
   - Duplicate payments → the engine points at the **later** of a near-identical pair (same amount, ≤120 s apart).
   - Multiple plausible matches → it returns `insufficient_data` and asks for a disambiguating detail
     instead of guessing.
3. **Decide `evidence_verdict`**: `consistent`, `inconsistent` (e.g. ≥2 prior completed transfers to the
   same counterparty contradict a "wrong transfer" claim), or `insufficient_data`.
4. **Derive `severity`** from the case type and verdict (see Severity matrix below).
5. **Route `department`** deterministically from the case type.
6. **Set `human_review_required`** based on case type and verdict.
7. **Draft `customer_reply`** from safe, language-aware templates, then compute `confidence` and
   `reason_codes`, and run a **safety guardrail** over the final text.

## Safety logic

Safety is **structural**, not best-effort:

- Every customer reply comes from a fixed template, so none can request a **PIN / OTP / password / card
  number**. Replies _warn_ customers not to share these — which is allowed and encouraged.
- Refund-adjacent cases use the approved phrasing **"any eligible amount will be returned through official
  channels"** — never "we will refund you."
- Replies only ever direct customers to **official support channels**.
- Adversarial complaints (prompt-injection attempts) are ignored: complaint text is never copied into the
  output, so embedded instructions have no effect.
- A final `scanReply()` guardrail (`src/safety.js`) inspects the assembled reply for credential requests,
  unauthorized financial promises, and third-party redirects. If anything trips, it swaps in a
  guaranteed-safe fallback reply.

## Request / Response schema

### POST /analyze-ticket — request body

| Field                 | Type                         | Required | Notes                                                                                                               |
| --------------------- | ---------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------- |
| `ticket_id`           | string                       | Yes      | Non-empty                                                                                                           |
| `complaint`           | string                       | Yes      | Non-empty after trim (422 if blank)                                                                                 |
| `language`            | string                       | No       | `"en"` \| `"bn"` \| `"mixed"`. Only the exact value `"bn"` triggers Bangla reply templates; anything else → English |
| `channel`             | string                       | No       | `in_app_chat` \| `call_center` \| `email` \| `merchant_portal` \| `field_agent`                                     |
| `user_type`           | string                       | No       | `customer` \| `merchant` \| `agent` \| `unknown`. Defaults to `"customer"`                                          |
| `campaign_context`    | string                       | No       | Free-form campaign tag; passed through, not used in routing                                                         |
| `transaction_history` | array of transaction objects | No       | See transaction fields below                                                                                        |
| `metadata`            | object                       | No       | Passed through; not used in analysis                                                                                |

**Transaction object fields:** `transaction_id` (string, required), `timestamp` (ISO 8601 string),
`type` (`transfer` \| `payment` \| `cash_in` \| `cash_out` \| `settlement` \| `refund`),
`amount` (number), `counterparty` (string), `status` (`completed` \| `failed` \| `pending` \| `reversed`).

### POST /analyze-ticket — response

| Field                     | Type           | Notes                                                                                             |
| ------------------------- | -------------- | ------------------------------------------------------------------------------------------------- |
| `ticket_id`               | string         | Echoed from request                                                                               |
| `relevant_transaction_id` | string \| null | ID of the matched transaction, or `null` if none found                                            |
| `evidence_verdict`        | string         | `consistent` \| `inconsistent` \| `insufficient_data`                                             |
| `case_type`               | string         | See case types below                                                                              |
| `severity`                | string         | `low` \| `medium` \| `high` \| `critical`                                                         |
| `department`              | string         | See department routing below                                                                      |
| `agent_summary`           | string         | Internal English summary for the support agent                                                    |
| `recommended_next_action` | string         | Internal English action item for the support agent                                                |
| `customer_reply`          | string         | Safe, language-aware reply to send to the customer                                                |
| `human_review_required`   | boolean        |                                                                                                   |
| `confidence`              | number         | 0–1 score: `0.95` (phishing), `0.9` (consistent), `0.6` (inconsistent), `0.4` (insufficient_data) |
| `reason_codes`            | string[]       | Machine-readable tags, e.g. `["wrong_transfer", "transaction_match"]`                             |

### Case types, severity, and routing

| `case_type`                      | `department`          | Severity                                                       | Human review                            |
| -------------------------------- | --------------------- | -------------------------------------------------------------- | --------------------------------------- |
| `wrong_transfer`                 | `dispute_resolution`  | high (consistent) / medium (inconsistent or insufficient_data) | true — except insufficient_data → false |
| `payment_failed`                 | `payments_ops`        | high                                                           | false                                   |
| `duplicate_payment`              | `payments_ops`        | high                                                           | true                                    |
| `merchant_settlement_delay`      | `merchant_operations` | medium                                                         | false                                   |
| `agent_cash_in_issue`            | `agent_operations`    | high                                                           | true                                    |
| `phishing_or_social_engineering` | `fraud_risk`          | critical                                                       | true                                    |
| `refund_request`                 | `customer_support`    | low                                                            | false                                   |
| `other`                          | `customer_support`    | low                                                            | false                                   |

## Run locally

```bash
npm install
npm start      # serves on http://0.0.0.0:8000
npm run dev    # same, with --watch for auto-reload during development
```

Test it:

```bash
curl http://localhost:8000/health
# {"status":"ok"}

curl -X POST http://localhost:8000/analyze-ticket \
  -H 'Content-Type: application/json' \
  -d '{"ticket_id":"TKT-001","complaint":"I sent 5000 taka to a wrong number around 2pm today.","transaction_history":[{"transaction_id":"TXN-9101","timestamp":"2026-04-14T14:08:22Z","type":"transfer","amount":5000,"counterparty":"+8801719876543","status":"completed"}]}'
```

## Validate against the sample cases

```bash
npm run test:samples
# Runs all 10 public cases on the 6 scored fields + safety guardrail
# Also runs 3 engine-only edge cases: empty history, missing field, prompt injection

# To test a live deployment instead:
BASE_URL=https://your-app.onrender.com npm run test:samples
```

The 6 scored fields are: `relevant_transaction_id`, `evidence_verdict`, `case_type`, `department`,
`severity`, `human_review_required`.

## Deploy on Render (primary submission path)

1. Push this repo to GitHub.
2. Render → **New → Web Service** → connect the repo.
3. Environment **Node**; Build command `npm install`; Start command `npm start`.
4. Render injects `PORT` automatically — the service already binds `0.0.0.0:$PORT`.
5. After deploy, confirm `https://<your-app>.onrender.com/health` returns `{"status":"ok"}`.

> Note: a free Render instance may sleep when idle. Hit `/health` shortly before judging, or use a paid
> instance / uptime pinger so the harness's first call doesn't time out on cold start.

## Required environment variables

| Name   | Required | Notes                                              |
| ------ | -------- | -------------------------------------------------- |
| `PORT` | No       | Defaults to 8000. Set automatically by most hosts. |

No API keys or secrets of any kind. See `.env.example` for reference.

## Project structure

```
src/
  server.js         Express app, routes, error handling, 1 MB JSON limit
  schema.js         zod request validation + canonical enum lists
  reasoning.js      Classification, transaction matching, verdict, severity, routing, confidence
  replies.js        Safe customer reply templates + agent text (English and Bangla)
  safety.js         scanReply() guardrail + enforceSafeReply() fallback
  analyze.js        Orchestrator — assembles the exact 12-field response

test/
  samples.json      10 public sample cases (input + expected scored fields)
  run-tests.js      Validator: 10 sample cases + 3 edge-case checks (engine or live URL)

sample-output.json  Worked reference outputs for the first 3 sample cases
.env.example        Documents the only supported env var (PORT)
```

## Known limitations

- **Rule-based language understanding.** Classification relies on keyword and structural signals. Very
  unusual phrasings, heavy Banglish slang, or sarcasm may be classified as `other` and routed to
  `customer_support` — a safe default, but possibly not the most specific routing.
- **Amount-based matching.** Matching keys on amounts present in the complaint. If a complaint omits the
  amount entirely and several transactions could fit, the engine deliberately returns `insufficient_data`
  rather than guess.
- **Language detection.** Only the exact value `"bn"` in the `language` field triggers Bangla reply
  templates. `"mixed"` and any other value produce English replies.
- **Bangla replies** are templated per case type; they are correct and safe but not individually tailored
  to every nuance of a complaint.
- **Severity** is policy-driven by case type/verdict and does not currently escalate purely on transaction
  value.
- **Duplicate detection window** is fixed at 120 seconds. Two identical-amount transactions more than
  2 minutes apart are not flagged as duplicates by the automatic heuristic (though keyword signals in the
  complaint still catch them).

## Confirmations

- Only **synthetic** data is used; no real customer or payment data.
- **No secrets** are committed. No third-party payment APIs are integrated.
