"use client";

import { MoreHorizontal } from "lucide-react";
import type { SquareWorkspace } from "../../../db/supabase-square";
import { ActionMenu } from "./ActionMenu";
import { exactMoney, readableDate } from "./format";
import styles from "./Payments.module.css";

type Plan = SquareWorkspace["recurringPlans"][number];

export function RecurringPlans({
  plans,
  currency,
  busyId,
  onEdit,
  onChange,
}: {
  plans: Plan[];
  currency: string;
  busyId: string;
  onEdit: (plan: Plan) => void;
  onChange: (plan: Plan, change: "pause" | "resume" | "end", done: string) => void;
}) {
  return (
    <section className={styles.block} aria-labelledby="crm-payments-recurring">
      <header>
        <h2 id="crm-payments-recurring">Recurring billing</h2>
        <p>Square sends these on their billing day, around 9 am Eastern.</p>
      </header>
      <ul className={styles.plans}>
        {plans.map((plan) => (
          <li key={plan.id}>
            <div>
              <strong>{plan.recipientName}</strong>
              <small>{plan.title}, {plan.scheduleLabel.charAt(0).toLowerCase() + plan.scheduleLabel.slice(1)}</small>
              {plan.lastError ? <small data-alert="">{plan.lastError}</small> : null}
            </div>
            <div>
              <span>{plan.status === "paused" ? "Paused" : plan.nextRunOn ? `Next ${readableDate(plan.nextRunOn, true)}` : "No date set"}</span>
              <small>{plan.invoicesCreated} billed{plan.endAfterCount ? ` of ${plan.endAfterCount}` : ""}</small>
            </div>
            <strong className={styles.planAmount}>{exactMoney(plan.amountCents, currency)}</strong>
            <ActionMenu
              label={`More for ${plan.recipientName}, ${plan.title}`}
              className={`crm-plain ${styles.dots}`}
              disabled={busyId === plan.id}
              items={[
                { label: "Edit plan", onSelect: () => onEdit(plan) },
                plan.status === "active"
                  ? { label: "Pause billing", onSelect: () => onChange(plan, "pause", `Billing for ${plan.recipientName} is paused.`) }
                  : { label: "Resume billing", onSelect: () => onChange(plan, "resume", `Billing for ${plan.recipientName} is back on.`) },
                { kind: "divider" },
                {
                  label: "Stop billing",
                  danger: true,
                  onSelect: () =>
                    window.confirm(`Stop billing ${plan.recipientName}? Invoices already sent are not affected.`) &&
                    onChange(plan, "end", `Recurring billing for ${plan.recipientName} stopped.`),
                },
              ]}
            >
              <MoreHorizontal aria-hidden="true" />
            </ActionMenu>
          </li>
        ))}
      </ul>
    </section>
  );
}
