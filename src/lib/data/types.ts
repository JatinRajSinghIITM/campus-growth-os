export type Origin = "historical" | "simulated" | "user";

export interface SrcPerson { id: string; type: string; ts: number; touch: string; campaignId: string | null }
export interface SrcInteraction { personId: string; campaignId: string | null; ts: number; type: string }
export interface SrcRegistration { id: string; personId: string; campaignId: string | null; ts: number }
export interface SrcHistory { id: string; regId: string; personId: string; campaignId: string | null; ts: number; status: string }
export interface SrcCheckin { id: string; personId: string; regId: string | null; campaignId: string | null; ts: number; result: string; verification: string; source: string }
export interface SrcDaily { id: string; campaignId: string; date: string; impressions: number; clicks: number; reach: number; sessions: number; starts: number; spend: number; platform: string }
export interface SrcEvent { name: string; historyStart: string; historyEnd: string; startsAt: number; endsAt: number; timezone: string; currency: string }
export interface ImportAudit { table: string; raw: number; unique: number; duplicates: number; duplicateIds: string }

export interface SourceData {
  event: SrcEvent;
  people: SrcPerson[];
  interactions: SrcInteraction[];
  registrations: SrcRegistration[];
  history: SrcHistory[]; // sorted by ts, then id
  checkins: SrcCheckin[];
  daily: SrcDaily[];
  audit: ImportAudit[];
}

export interface OpsCampaign {
  id: string; name: string; channel: string; targetAudience: string | null; objective: string | null;
  ownerId: string | null; ownerName: string | null; status: string; budgetInr: number | null; budgetOrigin: string | null;
  startDate: string | null; endDate: string | null; targetCpaInr: number | null; minShowRate: number | null; origin: Origin;
}
export interface OpsTarget { id: number; label: string; effectiveAt: number; effectiveAtIso: string; peopleGoal: number; registrationGoal: number; visitorsGoal: number; budgetInr: number; origin: Origin }
export interface OpsEntry {
  id: number; campaignId: string; date: string; spend: number; impressions: number; clicks: number; sessions: number;
  starts: number; people: number; registrations: number; confirmed: number; attendees: number; note: string | null; origin: Origin;
}
export interface OpsMember { id: string; name: string; role: string | null }
export interface OpsData { campaigns: OpsCampaign[]; targets: OpsTarget[]; entries: OpsEntry[]; team: OpsMember[] }

export interface Filters {
  campaignId?: string | null;
  channel?: string | null;
  ownerId?: string | null;
  audience?: string | null;
}
export interface MetricsParams {
  asOf: string; // YYYY-MM-DD, end of day Asia/Kolkata
  from?: string | null; // YYYY-MM-DD, start of day Asia/Kolkata (defaults to history start)
  filters?: Filters;
  includeNonHistorical?: boolean; // include user/simulated performance entries (default true)
  showRateAssumption?: number; // used only for pre-event projections
}
