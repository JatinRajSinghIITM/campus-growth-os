import { describe, it, expect, beforeAll, afterAll } from "vitest";
import http from "node:http";
import { geminiProvider } from "@/lib/ai/orchestrator";

let server: http.Server; const calls: string[] = [];
beforeAll(async () => {
  server = http.createServer((req, res) => {
    calls.push(req.url!);
    if (req.url!.includes("slow-model")) return; // never responds
    const busy = req.url!.includes("busy-model");
    const retired = req.url!.includes("old-model");
    res.writeHead(busy ? 503 : retired ? 404 : 200, { "content-type": "application/json" });
    res.end(JSON.stringify(busy || retired ? { error: { message: busy ? "overloaded" : "retired" } } : { candidates: [{ content: { role: "model", parts: [{ text: "ok" }] } }] }));
  });
  await new Promise<void>((r) => server.listen(4011, r));
  Object.assign(process.env, { GEMINI_API_KEY: "k", GEMINI_BASE_URL: "http://localhost:4011", GEMINI_RETRY_DELAY_MS: "1" });
});
afterAll(() => server.close());

describe("gemini provider resilience", () => {
  it("retries a busy model then falls back", async () => {
    process.env.GEMINI_MODEL = "busy-model"; process.env.GEMINI_FALLBACK_MODELS = "old-model,good-model";
    const p = geminiProvider();
    const out = await p.generate({ systemInstruction: "s", contents: [{ role: "user", parts: [{ text: "hi" }] }], tools: [] });
    expect(out.parts[0].text).toBe("ok");
    expect(calls.filter((c) => c.includes("busy-model")).length).toBe(2);
    expect(calls.filter((c) => c.includes("old-model")).length).toBe(1);
    expect(p.name).toBe("gemini:good-model");
  });
  it("times out a hanging model and falls back within budget", async () => {
    Object.assign(process.env, { GEMINI_MODEL: "slow-model", GEMINI_FALLBACK_MODELS: "good-model", GEMINI_TIMEOUT_MS: "300" });
    const t0 = Date.now();
    const out = await geminiProvider().generate({ systemInstruction: "s", contents: [], tools: [] });
    expect(out.parts[0].text).toBe("ok");
    expect(Date.now() - t0).toBeLessThan(3000);
    delete process.env.GEMINI_TIMEOUT_MS;
  });
  it("gives a clear error when every model fails", async () => {
    process.env.GEMINI_MODEL = "busy-model"; process.env.GEMINI_FALLBACK_MODELS = "old-model";
    await expect(geminiProvider().generate({ systemInstruction: "s", contents: [], tools: [] })).rejects.toThrow(/try again in a minute/);
  });
});
