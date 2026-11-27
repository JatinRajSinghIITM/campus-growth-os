"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "./ui";

export interface Meta {
  event: { name: string; historyStart: string; historyEnd: string; startsAt: number; endsAt: number };
  defaultAsOf: string;
  options: { campaigns: { id: string; name: string }[]; channels: string[]; owners: { id: string; name: string }[]; audiences: string[] };
  importAudit: { table: string; raw: number; unique: number; duplicates: number; duplicateIds: string }[];
  counts: Record<string, number>;
  dictionary: { event: string; available: { entity: string; fields: string }[]; notAvailable: string[]; metricDefinitions: Record<string, string>; attribution: string };
  aiConfigured: boolean; aiModel: string; database: string;
}
export interface ViewState { asOf: string; from: string; campaignId: string; channel: string; ownerId: string; audience: string; includeSimulated: boolean }

interface Ctx {
  meta: Meta | null; view: ViewState; setView: (p: Partial<ViewState>) => void; resetView: () => void;
  version: number; bump: () => void; metaError: string | null;
  analystOpen: boolean; setAnalystOpen: (v: boolean) => void; analystPrompt: string | null; askAnalyst: (q: string) => void; clearPrompt: () => void;
}
const AppCtx = createContext<Ctx | null>(null);
const EMPTY: Omit<ViewState, "asOf"> = { from: "", campaignId: "", channel: "", ownerId: "", audience: "", includeSimulated: true };

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [view, setViewState] = useState<ViewState>({ asOf: "", ...EMPTY });
  const [version, setVersion] = useState(0);
  const [analystOpen, setAnalystOpen] = useState(false);
  const [analystPrompt, setAnalystPrompt] = useState<string | null>(null);

  const loadMeta = useCallback(() => {
    api<Meta>("/api/meta").then((m) => {
      setMeta(m);
      setViewState((v) => {
        if (v.asOf) return v;
        let saved: Partial<ViewState> = {};
        try { saved = JSON.parse(localStorage.getItem("cgos:view") ?? "{}"); } catch { /* ignore */ }
        return { ...v, ...saved, asOf: saved.asOf || m.defaultAsOf };
      });
    }).catch((e) => setMetaError(e.message));
  }, []);
  useEffect(loadMeta, [loadMeta]);

  useEffect(() => {
    const f = () => { setVersion((x) => x + 1); loadMeta(); };
    window.addEventListener("cgos:data-changed", f);
    return () => window.removeEventListener("cgos:data-changed", f);
  }, [loadMeta]);

  const setView = useCallback((p: Partial<ViewState>) => {
    setViewState((v) => {
      const n = { ...v, ...p };
      try { localStorage.setItem("cgos:view", JSON.stringify(n)); } catch { /* ignore */ }
      return n;
    });
  }, []);
  const resetView = useCallback(() => { if (meta) setView({ asOf: meta.defaultAsOf, ...EMPTY }); }, [meta, setView]);

  const value = useMemo<Ctx>(() => ({
    meta, view, setView, resetView, version, bump: () => setVersion((x) => x + 1), metaError,
    analystOpen, setAnalystOpen, analystPrompt,
    askAnalyst: (q: string) => { setAnalystPrompt(q); setAnalystOpen(true); },
    clearPrompt: () => setAnalystPrompt(null),
  }), [meta, view, setView, resetView, version, metaError, analystOpen, analystPrompt]);
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

export function useApp() {
  const c = useContext(AppCtx);
  if (!c) throw new Error("useApp outside provider");
  return c;
}

export function viewQuery(v: ViewState, overrides: Partial<ViewState> = {}) {
  const x = { ...v, ...overrides };
  const p = new URLSearchParams();
  if (x.asOf) p.set("asOf", x.asOf);
  if (x.from) p.set("from", x.from);
  if (x.campaignId) p.set("campaignId", x.campaignId);
  if (x.channel) p.set("channel", x.channel);
  if (x.ownerId) p.set("ownerId", x.ownerId);
  if (x.audience) p.set("audience", x.audience);
  if (!x.includeSimulated) p.set("includeSimulated", "false");
  return p.toString();
}

/** Fetch JSON that refreshes when the view or data version changes. */
export function useFetch<T>(url: string | null) {
  const { version } = useApp();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    setLoading(true);
    api<T>(url).then((d) => { if (alive) { setData(d); setError(null); } }).catch((e) => alive && setError(e.message)).finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [url, version, tick]);
  return { data, error, loading, reload: () => setTick((t) => t + 1) };
}
