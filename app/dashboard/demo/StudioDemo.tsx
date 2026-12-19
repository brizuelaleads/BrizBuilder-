"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { brandingCssVariables, DEFAULT_BRANDING } from "../../../db/branding";
import { AdsView } from "../../crm/AdsView";
import { PaymentsMoney } from "../../crm/payments/PaymentsMoney";
import { Activity } from "../../crm/payments/Activity";
import payments from "../../crm/payments/Payments.module.css";
import { studio, studioData } from "./studio";
import s from "./demo.module.css";

const pages = ["Ads", "Leads", "Payments", "Services"] as const;

export function StudioDemo({ now }: { now: number }) {
  const [page, setPage] = useState<typeof pages[number]>("Ads");
  const [notice, setNotice] = useState(false);
  const [jump, setJump] = useState({ filter: "", id: 0 });
  const { leads, appointments, insights, square } = useMemo(() => studioData(now), [now]);
  const readOnly = () => setNotice(true);
  const generatedAt = new Date(now).toISOString();
  return (
    <div id="crm-app" data-ui="light" className={`crm-shell crm-design-system crm-shell-view-${page.toLowerCase()} ${s.shell}`}
      style={brandingCssVariables(DEFAULT_BRANDING) as CSSProperties}>
      <main className={s.content}>
        <div className={s.header}>
          <div><h1>Val’s Studio</h1><p>Read-only demo · All customers and results are fictional</p></div>
          <a href="/dashboard">Exit demo</a>
        </div>
        <nav aria-label="Demo sections" className={s.nav}>
          {pages.map(item => <button key={item} aria-pressed={page === item}
            onClick={() => { setNotice(false); setPage(item); }}>{item}</button>)}
        </nav>
        {notice && <p role="status">Account settings and external integrations are disabled in this demo.</p>}
        {page === "Ads" && <AdsView initialAttribution leads={leads} appointments={appointments}
          metaAdInsights={insights} providerConnections={[{ provider: "meta_ads", isActive: true, isLinked: true, currency: "USD" }]}
          clients={[{ monthlyAdBudgetCents: 60000 }]} selectedClientId={studio} metaAdsBackfills={[]}
          metaBookingSharing={[{ clientId: studio, enabled: true }]} generatedAt={generatedAt} range="30"
          onOpenLead={() => setPage("Leads")} onOpenConnections={readOnly} />}
        {page === "Payments" && (
          <div className={`crm-view crm-payments-view ${payments.root}`}>
            <PaymentsMoney data={square} isClient leads={leads} appointments={appointments}
              review={filter => setJump(prev => ({ filter, id: prev.id + 1 }))} />
            <Activity key={jump.id} data={square} leads={leads} appointments={appointments} client
              recurring={null} today={generatedAt.slice(0, 10)} jump={jump} actions={() => null}
              settings={readOnly} bookingSettings={() => setPage("Services")} bill={readOnly} />
          </div>
        )}
        {(page === "Leads" || page === "Services") && (
          <section className={s.list} aria-label={page}>
            {appointments.map(booking => (
              <div key={booking.id}>
                <div>
                  <strong>{page === "Leads" ? booking.contactName : booking.serviceType}</strong>
                  <p>{page === "Leads" ? booking.serviceType + " · Confirmed" :
                    (Date.parse(booking.endsAt) - Date.parse(booking.startsAt)) / 60000 + " min"}</p>
                </div>
                <strong>{((booking.valueCents ?? 0) / 100).toFixed(2)} USD</strong>
              </div>
            ))}
          </section>
        )}
      </main>
    </div>
  );
}
