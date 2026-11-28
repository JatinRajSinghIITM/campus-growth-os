/**
 * AI Growth Analyst orchestration:
 *   user question -> model -> (tool calls -> engine/services -> tool results)* -> grounded answer
 * Pending proposals created by tools are returned to the UI as approval cards.
 */
import { TOOL_DECLARATIONS, executeTool, type ToolContext } from "./tools";
import { getMetrics } from "@/lib/metrics";
import { listTeam } from "@/lib/services/ops";

export interface Part { text?: string; functionCall?: { name: string; args?: Record<string, unknown> }; functionResponse?: { name: string; response: unknown }; thoughtSignature?: string; thought?: boolean }
export interface Content { role: "user" | "model"; parts: Part[] }
export interface GenerateRequest { systemInstruction: string; contents: Content[]; tools: typeof TOOL_DECLARATIONS }
export interface ModelProvider { name: string; generate(req: GenerateRequest): Promise<Content> }

export class AIConfigError extends Error { status = 503; }

const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Gemini REST provider with resilience:
 * - retries transient errors (429/5xx) with backoff,
 * - then falls back through GEMINI_FALLBACK_MODELS (comma-separated) if the primary model is overloaded or retired.
 * Once a model succeeds within a request it is kept for the rest of that request (thought signatures stay consistent).
 */
export function geminiProvider(): ModelProvider {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new AIConfigError("AI analyst is not configured: set GEMINI_API_KEY on the server (see README). Dashboard and campaign tools still work.");
  const primary = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const fallbacks = (process.env.GEMINI_FALLBACK_MODELS ?? "gemini-flash-latest,gemini-flash-lite-latest").split(",").map((m) => m.trim()).filter(Boolean);
  const models = [primary, ...fallbacks.filter((m) => m !== primary)];
  const base = process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com";
  const retryDelayMs = Number(process.env.GEMINI_RETRY_DELAY_MS ?? 800);
  const callTimeoutMs = Number(process.env.GEMINI_TIMEOUT_MS ?? 20000);
  const deadline = Date.now() + Number(process.env.GEMINI_TOTAL_BUDGET_MS ?? 50000); // stay under the 60s serverless limit
  let sticky: string | null = null;
  const thinking = (model: string) =>
    /^gemini-3/.test(model) ? { thinkingConfig: { thinkingLevel: "low" } } : /^gemini-2\.5-flash/.test(model) ? { thinkingConfig: { thinkingBudget: 512 } } : {};
  const provider: ModelProvider = {
    name: `gemini:${primary}`,
    async generate(req) {
      const order = sticky ? [sticky] : models;
      let lastError = "";
      for (const model of order) {
        for (let attempt = 0; attempt < 3; attempt++) {
          const remaining = deadline - Date.now();
          if (remaining < 3000) { lastError = "Time budget exhausted"; break; }
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), Math.min(callTimeoutMs, remaining - 1000));
          let res: Response;
          try {
            res = await fetch(`${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
            method: "POST",
            signal: ctrl.signal,
            headers: { "Content-Type": "application/json", "x-goog-api-key": key },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: req.systemInstruction }] },
              contents: req.contents,
              tools: [{ functionDeclarations: req.tools }],
              toolConfig: { functionCallingConfig: { mode: "AUTO" } },
              generationConfig: { temperature: 0.2, ...thinking(model) },
            }),
            });
          } catch (e) {
            clearTimeout(timer);
            lastError = (e as Error).name === "AbortError" ? `Gemini (${model}) did not respond in time` : `Network error calling Gemini (${model}): ${(e as Error).message}`;
            break; // slow/hanging model -> try the next model rather than waiting again
          }
          clearTimeout(timer);
          const body = await res.json().catch(() => ({}));
          if (res.ok) {
            sticky = model;
            provider.name = `gemini:${model}`;
            const cand = body?.candidates?.[0];
            if (!cand?.content?.parts) {
              const reason = cand?.finishReason ?? body?.promptFeedback?.blockReason ?? "no content";
              return { role: "model", parts: [{ text: `I could not produce an answer (model returned: ${reason}). Please rephrase.` }] };
            }
            return { role: "model", parts: cand.content.parts as Part[] };
          }
          lastError = `Gemini API error ${res.status} (${model}): ${body?.error?.message ?? res.statusText}`;
          if (RETRYABLE.has(res.status) && attempt < 1 && deadline - Date.now() > 10000) { await sleep(retryDelayMs); continue; }
          break; // non-retryable (e.g. 404 retired model) or retries exhausted -> next model
        }
        if (sticky) break; // never switch models mid-conversation once one has answered
        if (deadline - Date.now() < 3000) break;
      }
      throw new Error(`${lastError}. The AI service is busy or unavailable — please try again in a minute. Dashboard and campaign tools are unaffected.`);
    },
  };
  return provider;
}

export function systemPrompt(ctx: ToolContext, today: string, snapshot = "") {
  return `You are the AI Growth Analyst inside "Campus Growth OS", the internal growth command center for CampusFest (attendee growth).
You work with the festival team like a senior growth product analyst. You answer ONLY from the application's current data, retrieved through tools.

CONTEXT
- The user is currently viewing the snapshot as_of=${ctx.defaultAsOf} (end of day, Asia/Kolkata)${ctx.uiFilters && Object.values(ctx.uiFilters).some(Boolean) ? ` with dashboard filters ${JSON.stringify(ctx.uiFilters)}` : ""}. Use this as_of unless the user asks about another date.
- Historical data: CampusFest 2025, festival 12–13 Apr 2025, data 15 Jan–20 Apr 2025. Operational records (budgets, targets, tasks, user/simulated entries) may have been edited by the team — always re-fetch; never reuse numbers from earlier in the chat after the user says something changed.
- Real-world date today: ${today}. Task due dates you propose must be on or after today (the team is acting now, using CampusFest 2025 as the benchmark). The planned next edition is in Bengaluru; its plan figures are not in the app data.

HARD RULES
1. Every number you state must come from the LIVE SNAPSHOT below (recomputed from the database for this request) or from a tool result in THIS turn. Never estimate, recall from earlier messages, or invent figures. Use the snapshot directly when it answers the question; call tools only for detail it lacks (funnel stages, trends, attendance, engagement, other dates, filters). Keep tool calls to the minimum.
2. Name the metric and its denominator when giving rates (e.g. "show rate 58.6% = 340 attendees ÷ 580 confirmed").
3. Separate FACTS (tool data), CALCULATIONS (your arithmetic on tool data — show it), and ASSUMPTIONS/HYPOTHESES (label them). Correlation is not causation: say when evidence is only associational.
4. If a question needs data that may not exist (demographics, colleges, revenue, reasons, creatives, venue, etc.), call get_data_dictionary and say clearly what is unavailable. Do not guess. Offer the closest answer the data does support.
5. Anonymous impressions/clicks/sessions/starts are platform events, not people. Never call them people or unique users.
6. Attendance means verified unique external attendees (admitted + verified, distinct person, external only).
7. Actions: you may only PROPOSE via propose_task or propose_campaign_update. Proposals are NOT applied until the user clicks Approve on the card. Never say a task was created or a budget changed; say "I've prepared a proposal — approve it on the card to apply it." Use real owner ids from the snapshot (the campaign's owner unless the user names someone) and a concrete due date. When the user asks you to create a task or change a campaign, call the propose tool IMMEDIATELY using snapshot data — no extra lookups. Only propose when the user asks for action or agrees to your suggestion, or when you recommend an action — then propose at most one or two.
8. For recommendations include: supporting metrics, reasoning, expected impact (with stated assumptions, e.g. via estimate_budget_shift), risks, and a suggested next action.
10. Resolve follow-ups ("it", "that campaign") from the conversation.
11. Use ₹ with Indian digit grouping (₹2,74,000). Be concise: short paragraphs or bullets, a small markdown table only when comparing several campaigns. No filler.${snapshot ? `\n\nLIVE SNAPSHOT (as_of=${ctx.defaultAsOf}, all campaigns, computed from the database for this request)\n${snapshot}` : ""}`;
}

export interface ChatTurn { role: "user" | "assistant"; content: string }
export interface AnalystResult { answer: string; toolCalls: { name: string; args: unknown; ok: boolean; error?: string }[]; proposals: unknown[]; model: string }

export async function runAnalyst(turns: ChatTurn[], ctx: ToolContext, provider: ModelProvider, maxSteps = 6): Promise<AnalystResult> {
  const contents: Content[] = turns.slice(-16).map((t) => ({ role: t.role === "assistant" ? "model" : "user", parts: [{ text: t.content }] }));
  const sys = systemPrompt(ctx, new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10), await buildSnapshot(ctx.defaultAsOf).catch(() => ""));
  const toolCalls: AnalystResult["toolCalls"] = [];
  const proposals: unknown[] = [];
  for (let step = 0; step < maxSteps; step++) {
    let reply: Content;
    try {
      reply = await provider.generate({ systemInstruction: sys, contents, tools: TOOL_DECLARATIONS });
    } catch (e) {
      if (proposals.length) return { answer: "I've prepared the proposal below with the supporting metrics — review it and click **Approve & save** to apply it. (The AI service was slow to write a longer explanation.)", toolCalls, proposals, model: provider.name };
      throw e;
    }
    contents.push(reply); // keep parts verbatim (incl. thought signatures)
    const calls = reply.parts.filter((p) => p.functionCall);
    if (!calls.length) {
      const text = reply.parts.filter((p) => p.text && !p.thought).map((p) => p.text).join("").trim();
      return { answer: text || "I don't have an answer for that.", toolCalls, proposals, model: provider.name };
    }
    const responses: Part[] = [];
    for (const c of calls) {
      const { name, args = {} } = c.functionCall!;
      const res = await executeTool(name, args, ctx);
      toolCalls.push({ name, args, ok: res.ok, error: res.ok ? undefined : res.error });
      if (res.ok && (name === "propose_task" || name === "propose_campaign_update")) proposals.push(res.data);
      responses.push({ functionResponse: { name, response: res.ok ? { result: res.data } : { error: res.error } } });
    }
    contents.push({ role: "user", parts: responses });
  }
  return { answer: "I ran out of analysis steps before finishing. Please narrow the question.", toolCalls, proposals, model: provider.name };
}

/** Compact, freshly computed snapshot injected into the system prompt so most questions need no tool round-trips. */
export async function buildSnapshot(asOf: string): Promise<string> {
  const [m, team] = await Promise.all([getMetrics({ asOf }), listTeam()]);
  const k = m.kpis;
  const r = (x: number | null) => (x === null ? "n/a" : String(Math.round(x * 10) / 10));
  const p = (x: number | null) => (x === null ? "n/a" : `${(x * 100).toFixed(1)}%`);
  const lines = [
    `Event phase: ${m.context.eventPhase}; festival ${m.context.eventStart}–${m.context.eventEnd}; active target: ${m.context.activeTarget?.label ?? "none"}.`,
    `KPIs: identified external people ${k.identifiedPeople} (campaign-sourced ${k.campaignAttributedPeople}, walk-ins ${k.walkInPeople}); registrations ${k.registrations}; confirmed ${k.confirmed}; cancelled ${k.cancelled}; waitlisted ${k.waitlisted}; interested ${k.interested}; verified unique external attendees ${k.verifiedAttendees} (registered ${k.registeredAttendees}, walk-ins ${k.walkInAttendees}); attendance conversion ${p(k.attendanceConversion)} (registered attendees ÷ registrations); show rate ${p(k.showRate)} (registered attendees ÷ confirmed); confirmed no-shows ${k.confirmedNoShows ?? "n/a"}; cumulative net spend ₹${k.cumulativeSpend}; approved budget ₹${k.budget}; remaining ₹${k.remainingBudget}; allocated across campaigns ₹${k.allocatedAcrossCampaigns}; cost/registration ₹${r(k.costPerRegistration)}; cost/verified attendee ₹${r(k.costPerVerifiedAttendee)} blended.`,
    m.targetPace ? `Target vs actual: people ${m.targetPace.identifiedPeople.actual}/${m.targetPace.identifiedPeople.goal}; registrations ${m.targetPace.registrations.actual}/${m.targetPace.registrations.goal}; visitors ${m.targetPace.visitors.actual}/${m.targetPace.visitors.goal}; budget ₹${m.targetPace.budget.spent}/₹${m.targetPace.budget.approved}.` : "No active target.",
    m.funnel.weakestPersonLevelConversion ? `Weakest person-level step: ${m.funnel.weakestPersonLevelConversion.from} → ${m.funnel.weakestPersonLevelConversion.to} ${p(m.funnel.weakestPersonLevelConversion.conversion)} (${m.funnel.weakestPersonLevelConversion.peopleLost} lost). Largest absolute drop: ${m.funnel.largestPersonLevelDropOff?.from} → ${m.funnel.largestPersonLevelDropOff?.to} (${m.funnel.largestPersonLevelDropOff?.peopleLost} lost).` : "",
    "Campaigns (id | name | owner id/name | status | budget ₹ | cumulative spend ₹ | people | regs | confirmed | cancelled | verified attendees | show rate | reg→attend | ₹/reg | ₹/verified attendee | spend share | attendee share | signal):",
    ...m.campaigns.map((c) => `${c.campaignId} | ${c.name} | ${c.ownerId}/${c.ownerName} | ${c.status} | ${c.budget ?? "n/a"} | ${c.cumulativeSpend} | ${c.identifiedPeople} | ${c.registrations} | ${c.confirmed} | ${c.cancelled} | ${c.verifiedAttendees} | ${p(c.showRate)} | ${p(c.registrationToAttendance)} | ${r(c.costPerRegistration)} | ${r(c.costPerAttendee)} | ${p(c.spendShare)} | ${p(c.attendeeShare)} | ${c.signal}${c.nonHistorical.entries ? ` (incl. ${c.nonHistorical.entries} non-historical entries)` : ""}`),
    `Team: ${team.map((t) => `${t.id} ${t.name}`).join("; ")}.`,
    `Non-historical entries included: ${m.dataNotes.nonHistorical.entries}.`,
  ];
  return lines.filter(Boolean).join("\n");
}
