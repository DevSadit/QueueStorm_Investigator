// src/server.js
import express from "express";
import { requestSchema } from "./schema.js";
import { analyzeTicket } from "./analyze.js";

const app = express();

app.use(
  express.json({
    limit: "1mb",
    verify: () => {},
  }),
);
// JSON parse-error handler must come right after the json() middleware.
app.use((err, _req, res, next) => {
  if (err && err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Malformed JSON in request body." });
  }
  next(err);
});

// --- GET /health : readiness probe ---
app.get("/health", (_req, res) => {
  res.status(200).json({ status: "ok" });
});

// --- POST /analyze-ticket : the main endpoint ---
app.post("/analyze-ticket", (req, res) => {
  // Schema validation -> 400 on missing required fields.
  const parsed = requestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: "Invalid request body.",
      details: parsed.error.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      })),
    });
  }

  // Semantic check -> 422 for empty complaint (encouraged but optional).
  if (!parsed.data.complaint.trim()) {
    return res.status(422).json({ error: "complaint must not be empty." });
  }

  try {
    const { response } = analyzeTicket(parsed.data);
    return res.status(200).json(response);
  } catch (e) {
    // Never expose stack traces / secrets.
    return res
      .status(500)
      .json({ error: "Internal error while analyzing ticket." });
  }
});

// Catch-all for unknown routes.
app.use((_req, res) => res.status(404).json({ error: "Not found." }));

// Final safety net so an unexpected error can never kill the process.
app.use((_err, _req, res, _next) => {
  res.status(500).json({ error: "Internal error." });
});

const PORT = process.env.PORT || 8000;
app.listen(PORT, "0.0.0.0", () => {
  console.log(`QueueStorm Investigator listening on 0.0.0.0:${PORT}`);
});

export default app;
