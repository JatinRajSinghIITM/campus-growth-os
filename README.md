# Campus Growth OS — CampusFest attendee growth command center

**Author:** Jatin (IIT Madras) · **Assignment:** RISA Labs Growth APM · **Challenge:** A — Attendee Growth · **City:** Bengaluru

Campus Growth OS is a working growth command center for a college festival. It has:

1. **Analytics dashboard**: complete funnel, campaign KPIs, target vs actual, budget, trends, attendance and decision signals. Every figure is computed live from database records, for any *as-of* snapshot, with no future-data leakage.
2. **Campaign & task manager**: create and edit campaigns, budgets, owners, statuses, dates, objectives and decision thresholds; tasks with owners, deadlines, progress and completion; notes and action items; non-historical performance entries; dated target versions. Everything is persisted and audited.
3. **AI Growth Analyst**: an embedded Gemini chatbot that answers *only* through typed tools over the same metrics engine. It diagnoses performance, recommends actions with evidence, and proposes tasks or campaign changes that a human must approve before anything is saved. It says so when the data cannot answer a question.

> Legend used throughout this README: **[S] sourced fact** (dataset or cited external source) · **[C] calculated** from the dataset by this app · **[A] assumption** · **[SIM] simulated** data.

---

## 1. Project overview

| Item | What it is |
|---|---|
| Strategy | 3 slides: `strategy/Jatin_RISA_Growth_APM_3_slides.pdf` (also published as a Claude Slides deck) |
| Model | `strategy/model.py` → `strategy/model_output.json` (base / stretch funnel, budgets, capacity) |
| App | Next.js 15 (App Router) + TypeScript + Tailwind + Recharts; Postgres (Neon/Supabase in production, embedded PGlite locally); Gemini function calling |
| Tests | 20 automated tests (Vitest): golden-number tests against an independent Python implementation, plus an end-to-end insight → proposal → approval → recalculation workflow |

## 2. Selected challenge

**Challenge A: maximise the number of unique external people who actually attend.**
The attendee dataset covers the whole journey: anonymous marketing, identified people, engagement, registrations, status history and verified check-ins. That makes a fully traceable funnel possible, from spend to verified unique attendance. The sponsor dataset was only used to understand the alternative challenge; its two sponsorship owners (T01, T02) appear in the shared team list, and nothing else is mixed in.

## 3. Selected city and justification: Bengaluru

| Signal | Bengaluru | Comparison | Type |
|---|---|---|---|
| Colleges in district (AISHE 2021-22) | **1,106**, #1 in India | Hyderabad 491 (+ Rangareddi 349), Pune 475; Chennai is not in the top-10 districts (10th place = 326) | [S] |
| State college density | Karnataka **66 per lakh**, #1 | Telangana 52 | [S] |
| College students in the city | **~6.6 lakh** (2019 report) | Pune ~2.6 lakh (same report) | [S] (dated estimate) |
| Mass transit | Namma Metro **103.6 km** after the Pink Line opening (Nov 2026) | second-largest metro network in India | [S] |

Why it wins: the largest addressable student base in the smallest area, a dense network of college clubs (the best-performing 2025 channel), and good metro access for a two-day event. Why not Chennai (where the author's own network is): a smaller college base, plus a strong existing institute-fest calendar **[A]**. Key risks: 2025 channel economics may not transfer; exam calendars; competing fests.

## 4. Research sources

- AISHE 2021-22 district and state college counts: Deccan Herald — https://www.deccanherald.com/india/karnataka/state-s-gross-enrolment-ratio-up-by-0-2-in-2021-22-2867728 ; The South First (PTI) — https://thesouthfirst.com/pti/karnataka-has-3rd-highest-number-of-colleges-in-india-aishe-report/ ; Siasat — https://www.siasat.com/no-of-colleges-in-each-district-in-india-know-where-hyderabad-stands-2965076 ; ThePrint — https://theprint.in/india/up-has-highest-number-of-colleges-in-country-followed-by-maharashtra-karnataka-aishe-report-2/1940506
- Bengaluru college student population (6.6 lakh; Pune 2.6 lakh): Asianet Newsable (2019) — https://newsable.asianetnews.com/news/bengaluru-s-3-lakh-college-students-require-accommodation-90-of-them-depend-on-private-homes-pss56a
- Namma Metro network length: Siasat — https://www.siasat.com/pink-lines-7-5-km-stretch-to-open-for-commuters-on-november-14-3576124/
- Gemini API models and function calling: https://ai.google.dev/gemini-api/docs/models

## 5. Dataset descriptions (Attendee Dataset.xlsx) [S]

| Sheet | Rows (raw → unique) | Key | Notes |
|---|---|---|---|
| Event | 1 | event_name | CampusFest 2025, festival 12–13 Apr 2025; data 15 Jan–20 Apr 2025; Asia/Kolkata; INR |
| Targets | 2 | target_version | Launch plan (15 Jan): 3,200 / 2,800 / 1,800 / ₹2,40,000; revised plan (15 Mar): 3,600 / 3,200 / 2,200 / ₹3,00,000 |
| Campaigns | 7 | campaign_id C01–C07 | Four owners T03–T06 |
| Daily Marketing | 483 → **481** | activity_id | Anonymous impressions, clicks, reach, sessions, registration starts, net spend |
| People | 3,685 | person_id | 3,625 external, 40 internal, 10 staff, 10 test; ID prefixes E/L/W/N/S/X |
| Interest & Engagement | 11,650 | interaction_id | 8 event types; the campaign context always equals the person's first campaign |
| Registrations | 2,840 | registration_id | One per person; 40 belong to internal people (all via Organic Search) |
| Registration History | 5,911 → **5,907** | history_id | Full-state versions: interested / confirmed / cancelled / waitlisted |
| Check-ins | 3,390 → **3,370** | event_id | Admitted / denied / pending; verified / unverified; scanner / manual |

## 6. Data cleaning and preprocessing

- **Import**: `xlsx` → raw JSON (`data/source/*.json`, timestamps written as ISO with `+05:30`) → Postgres `src_*` tables. The original workbooks are preserved unmodified in `data/original/`.
- **Deduplication by stable ID**: 2 daily-marketing rows (AD-C01-0228, AD-C03-0213), 4 history rows and 20 check-ins were exact import retries and are counted once. The importer **fails** if two non-identical rows share an ID. The audit is stored in `src_import_audit` and shown on the *Data & audit* page.
- **Integrity checks (all pass)**: every foreign key resolves; registration, history and check-in person IDs agree; the campaign is identical across person, registration, interaction and check-in (strict single-touch attribution); no registration precedes first-seen; no history ties at the same timestamp.
- **Observations that drive metric rules**: 125 walk-ins (W-prefix) attended without registration or campaign; 20 of the 80 people with denied or pending check-ins were later admitted; 475 attendees have 3 admission events (re-entry); spend is posted in lumps (88% of daily rows are ₹0) and includes vendor credits (−₹1,000 and −₹3,000 on 10 Apr) and post-event ledger adjustments (−₹2,000 on 16 Apr, −₹500 on 18 Apr), so net spend is ₹2,76,500 at 13 Apr and ₹2,74,000 at 20 Apr.

## 7. Data model and relationships

```
src_event ─┐ (immutable historical source, PK = stable source IDs)
src_targets            src_campaigns(campaign_id) ──< src_daily_marketing(activity_id)
src_people(person_id) ──< src_interactions(interaction_id)
          └──< src_registrations(registration_id) ──< src_registration_history(history_id)
                                    └──< src_checkins(event_id)   (registration_id NULL for walk-ins)
src_import_audit

ops_team_members(id) ──< ops_campaigns(id = C01…; new campaigns C08…) ──< ops_tasks, ops_notes, ops_performance_entries
ops_target_versions (dated full-state versions; historical copies are read-only)
ops_ai_proposals (pending/approved/rejected AI actions)   ops_audit_log (every change, with actor)
```
Historical source records are **never edited**. All editable state lives in `ops_*` tables, and every ops row carries `data_origin` = `historical` | `simulated` | `user`.

## 8. Metric definitions (all [C]; the same definitions are served to the AI by `get_data_dictionary`)

| Metric | Definition |
|---|---|
| As-of snapshot | End of the selected day in Asia/Kolkata. Nothing timestamped later is visible; targets use the version in force at that moment. |
| Identified external people | Distinct external `person_id` with `first_seen_at` ≤ snapshot (includes walk-ins first seen at the event) |
| Registrations | Distinct external people with a registration created in the window |
| Confirmed / cancelled / waitlisted / interested | Status of the **latest** history version per `registration_id` effective ≤ snapshot |
| Verified unique external attendees | Distinct external `person_id` with ≥ 1 check-in where `result = admitted` **and** `verification = verified` |
| Attendance conversion | Registered verified attendees ÷ registrations |
| Show rate | Registered verified attendees ÷ confirmed registrations |
| CTR / click→session / session→start | Clicks ÷ impressions; sessions ÷ clicks; starts ÷ sessions (anonymous platform events only) |
| Cost per registration / per verified attendee | Net spend ÷ registrations / ÷ verified attendees (blended includes walk-ins; per campaign uses campaign-attributed attendees) |
| Remaining budget | Approved budget of the active target version − cumulative net spend (with a campaign filter: sum of the filtered campaigns' budgets − their spend) |
| Decision signal | Per campaign, using its thresholds (default ₹150 per verified attendee, 70% show rate). **Stop**: cost > 1.5× target or show rate > 10 pts below minimum. **Change**: above target or below minimum. **Scale**: ≤ 80% of target and show rate ≥ minimum + 5 pts. Otherwise **Hold**. Needs ≥ 30 registrations. Before the event it uses cost per registration vs target × 70% and the confirmation rate as proxies. |

Attribution is **single-touch** (the recorded acquisition campaign). Anonymous spend is never assigned to individuals, and impressions, clicks and sessions are never presented as people.

## 9. Detailed funnel calculations (final snapshot 20 Apr 2025) [C]

**Anonymous marketing funnel (platform events):** 10,29,015 impressions → 32,070 clicks (CTR 3.12%) → 24,645 sessions (76.8% of clicks) → 5,548 registration starts (22.5% of sessions).

**People funnel:** 3,500 campaign-sourced identified people → 2,800 registrations (80.0%) → 2,500 confirmed (89.3%) → 1,925 registered verified attendees (77.0% show rate) **+ 125 walk-ins = 2,050 verified unique external attendees**.
Largest absolute loss: identified → registered (700 people). Weakest conversion: confirmed → attended (77.0%, 575 no-shows).

**Vs revised targets:** people 3,625 / 3,600 (100.7%, but only 3,500 = 97.2% before the walk-ins arrived); registrations 2,800 / 3,200 (87.5%); visitors 2,050 / 2,200 (93.2%); spend ₹2,74,000 / ₹3,00,000 (91.3%). Blended ₹98 per registration and ₹134 per verified attendee.

| Campaign | Spend | Regs | Confirmed | Attendees | Reg→att. | Show rate | ₹/reg | ₹/att. | Signal |
|---|---|---|---|---|---|---|---|---|---|
| Student Referrals | 19,000 | 350 | 320 | 275 | 78.6% | 85.9% | 54 | **69** | Scale |
| Organic Search | 14,000 | 250 | 225 | 195 | 78.0% | 86.7% | 56 | 72 | Scale |
| College Partnerships | 31,000 | 450 | 420 | 385 | **85.6%** | **91.7%** | 69 | 81 | Scale |
| Community Groups | 16,000 | 200 | 185 | 165 | 82.5% | 89.2% | 80 | 97 | Scale |
| Campus Ambassadors | 42,000 | 520 | 480 | 390 | 75.0% | 81.2% | 81 | 108 | Scale |
| Paid Social | 93,000 | 680 | 580 | 340 | 50.0% | 58.6% | 137 | 274 | Stop |
| Creator Partners | 59,000 | 350 | 290 | 175 | 50.0% | 60.3% | 169 | **337** | Stop |

Paid Social and Creators took 55.5% of spend for 26.8% of campaign-attributed attendees. Paid Social's opt-out rate was 12.2% (Creators 8.8%; the other five 3.0–4.0%). Engagement vs attendance (correlational only): brochure downloaders attended at 74.7% vs 61.9%, question submitters at 79.4% vs 68.0%, while nurture emails showed **no** association (69.0% vs 68.7%).

## 10. Base and stretch targets (`strategy/model.py`)

| | 2025 actual [C] | Base | Stretch |
|---|---|---|---|
| Identified people | 3,625 | 4,955 (0.75% of ~6.6 lakh) | 7,215 (1.1%) |
| Registrations | 2,800 | 4,175 | 6,088 |
| Confirmed (90% [A]) | 2,500 | 3,758 | 5,479 |
| Reg → attended | 68.8% | 79% | 80% |
| **Verified unique attendees** | **2,050** | **3,497 (≈3,500)** | **5,212 (5,000+)** |
| Total budget | ₹2.74L | ₹5.37L | ₹8.43L |
| ₹ per registration / per attendee | 98 / 134 | 129 / 153 | 138 / 162 |

Method: each channel's target attendees are built from its own 2025 benchmark [C]. Assumptions [A]:
- Cost per attendee rises with scale^0.35 (diminishing returns).
- New volume converts 4 pts worse than the channel's historical rate.
- Paid Social becomes retargeting-only and Creators move to pay-per-attendee, with costs 15–20% below their 2025 levels.
- The show-up engine recovers 30% (base) / 40% (stretch) of confirmed no-shows.
- Walk-ins rise to 200 / 320.
- Programme costs: ₹40 per group registration subsidy, ₹40 per referred verified attendee, ₹2 per confirmed for WhatsApp/SMS plus ₹15k tooling, ₹20–30k on-site activation.
- A 10% reserve.

Capacity (scaled from the 2025 day and hour shares [C]): stretch ≈ 3,636 unique on day 1 and ≈ 638 first arrivals in the peak hour, so about 7 scanner lanes at ~100 scans per lane per hour [A].

## 11. Growth strategy and prioritisation framework (RICE)

RICE = Reach × Impact (0.5–3) × Confidence ÷ Effort (person-weeks). Contributions are base plan vs each channel's 2025 result. Each attendee is credited to one channel only: 2,050 + 1,617 − 245 + 75 = 3,497.

| Rank | Bet | Reach | Impact | Conf. | Effort | RICE | +Attendees | Budget |
|---|---|---|---|---|---|---|---|---|
| 1 | Show-up engine (WhatsApp RSVP, QR ticket, waitlist release) | 3,760 | 0.5 | 60% | 3 | 376 | +197 | ₹22.5k |
| 2 | Club Pass (college clubs, groups of 5+) | 1,080 | 2 | 80% | 6 | 288 | +515 | ₹1.41L |
| 3 | Squad referrals (reward on verified attendance) | 810 | 2 | 70% | 4 | 284 | +345 | ₹82k |
| 4 | Ambassadors in 60 colleges | 1,040 | 1.5 | 70% | 8 | 137 | +370 | ₹1.03L |
| 5 | Intent capture (SEO pages + community groups) | 700 | 1 | 60% | 4 | 105 | +190 | ₹53k |
| — | Paid Social → retargeting-only test (deprioritised) | 360 | 0.5 | 40% | 2 | 36 | −160 | ₹42k |
| — | Creators → pay-per-attendee pilot (deprioritised) | 180 | 0.5 | 30% | 3 | 9 | −85 | ₹24k |

Rejected: broad paid prospecting, and mass nurture email (no evidence it moves attendance). Tests, timelines, leading indicators and scale/change/stop thresholds are on slides 2–3; the thresholds map directly onto each campaign's editable thresholds in the app.

## 12. Budget allocation

- **Base ₹5.37L**: media ₹3.77L (College Partnerships ₹97.5k, Ambassadors ₹1.03L, Referrals ₹56.9k, Organic ₹25k, Community ₹28k, Paid Social ₹41.8k, Creators ₹24.3k); programmes ₹1.10L (group subsidy ₹43.2k, referral rewards ₹24.8k, show-up engine ₹22.5k, on-site activation ₹20k); reserve ₹49k.
- **Stretch ₹8.43L**: see `strategy/model_output.json`.
- **In the app**: the 2025 per-campaign budgets are a **[SIM] allocation** of the sourced ₹3,00,000, proportional to each campaign's actual net spend (C01 ₹46,000; C02 ₹1,01,500; C03 ₹64,500; C04 ₹34,000; C05 ₹21,000; C06 ₹15,500; C07 ₹17,500). Editing a budget marks its source as `user`.

## 13. Assumptions

All Bengaluru plan numbers are [A] built on the 2025 [C] benchmarks; listed in §10. App-level assumptions:
- The decision thresholds (₹150, 70%) are planning choices.
- The pre-event projection uses the last 14-day registration run-rate and a 70% registration-to-attendance assumption, labelled in the UI.
- Counts in non-historical performance entries are reported increments and cannot be de-duplicated against person IDs.

## 14. Dashboard architecture

`src/lib/metrics/engine.ts` is a **pure function** `computeMetrics(source, ops, {asOf, from, filters, includeNonHistorical})`. Source rows (immutable) are cached per server instance; ops rows are read fresh on every request. So any edit (budget, target version, performance entry, owner, channel) is reflected on the next request. `/api/metrics` serves the dashboard, and the AI tools call the same function.

Dashboard features:
- KPI cards, target vs actual with pace projection, and both funnels (aggregate events and unique people, clearly labelled).
- A ranked campaign table with signals, plus efficiency and contribution charts.
- Daily and weekly trends vs goal, budget utilisation, status distribution, attendance detail, first-arrival histogram and an engagement correlation table.
- Filters: as-of, from, campaign, channel, owner, audience, and include/exclude non-historical entries.

## 15. AI chatbot architecture

```
User question (+ current as-of & filters)
 → Gemini (function calling, temperature 0.2, strict system rules)
 → typed tools (no SQL): get_overview · get_campaign_performance · get_funnel · get_trend · get_attendance_details ·
   get_engagement_analysis · get_targets · compare_snapshots · estimate_budget_shift · list_campaigns · list_tasks ·
   list_team_members · get_data_dictionary · propose_task · propose_campaign_update
 → same metrics engine / services as the dashboard
 → evidence-based answer (the tool calls are shown as "Evidence" in the UI)
 → optional proposal card → human clicks Approve → server executes via the same validated service → audit log
```

- The model **cannot write**. `propose_*` validates the request (real owner and campaign IDs, dates, schema) and stores a *pending* proposal; only `POST /api/ai/proposals/:id` (a user click) executes it. Each proposal can only be approved once.
- Honesty: every number must come from a tool result in the current turn; the rules require denominators, separating facts, calculations and assumptions, and correlation ≠ causation. Questions about unavailable data (demographics, colleges, revenue, reasons, creatives, venue capacity…) are checked against `get_data_dictionary`.
- Follow-ups: the last 16 turns are sent; tools are re-called each turn, so answers reflect changed data.
- The API key is read **only on the server** (`GEMINI_API_KEY`). Without it, the chat returns a clear configuration message and everything else works. Model thought signatures are passed back verbatim (needed for Gemini 3 function calling).

## 16. Database design

See §7. Postgres in production; [PGlite](https://pglite.dev) (Postgres compiled to WASM) persisted in `./.data/pglite` for zero-setup local runs. Schema creation and import run automatically and idempotently on first request (`ensureDb()`), with explicit IDs so two concurrent cold starts cannot duplicate seed rows. *Data & audit → Reset operational data* restores the seeded operational state without touching source tables.

## 17. Setup instructions (local)

```bash
# Node 20+
npm install
npm run dev            # http://localhost:3000 — first request imports the dataset (~3 s)
npm test               # 20 tests (golden numbers + full workflow)
npm run build && npm start
```
Create `.env.local` from `.env.example` and set `GEMINI_API_KEY` to enable the analyst.

## 18. Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` (or `POSTGRES_URL`) | Production | Postgres connection string (Neon pooled URL works; `prepare:false` is set) |
| `GEMINI_API_KEY` | For AI | Google AI Studio key; server-side only |
| `GEMINI_MODEL` | No | Primary model (deployed with `gemini-3.8-flash`; code default `gemini-2.5-flash`) |
| `GEMINI_FALLBACK_MODELS` | No | Comma-separated fallbacks if the primary is overloaded or retired (default `gemini-flash-latest,gemini-flash-lite-latest`). Transient 429/5xx errors are retried 3× with backoff first. |
| `PGLITE_DIR` | No | Local embedded DB folder (default `./.data/pglite`; `memory` for tests) |

## 19. Deployment instructions (Vercel + Neon, free tiers)

1. Push this folder to a new GitHub repository (do not commit `.env*` or `.data`).
2. On vercel.com, sign in with GitHub → **Add New → Project** → import the repo (framework auto-detected: Next.js) → **Deploy**.
3. In the Vercel project: **Storage → Create Database → Neon (Postgres)** → connect it to the project for all environments. This injects `DATABASE_URL`.
4. **Settings → Environment Variables**: add `GEMINI_API_KEY` (from https://aistudio.google.com/apikey) and optionally `GEMINI_MODEL`.
5. **Deployments → Redeploy**. Open `https://<app>.vercel.app/api/meta` once; the first call creates the tables and imports the dataset (~10–20 s). Then open the app.

## 20. Tools and technologies used

- Next.js 15, React 19, TypeScript, Tailwind CSS 4, Recharts 3, lucide-react, react-markdown, zod
- postgres.js, PGlite, Vitest
- Google Gemini API (REST `generateContent` with function declarations)
- Python/pandas for the independent EDA and reference numbers (`tests/golden.json`)
- Built with Claude (Anthropic) as a coding and analysis assistant. All code, numbers and claims were checked by tests, by independent Python recalculation, or against the cited sources.

## 21. Testing performed

- **Golden tests** (`tests/metrics.test.ts`): 7 as-of snapshots (15 Feb → 20 Apr) × all KPIs and all 7 campaigns match an independent pandas implementation; dedupe counts; exclusion of internal, staff and test people; no leakage before the event (0 attendees on 11 Apr; launch-plan targets before 15 Mar); filters; signals; pre/post vendor-credit spend.
- **Workflow tests** (`tests/workflow.test.ts`), with a scripted model provider (no network):
  - Diagnose Paid Social → the model reads ₹273.5 per attendee from the tool → proposes a task → **nothing is written** → approve → the task exists with owner, deadline and `ai_analyst` source → double approval is rejected.
  - An invalid owner is rejected before reaching the user.
  - A budget change and a new spend entry recalculate remaining budget and blended cost per attendee (294,000 ÷ 2,050), and the historical-only view stays at ₹2,74,000.
  - A user target version applies from its effective date.
  - The data dictionary declares demographics unavailable.
  - Input validation, unknown tools and bad arguments are handled; seeding is idempotent.
- **Browser end-to-end** (headless Chrome against a production build with a local mock of the Gemini REST API): dashboard → ask the analyst → evidence table → proposal card → Approve → task appears in the task manager; the demographic question gets "not available"; no console errors.
- **Not tested here**: the live Gemini API, because Google endpoints are unreachable from the build sandbox. The request and response shapes follow the official REST docs, and the mock validates them. Do one live check after setting your key (see "Demo script" below).

### Demo script (the required workflow)
1. Open the dashboard (as of 20 Apr 2025). Paid Social and Creator Partners show **Stop**.
2. Click ✨ on the Paid Social row: "Diagnose Paid Social…".
3. Follow-up: "What's its cost per verified attendee vs College Partnerships?"
4. "What should we do? Create a task." Review the evidence and approve the card.
5. Open Tasks: the task shows "AI · approved".
6. Campaigns → Paid Social → set budget to ₹60,000 (or add a ₹20,000 spend entry).
7. The dashboard recalculates remaining budget and costs.
8. Ask the same question again: the answer uses the new numbers.
9. Ask "What is the age split of attendees?": the analyst says the data does not contain it.

## 22. Known limitations

- Attribution is single-touch as recorded; the data cannot measure true incrementality, so any causal claim needs the planned holdout tests.
- Per-campaign 2025 budgets are simulated; spend is real ledger data.
- Counts in non-historical performance entries are aggregates that cannot be de-duplicated against people.
- The Bengaluru plan is a model on a fictional 2025 benchmark; the city figures come from secondary sources, and the student population (2019) is dated.
- No authentication or roles (single-team demo); anyone with the link can edit (*Reset operational data* restores the seed).
- Chat history is kept in the browser session, not the database.
- Daily cost ratios are not meaningful because spend posts in lumps; weekly and cumulative views are used.
