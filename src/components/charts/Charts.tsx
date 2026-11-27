"use client";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { compact, inr, num, pct } from "../ui";

const AXIS = { fontSize: 11, fill: "#5d6470" };
const GRID = "#eef0f3";
const S1 = "#257de0", S2 = "#f47230", S3 = "#00b894", GOAL = "#8a909b";
const tipStyle = { fontSize: 12, borderRadius: 8, border: "1px solid #e4e7ec", boxShadow: "0 4px 12px rgba(0,0,0,0.06)" };
const shortDate = (d: string) => { const [, m, day] = d.split("-"); return `${Number(day)} ${["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m)]}`; };

/** Horizontal funnel bars: ordinal blue steps, each panel on its own scale. */
export function FunnelBars({ stages }: { stages: { label: string; value: number; conversionFromPrevious: number | null; dropOffFromPrevious: number | null }[] }) {
  const max = Math.max(1, ...stages.map((s) => s.value));
  const shades = ["#1757ac", "#1b64be", "#2370cd", "#257de0", "#338ced", "#519ced"];
  return (
    <div className="space-y-2.5">
      {stages.map((s, i) => (
        <div key={s.label} className="group">
          <div className="mb-1 flex items-baseline justify-between text-xs">
            <span className="text-ink-2">{s.label}</span>
            <span className="tabular font-semibold text-ink">{num(s.value)}</span>
          </div>
          <div className="h-6 w-full rounded-md bg-slate-100" title={`${s.label}: ${num(s.value)}${s.conversionFromPrevious !== null ? ` · ${pct(s.conversionFromPrevious)} of previous stage` : ""}`}>
            <div className="h-6 rounded-md transition-all" style={{ width: `${Math.max(0.6, (s.value / max) * 100)}%`, background: shades[Math.min(i, shades.length - 1)] }} />
          </div>
          {i < stages.length - 1 && stages[i + 1].conversionFromPrevious !== null && (
            <div className="mt-1 pl-1 text-[11px] text-ink-3">↓ {pct(stages[i + 1].conversionFromPrevious)} continue · {num(stages[i + 1].dropOffFromPrevious)} drop off</div>
          )}
        </div>
      ))}
    </div>
  );
}

export function CpaChart({ rows, threshold }: { rows: { name: string; costPerAttendee: number | null }[]; threshold: number | null }) {
  const data = rows.filter((r) => r.costPerAttendee !== null).map((r) => ({ name: r.name, value: Math.round(r.costPerAttendee!) })).sort((a, b) => a.value - b.value);
  if (!data.length) return <p className="py-10 text-center text-xs text-ink-3">No verified attendees yet at this snapshot, so cost per attendee is undefined.</p>;
  return (
    <ResponsiveContainer width="100%" height={Math.max(180, data.length * 34)}>
      <BarChart data={data} layout="vertical" margin={{ left: 8, right: 40, top: 4, bottom: 4 }}>
        <CartesianGrid horizontal={false} stroke={GRID} />
        <XAxis type="number" tick={AXIS} tickFormatter={(v) => `₹${v}`} axisLine={false} tickLine={false} />
        <YAxis type="category" dataKey="name" tick={AXIS} width={130} axisLine={false} tickLine={false} />
        <Tooltip contentStyle={tipStyle} formatter={(v) => [inr(Number(v)), "Cost per verified attendee"]} cursor={{ fill: "#f1f5f9" }} />
        {threshold && <ReferenceLine x={threshold} stroke={GOAL} strokeDasharray="4 3" label={{ value: `Target ₹${threshold}`, position: "top", fontSize: 10, fill: "#5d6470" }} />}
        <Bar dataKey="value" fill={S1} radius={[0, 4, 4, 0]} barSize={16} label={{ position: "right", fontSize: 11, fill: "#191c21", formatter: (v: unknown) => `₹${v}` }} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function ShareChart({ rows }: { rows: { name: string; spendShare: number | null; attendeeShare: number | null }[] }) {
  const data = rows.map((r) => ({ name: r.name, spend: r.spendShare ? +(r.spendShare * 100).toFixed(1) : 0, attendees: r.attendeeShare ? +(r.attendeeShare * 100).toFixed(1) : 0 }));
  return (
    <ResponsiveContainer width="100%" height={270}>
      <BarChart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 4 }} barGap={2}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="name" tick={{ ...AXIS, fontSize: 10 }} interval={0} angle={-25} textAnchor="end" height={70} axisLine={false} tickLine={false} />
        <YAxis tick={AXIS} tickFormatter={(v) => `${v}%`} axisLine={false} tickLine={false} />
        <Tooltip contentStyle={tipStyle} formatter={(v, n) => [`${v}%`, n === "spend" ? "Share of spend" : "Share of attributed attendees"]} cursor={{ fill: "#f1f5f9" }} />
        <Legend wrapperStyle={{ fontSize: 11 }} formatter={(v) => (v === "spend" ? "Share of spend" : "Share of attributed attendees")} />
        <Bar dataKey="spend" fill={S1} radius={[4, 4, 0, 0]} barSize={14} />
        <Bar dataKey="attendees" fill={S2} radius={[4, 4, 0, 0]} barSize={14} />
      </BarChart>
    </ResponsiveContainer>
  );
}

type Week = { weekStart: string; newRegistrations: number; cancellations: number; spend: number; cumulativeRegistrations: number; confirmedInForce: number; registrationGoal: number | null; cumulativeSpend: number; budgetGoal: number | null; cumulativeVerifiedAttendees: number; visitorsGoal: number | null };
type Day = Week & { date: string };

export function WeeklyRegistrations({ weeks }: { weeks: Week[] }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={weeks} margin={{ left: -10, right: 8, top: 8, bottom: 0 }} barGap={2}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="weekStart" tickFormatter={shortDate} tick={AXIS} axisLine={false} tickLine={false} />
        <YAxis tick={AXIS} axisLine={false} tickLine={false} />
        <Tooltip contentStyle={tipStyle} labelFormatter={(l) => `Week of ${shortDate(String(l))}`} cursor={{ fill: "#f1f5f9" }} />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        <Bar dataKey="newRegistrations" name="New registrations" fill={S1} radius={[4, 4, 0, 0]} />
        <Bar dataKey="cancellations" name="Cancellations" fill={S2} radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function CumulativeVsGoal({ days }: { days: Day[] }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <LineChart data={days} margin={{ left: -4, right: 8, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="date" tickFormatter={shortDate} tick={AXIS} minTickGap={40} axisLine={false} tickLine={false} />
        <YAxis tick={AXIS} tickFormatter={compact} axisLine={false} tickLine={false} />
        <Tooltip contentStyle={tipStyle} labelFormatter={(l) => shortDate(String(l))} formatter={(v) => num(Number(v))} />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        <Line type="stepAfter" dataKey="registrationGoal" name="Registration goal" stroke={GOAL} strokeDasharray="5 4" dot={false} strokeWidth={1.5} />
        <Line type="monotone" dataKey="cumulativeRegistrations" name="Cumulative registrations" stroke={S1} dot={false} strokeWidth={2} />
        <Line type="monotone" dataKey="confirmedInForce" name="Confirmed (in force)" stroke={S3} dot={false} strokeWidth={2} />
        <Line type="monotone" dataKey="cumulativeVerifiedAttendees" name="Verified attendees" stroke={S2} dot={false} strokeWidth={2} />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function SpendVsBudget({ days }: { days: Day[] }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <LineChart data={days} margin={{ left: 4, right: 8, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="date" tickFormatter={shortDate} tick={AXIS} minTickGap={40} axisLine={false} tickLine={false} />
        <YAxis tick={AXIS} tickFormatter={(v) => `₹${compact(v)}`} axisLine={false} tickLine={false} />
        <Tooltip contentStyle={tipStyle} labelFormatter={(l) => shortDate(String(l))} formatter={(v) => inr(Number(v))} />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        <Line type="stepAfter" dataKey="budgetGoal" name="Approved budget" stroke={GOAL} strokeDasharray="5 4" dot={false} strokeWidth={1.5} />
        <Line type="stepAfter" dataKey="cumulativeSpend" name="Cumulative net spend" stroke={S1} dot={false} strokeWidth={2} />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function ArrivalsChart({ data }: { data: { hour: string; arrivals: number }[] }) {
  if (!data.length) return <p className="py-10 text-center text-xs text-ink-3">No verified admissions at this snapshot.</p>;
  const rows = data.map((d) => ({ ...d, label: `${shortDate(d.hour.slice(0, 10))} ${d.hour.slice(11, 13)}h` }));
  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={rows} margin={{ left: -16, right: 8, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="label" tick={{ ...AXIS, fontSize: 9 }} interval={1} axisLine={false} tickLine={false} />
        <YAxis tick={AXIS} axisLine={false} tickLine={false} />
        <Tooltip contentStyle={tipStyle} formatter={(v) => [num(Number(v)), "First arrivals (unique people)"]} cursor={{ fill: "#f1f5f9" }} />
        <Bar dataKey="arrivals" fill={S1} radius={[3, 3, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
