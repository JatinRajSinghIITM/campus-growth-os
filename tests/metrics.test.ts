import { describe, it, expect, beforeAll } from "vitest";
import golden from "./golden.json";
import { getMetrics } from "@/lib/metrics";
import { loadSource } from "@/lib/data/load";

type G = Record<string, { identifiedPeople: number; registrations: number; confirmed: number; cancelled: number; waitlisted: number; interested: number; verifiedAttendees: number; spend: number; impressions: number; clicks: number; sessions: number; registrationStarts: number; campaigns: Record<string, { spend: number; registrations: number; confirmed: number; attendees: number; people: number }> }>;

describe("metrics engine vs independent Python reference", () => {
  beforeAll(async () => { await loadSource(); });

  for (const [asOf, g] of Object.entries(golden as G)) {
    it(`matches golden snapshot as of ${asOf}`, async () => {
      const m = await getMetrics({ asOf });
      expect(m.kpis.identifiedPeople).toBe(g.identifiedPeople);
      expect(m.kpis.registrations).toBe(g.registrations);
      expect(m.kpis.confirmed).toBe(g.confirmed);
      expect(m.kpis.cancelled).toBe(g.cancelled);
      expect(m.kpis.waitlisted).toBe(g.waitlisted);
      expect(m.kpis.interested).toBe(g.interested);
      expect(m.kpis.verifiedAttendees).toBe(g.verifiedAttendees);
      expect(m.kpis.spend).toBe(g.spend);
      const st = Object.fromEntries(m.funnel.stages.map((s) => [s.key, s.value]));
      expect(st.impressions).toBe(g.impressions);
      expect(st.clicks).toBe(g.clicks);
      expect(st.sessions).toBe(g.sessions);
      expect(st.registrationStarts).toBe(g.registrationStarts);
      for (const [cid, gc] of Object.entries(g.campaigns)) {
        const r = m.campaigns.find((c) => c.campaignId === cid)!;
        expect(r.spend, `${cid} spend`).toBe(gc.spend);
        expect(r.registrations, `${cid} regs`).toBe(gc.registrations);
        expect(r.confirmed, `${cid} confirmed`).toBe(gc.confirmed);
        expect(r.verifiedAttendees, `${cid} attendees`).toBe(gc.attendees);
        expect(r.identifiedPeople, `${cid} people`).toBe(gc.people);
      }
    });
  }

  it("removes exact import duplicates by stable id", async () => {
    const src = await loadSource();
    const a = Object.fromEntries(src.audit.map((x) => [x.table, x]));
    expect(a.src_daily_marketing.duplicates).toBe(2);
    expect(a.src_registration_history.duplicates).toBe(4);
    expect(a.src_checkins.duplicates).toBe(20);
    expect(src.checkins.length).toBe(3370);
  });

  it("excludes internal/staff/test admissions and counts distinct people", async () => {
    const m = await getMetrics({ asOf: "2025-04-20" });
    expect(m.attendance.exclusions.nonExternalVerifiedAdmissions).toBe(40);
    expect(m.attendance.verifiedAdmissionEvents).toBe(3250);
    expect(m.kpis.walkInAttendees).toBe(125);
    expect(m.kpis.registeredAttendees).toBe(1925);
    expect(m.attendance.attendedBothDays).toBe(725);
  });

  it("does not leak future outcomes into earlier snapshots", async () => {
    const m = await getMetrics({ asOf: "2025-04-11" });
    expect(m.kpis.verifiedAttendees).toBe(0);
    expect(m.kpis.costPerVerifiedAttendee).toBeNull();
    expect(m.context.activeTarget?.label).toBe("Attendee revised plan");
    const early = await getMetrics({ asOf: "2025-03-14" });
    expect(early.context.activeTarget?.label).toBe("Attendee launch plan");
    expect(early.targetPace?.registrations.goal).toBe(2800);
    expect(early.trend.daily.at(-1)?.date).toBe("2025-03-14");
  });

  it("applies campaign filters and excludes unattributed walk-ins from filtered views", async () => {
    const m = await getMetrics({ asOf: "2025-04-20", filters: { campaignId: "C02" } });
    expect(m.kpis.registrations).toBe(680);
    expect(m.kpis.verifiedAttendees).toBe(340);
    expect(m.kpis.walkInAttendees).toBe(0);
    expect(Math.round(m.kpis.costPerVerifiedAttendee!)).toBe(274);
    const owner = await getMetrics({ asOf: "2025-04-20", filters: { ownerId: "T03" } });
    expect(owner.context.campaignsInScope.sort()).toEqual(["C01", "C04"]);
  });

  it("final-state headline figures", async () => {
    const m = await getMetrics({ asOf: "2025-04-20" });
    expect(Math.round(m.kpis.costPerVerifiedAttendee!)).toBe(134);
    expect(m.kpis.remainingBudget).toBe(26000);
    expect(m.funnel.largestPersonLevelDropOff?.to).toBe("Registrations");
    expect(m.funnel.weakestPersonLevelConversion?.to).toBe("Verified attendees (registered)");
    expect(m.funnel.weakestPersonLevelConversion?.peopleLost).toBe(575);
    const sig = Object.fromEntries(m.campaigns.map((c) => [c.campaignId, c.signal]));
    expect(sig.C02).toBe("stop");
    expect(sig.C03).toBe("stop");
    expect(sig.C04).toBe("scale");
    const ref = await getMetrics({ asOf: "2025-04-13" });
    expect(ref.kpis.spend).toBe(276500); // before post-event vendor credits
  });
});
