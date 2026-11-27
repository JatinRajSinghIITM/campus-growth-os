"""CampusFest Bengaluru growth model. Historical benchmarks come from the dataset (CampusFest 2025);
everything marked ASSUMPTION is a planning assumption, not observed data. Run: python3 strategy/model.py"""
import json, math
# --- Historical benchmarks (sourced from dataset, final snapshot 20 Apr 2025)
H = {  # registrations, verified attendees, spend INR, identified people
 "College Partnerships": dict(reg=450, att=385, spend=31000, ppl=500),
 "Student Referrals":    dict(reg=350, att=275, spend=19000, ppl=410),
 "Campus Ambassadors":   dict(reg=520, att=390, spend=42000, ppl=600),
 "Organic Search":       dict(reg=250, att=195, spend=14000, ppl=290),
 "Community Groups":     dict(reg=200, att=165, spend=16000, ppl=250),
 "Paid Social":          dict(reg=680, att=340, spend=93000, ppl=960),
 "Creator Partners":     dict(reg=350, att=175, spend=59000, ppl=490),
}
HIST_WALKINS = 125
# --- ASSUMPTIONS
ELASTICITY = 0.35        # cost per attendee rises with scale^0.35 (diminishing returns when a channel is scaled)
DILUTION_PP = 0.04       # reg->attend falls 4 pts on the NEW volume of a scaled channel (less engaged colleges)
PROGRAM_COST = {"base": {"Group-pass subsidy (₹40 x group regs)": 0, "Referral rewards (₹40 per verified referred attendee)": 0, "Show-up engine (WhatsApp/SMS/QR, ₹2 per confirmed + ₹15k tooling)": 0}}
PLANS = {
 # target attendees per channel (before show-up uplift), walk-ins, show-up recovery share of confirmed no-shows
 "base":    dict(att={"College Partnerships":900,"Student Referrals":620,"Campus Ambassadors":760,"Organic Search":300,"Community Groups":250,"Paid Social":180,"Creator Partners":90}, walkins=200, recover=0.30),
 "stretch": dict(att={"College Partnerships":1350,"Student Referrals":950,"Campus Ambassadors":1050,"Organic Search":420,"Community Groups":350,"Paid Social":260,"Creator Partners":120}, walkins=320, recover=0.40),
}
CONF_RATE = 0.90  # ASSUMPTION: confirmed / registrations (historical external 89.3%)

def plan(name):
    p = PLANS[name]; rows=[]; tot=dict(reg=0,att=0,spend=0,ppl=0,conf=0)
    for ch, att in p["att"].items():
        h = H[ch]; scale = att / h["att"]
        r_hist = h["att"]/h["reg"]
        # registrations: historical volume converts at historical rate, new volume at diluted rate
        if scale > 1:
            base_reg = h["reg"]; extra_att = att - h["att"]; extra_reg = extra_att / (r_hist - DILUTION_PP)
            reg = base_reg + extra_reg
            cpa = h["spend"]/h["att"] * scale**ELASTICITY
        else:
            reg = att / r_hist; cpa = h["spend"]/h["att"] * (0.85 if ch=="Paid Social" else 0.8)  # ASSUMPTION: retargeting-only / pay-per-attendee terms cut CPA 15-20%
        spend = att*cpa; ppl = reg / (h["reg"]/h["ppl"])
        rows.append(dict(channel=ch, scale=round(scale,2), attendees=att, registrations=round(reg), reg_to_att=round(att/reg,3), cpa=round(cpa), spend=round(spend,-2), people=round(ppl)))
        tot["reg"]+=reg; tot["att"]+=att; tot["spend"]+=spend; tot["ppl"]+=ppl
    confirmed = tot["reg"]*CONF_RATE
    no_shows = confirmed - tot["att"]
    recovered = no_shows * p["recover"]
    group_regs = [r for r in rows if r["channel"]=="College Partnerships"][0]["registrations"]
    referral_att = p["att"]["Student Referrals"]
    programs = {"group_pass_subsidy": round(40*group_regs,-2), "referral_rewards": round(40*referral_att,-2), "show_up_engine": round(2*confirmed + 15000,-2), "on_site_walk_in_activation": 20000 if name=="base" else 30000}
    media = tot["spend"]; prog = sum(programs.values()); reserve = round(0.10*(media+prog),-3)
    attendees = tot["att"] + recovered + p["walkins"]
    budget = media+prog+reserve
    return dict(plan=name, channels=rows, totals=dict(identified_people=round(tot["ppl"]), registrations=round(tot["reg"]), confirmed=round(confirmed),
        channel_attendees=round(tot["att"]), recovered_no_shows=round(recovered), walk_ins=p["walkins"], verified_attendees=round(attendees),
        reg_to_attend_blended=round((tot["att"]+recovered)/tot["reg"],3), media_spend=round(media,-3), programs=programs, reserve=reserve,
        total_budget=round(budget,-3), cost_per_attendee=round(budget/attendees), cost_per_registration=round(budget/tot["reg"])))
hist = dict(registrations=2800, attendees=2050, spend=274000, cpa=round(274000/2050), reg_to_att=round(1925/2800,3), people=3625)
out = {"historical": hist, "base": plan("base"), "stretch": plan("stretch")}
# capacity check: historical day-1 share of unique attendees = 1430/2050, peak first-arrival hour = 251 of 1430 on day 1
for k in ("base","stretch"):
    a = out[k]["totals"]["verified_attendees"]; d1 = a*1430/2050
    out[k]["capacity"] = dict(day1_unique=round(d1), day2_unique=round(a*1345/2050), peak_hour_first_arrivals=round(d1*251/1430), both_days=round(a*725/2050))
print(json.dumps(out, indent=1, ensure_ascii=False))
json.dump(out, open("strategy/model_output.json","w"), indent=1, ensure_ascii=False)
