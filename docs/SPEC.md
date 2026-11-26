DocAgent MVP: Build Prompt and Spec
Version 1.0 · November 18, 2026
How to use this document
1.  Paste this whole document into Cline / Claude Code as the project spec.
2.  Then run the phase prompts in Section 6 one at a time. Check the expected output before moving on.
3.  Everything model-specific (Groq now, other providers later) lives in environment variables, so a client change is a config change, not a rewrite.
1. Role and goal
You are a senior TypeScript engineer. Build DocAgent: an agentic document-extraction engine with swappable profiles (invoice, contract, delivery note, custom). Upload a PDF, pick a profile, get validated structured data with evidence and confidence, edit it, export it.
The MVP is a workflow-style agent: a fixed graph with agentic decisions inside it (classify, validate, retry). It is NOT multi-agent. Do not label it multi-agent anywhere in code, UI, or docs.
Later this becomes a multi-business product, so keep the engine and the profiles separate from day one.
2. Non-negotiable rules
• TypeScript everywhere, strict mode. No JS files.
• No provider lock-in: all LLM calls go through one factory. Never import Groq directly outside llm/.
• Never hardcode model names. Read them from env.
• Every LLM output is validated with Zod before use. Never trust raw JSON.
• Never use eval. Math rules run in a small safe evaluator.
• Uploaded files are deleted after processing by default.
• Every extracted field carries value, confidence (0 to 1), and evidence (page + short quote).
• Max 2 retries in the agent loop. Hard cap on pages and file size.
• No secrets in code. Provide .env.example.
3. Tech stack
Layer
Choice
API
Node.js, Express, TypeScript
Agent
LangGraph.js (@langchain/langgraph)
LLM
LangChain chat models via factory: Groq now, OpenAI / Anthropic later
Validation
Zod
PDF
pdf-parse; OCR fallback behind a feature flag
DB
MySQL + TypeORM (jobs and audit log only, no document storage)
Frontend
React + Vite + Tailwind
Logging
pino
Tests
vitest
Deploy
Docker; API on Render, web on Vercel, MySQL on Aiven
Shared types
packages/domain: Zod schemas and inferred types used by both API and web
CI
GitHub Actions validate workflow: format, lint, build, test
4. Folder structure
docagent/
  apps/
    api/
      src/
        server.ts
        config/env.ts            # zod-validated env
        routes/                  # documents, profiles, jobs, health
        middleware/              # upload, rateLimit, apiKey, errorHandler
        agent/
          graph.ts               # LangGraph wiring
          state.ts               # AgentState types
          nodes/                 # ingest, classify, extract, validate, repair, finalize
        llm/
          provider.ts            # getChatModel() factory
          groq.ts  openai.ts  anthropic.ts
          prompts/               # classify.md, extract.md, repair.md
        profiles/
          invoice.json  contract.json  delivery-note.json
          loader.ts              # load + validate profile files
          builder.ts             # custom fields -> profile
          schema.ts              # profile -> Zod schema
          rules.ts               # safe math/rule evaluator
        services/                # pdf, ocr, export, cleanup
        db/                      # data-source.ts, entities/Job.ts, AuditLog.ts
      tests/
      evals/                     # samples/, expected/, run-evals.ts
      Dockerfile
    web/
      src/
        pages/Analyse.tsx
        components/              # UploadCard, ProfilePicker, PdfViewer, ResultPanel, FieldRow
        lib/api.ts
  docs/                          # architecture.md, accuracy-report.md
  packages/
    domain/                      # shared by api and web (your own code)
      src/
        schemas/                 # Profile, FieldResult, Job, ExtractionResult (Zod)
        types/                   # types inferred from the schemas
        index.ts
      package.json
  .github/
    workflows/
      validate.yml               # CI: format, lint, build, test
  .env.example
  README.md
5. Core design
5.1 Profile format (the reusable part)
A profile is a JSON file. Adding a business vertical means adding a profile, not code.
{
  "id": "invoice",
  "label": "Invoice",
  "fields": [
    { "key": "vendor", "type": "string", "required": true },
    { "key": "invoice_date", "type": "date", "required": true },
    { "key": "currency", "type": "string", "required": true },
    { "key": "line_items", "type": "array" },
    { "key": "tax", "type": "number" },
    { "key": "total", "type": "number", "required": true }
  ],
  "rules": ["sum(line_items.amount) + tax == total"],
  "hints": "Amounts may use comma decimals. Detect VAT/GST labels."
}
5.2 Agent state
interface FieldResult { value: unknown; confidence: number; evidence?: { page: number; quote: string } }
interface AgentState {
  jobId: string;
  profileId: string;
  customFields?: string[];
  pages: { page: number; text: string }[];
  docType?: string;
  language?: string;
  extraction?: Record<string, FieldResult>;
  issues: { field: string; message: string }[];
  attempts: number;
  status: 'processing' | 'needs_review' | 'done' | 'failed';
}
5.3 Graph
ingest -> classify -> extract -> validate
validate --(issues and attempts < 2)--> repair -> validate
validate --(clean or attempts >= 2)--> finalize
Node
Type
What it does
ingest
code
PDF to text per page; OCR if text is empty and flag is on
classify
LLM
Doc type + language; warn if it differs from the chosen profile
extract
LLM
Fill profile fields as JSON with confidence and evidence
validate
code
Zod schema, rule engine, evidence-quote check against page text
repair
LLM
Re-extract only the failing fields, given the issues list
finalize
code
Mark fields below threshold as needs_review, write audit log, delete file
Evidence check: if a returned quote does not appear in the page text, lower that field's confidence and raise an issue.
5.4 LLM provider layer
llm/provider.ts exports getChatModel(). It reads LLM_PROVIDER and LLM_MODEL and returns a LangChain chat model.
• groq uses @langchain/groq
• openai uses @langchain/openai
• anthropic uses @langchain/anthropic
Use JSON mode / structured output where the provider supports it, and always re-validate with Zod. Keep prompts provider-neutral. Model names change often: check the current list in the Groq console and set the value in env.
5.5 API
Method
Path
Purpose
POST
/api/documents/analyse
multipart: file, profileId, optional customFields; returns jobId and result
GET
/api/profiles
list profiles
GET
/api/jobs/:id
job result and status
PATCH
/api/jobs/:id
save user edits to fields
GET
/api/jobs/:id/export?format=json or csv
download export
GET
/health
liveness check
Auth: public demo with rate limit; optional x-api-key header for API users. Add tenantId columns now (default demo) so multi-tenancy is a later switch, not a migration project.
5.6 Data model
• Job: id, tenantId, profileId, status, resultJson, createdAt. No file contents stored.
• AuditLog: id, jobId, event (extracted, retried, edited, exported), model, tokenCount, createdAt.
5.7 Frontend
One page, three steps:
1.  Upload card, profile dropdown, optional custom-fields box, and a row of sample documents to try.
2.  Progress state showing agent steps (Parsing, Classifying, Extracting, Validating, Retrying).
3.  Split view: PDF on the left, editable fields on the right. Low-confidence fields are highlighted. Clicking a field jumps to its evidence page. Export buttons for JSON and CSV. Footer line: your file is deleted after processing.
5.8 Shared domain package (packages/domain)
One package holds every type both apps use, so the API and the web app cannot drift apart.
• Contents: Zod schemas and inferred types for Profile, FieldDefinition, FieldResult, Job, JobStatus, and ExtractionResult.
• Exports only schemas and types. No Express, React, or LLM code.
• The API validates requests and responses with these schemas. The web app imports the same types.
• Wiring: npm workspaces ("workspaces": ["apps/*", "packages/*"]), package name @docagent/domain, built with tsc before the apps.
• Rule: if both apps use a type, it lives here.
• profiles/schema.ts in the API stays there. It builds the per-profile extraction schema at runtime from a Profile.
5.9 CI validate workflow
Write .github/workflows/validate.yml yourself. It runs on every push and pull request:
1.  Install with npm ci.
2.  Format check and lint.
3.  Build packages/domain, then the API and the web app.
4.  Run unit tests with vitest.
Add a root script npm run validate that runs the same steps locally. Evals stay a manual step before each release.
Expected output: a green check on every commit. A breaking change in packages/domain fails the web build before it can reach deployment.
6. Build phases (run one at a time)
Phase 0: Scaffold Prompt: create the monorepo from Section 4 with TypeScript strict, eslint, vitest, env validation, the shared domain package (5.8), the CI workflow (5.9), and .env.example. Expected output: npm run dev starts the API and /health returns ok, and the validate script passes.
Phase 1: LLM provider layer Prompt: implement getChatModel() with groq, openai, anthropic. Add a script that sends one test message. Expected output: with LLM_PROVIDER=groq a reply prints; changing two env vars switches provider without code changes.
Phase 2: PDF ingest Prompt: implement pdf.service.ts returning text per page, with page and size limits and a clean error for scanned PDFs. Expected output: a sample invoice returns an array of pages with text.
Phase 3: Profiles Prompt: add the three profiles, schema.ts (profile to Zod), rules.ts (safe evaluator), and builder.ts (custom fields to profile). Expected output: unit tests pass, including a rule that fails when the totals do not add up.
Phase 4: Agent graph Prompt: implement the state and six nodes from Section 5.3 with LangGraph and the retry loop capped at 2. Expected output: a clean invoice finishes with zero retries; a deliberately tricky one shows a retry in the logs and ends with a valid result or needs_review.
Phase 5: API Prompt: implement the routes, upload middleware, rate limit, optional API key, error handler, and the Job/AuditLog entities. Expected output: a curl upload returns JSON with fields, confidence, and evidence.
Phase 6: Frontend Prompt: build the page from Section 5.7 with a PDF viewer and editable field rows. Expected output: upload to result to edit to export works in the browser.
Phase 7: Export and privacy Prompt: JSON and CSV export, delete-after-processing, a cleanup job for orphaned temp files, and a privacy note in the UI. Expected output: no uploaded file remains on disk after a job completes.
Phase 8: Evals Prompt: create evals/run-evals.ts that runs sample documents against expected JSON and prints per-profile, per-field accuracy. Expected output: a table such as invoice: 93% (40 docs), saved to docs/accuracy-report.md.
Phase 9: Docker and deploy Prompt: write the Dockerfile and follow Section 8. Expected output: public API URL and web URL working end to end.
Phase 10: Demo assets Prompt: preload sample documents and write the README with screenshots and the accuracy table. Expected output: a page a prospect can open and try in under a minute.
7. Market-ready features (what foreign buyers expect now)
Build the first five into the MVP. Plan the rest.
1.  Evidence-grounded answers: every field links to page and quote.
2.  Human-in-the-loop review: confidence thresholds and an edit screen before export.
3.  Published accuracy: eval harness and a visible accuracy table.
4.  Model-agnostic, bring-your-own-key: Groq today, client's preferred provider tomorrow.
5.  Privacy by default: delete after processing, no training on customer data, clear policy page. Add optional PII redaction before the LLM call.
6.  API-first with webhooks: job-complete callbacks so other systems can plug in.
7.  MCP server wrapper (post-MVP): expose extract_document and get_job as MCP tools so AI clients can call DocAgent.
8.  Accounting-ready exports: Xero and QuickBooks CSV formats first; structured e-invoice formats (UBL / Peppol style) later, since requirements vary by country. Verify per target market.
9.  Multi-currency and tax fields: VAT, GST, sales tax labels and decimal-comma handling in the hints.
8. Deployment guide
Step 1: Containerize the API Dockerfile: Node LTS slim, npm ci, build, run node dist/server.js. Expose the port from env. Expected output: docker build and docker run serve /health locally.
Step 2: Database Create a free MySQL instance (Aiven). Copy the connection string into DATABASE_URL. Run migrations once. Expected output: tables job and audit_log exist.
Step 3: Deploy the API on Render New Web Service from the repo, Docker runtime, health check path /health. Set env vars:
NODE_ENV=production
LLM_PROVIDER=groq
LLM_MODEL=<current Groq model name>
GROQ_API_KEY=<secret>
DATABASE_URL=<aiven url>
CORS_ORIGIN=<vercel url>
MAX_PAGES=10
MAX_FILE_MB=5
DELETE_AFTER_PROCESSING=true
OCR_ENABLED=false
API_KEYS=<comma separated, optional>
Expected output: public API URL returns ok on /health.
Step 4: Deploy the web app on Vercel Root directory apps/web, set VITE_API_URL to the Render URL, deploy. Expected output: the page loads and a sample document analyses end to end.
Step 5: Production checks
• CORS allows only your web origin.
• Rate limit is on and uploads are capped.
• Logs contain no document text or API keys.
• Free tier sleeps when idle, so the first request is slow. Add a warm-up ping or note it on the demo page.
• Free tier memory is small: keep OCR off, or run OCR only when needed.
Step 6: Per-client deployments (first paying clients) Deploy a separate API service per client with their own env: their LLM key, their provider and model, their profile files. Same codebase, different config. Expected output: switching a client from Groq to another provider takes two env changes and a redeploy.
9. Path from MVP to multi-business agent
Stage
Change
Trigger
MVP
One deployment, three profiles
Demo and pilots
Stage 2
Per-client deployments, custom profiles, webhooks
First paying client
Stage 3
Multi-tenant app: accounts, API keys per tenant, usage tracking, Stripe
3+ clients on the same profiles
Stage 4
Integrations (Xero, QuickBooks, CRM), MCP server
Client asks
Stage 5
Split into Extractor / Validator / Sync agents with a supervisor
Roles need different tools or prompts
Only move to the next stage when a real client needs it.
10. Definition of done
• Three profiles work end to end in the browser.
• Provider switch works by env only (tested with at least two providers).
• Accuracy measured on 30+ documents per main profile and published.
• Files deleted after processing, verified; the CI validate workflow passes on every push.
• Live public demo link and a 2-minute demo video.
• README states plainly: agentic document workflow with self-correction (not multi-agent).