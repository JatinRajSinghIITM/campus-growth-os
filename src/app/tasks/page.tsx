"use client";
import { useMemo, useState } from "react";
import { useApp, useFetch } from "@/components/AppState";
import { TaskTable, type Task } from "@/components/Tasks";
import { Card, ErrorNote, Select } from "@/components/ui";

export default function TasksPage() {
  const { meta } = useApp();
  const { data, error } = useFetch<Task[]>("/api/tasks");
  const [status, setStatus] = useState(""); const [owner, setOwner] = useState(""); const [camp, setCamp] = useState("");
  const tasks = useMemo(() => (data ?? []).filter((t) => (!status || t.status === status) && (!owner || t.owner_id === owner) && (!camp || (camp === "general" ? !t.campaign_id : t.campaign_id === camp))), [data, status, owner, camp]);
  const counts = useMemo(() => { const c: Record<string, number> = { todo: 0, in_progress: 0, blocked: 0, done: 0 }; (data ?? []).forEach((t) => (c[t.status] = (c[t.status] ?? 0) + 1)); return c; }, [data]);
  const today = new Date().toISOString().slice(0, 10);
  const overdue = (data ?? []).filter((t) => t.status !== "done" && t.due_date && t.due_date < today).length;
  return (
    <div className="space-y-5">
      <div><h1 className="text-xl font-semibold">Tasks</h1><p className="text-sm text-ink-2">Owners, deadlines and progress across all campaigns. Tasks approved from the AI analyst appear here with an “AI · approved” tag.</p></div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {[["To do", counts.todo], ["In progress", counts.in_progress], ["Blocked", counts.blocked], ["Done", counts.done], ["Overdue (vs today)", overdue]].map(([l, v]) => <Card key={String(l)} bodyClass="px-4 py-3"><div className="text-[11px] uppercase tracking-wide text-ink-3">{l}</div><div className="tabular mt-1 text-xl font-semibold">{v}</div></Card>)}
      </div>
      <Card title="All tasks" action={
        <div className="flex gap-2">
          <Select value={camp} onChange={(e) => setCamp(e.target.value)} className="!w-auto !py-1 text-xs"><option value="">All campaigns</option><option value="general">General</option>{meta?.options.campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
          <Select value={owner} onChange={(e) => setOwner(e.target.value)} className="!w-auto !py-1 text-xs"><option value="">All owners</option>{meta?.options.owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select>
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="!w-auto !py-1 text-xs"><option value="">All statuses</option>{["todo", "in_progress", "blocked", "done"].map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</Select>
        </div>}>
        <ErrorNote error={error} />
        <TaskTable tasks={tasks} />
      </Card>
    </div>
  );
}
