"use client";

import { useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Check, Copy, ExternalLink, LockKeyhole } from "lucide-react";
import {
  CONNECT_KINDS,
  OWNER_ONLY_KINDS,
  stepStatus,
  type ConnectionFacts,
  type OnboardingStep,
  type StepAction,
  type StepKind,
} from "../../../lib/onboarding-core";
import { chooseGoogleLocation, connectHref, listGoogleLocations, type GoogleLocation } from "./api";
import styles from "./Onboarding.module.css";

export const PROVIDER: Partial<Record<StepKind, string>> = {
  square: "Square",
  google_profile: "Google",
  google_calendar: "Google Calendar",
  meta_access: "Meta",
};

type Act = (stepId: string, change: StepAction, extra?: { answer?: string }) => Promise<void>;

/**
 * The client's own step-by-step form. The agency's preview renders this same
 * component with its changes kept in the browser, so it can never drift from
 * what a client really gets.
 */
export function ClientSteps({
  steps,
  facts,
  clientId,
  businessName,
  agencyName,
  metaBusinessId,
  isOwner,
  preview = false,
  act,
  reload,
}: {
  steps: OnboardingStep[];
  facts: ConnectionFacts;
  clientId: string;
  businessName: string;
  agencyName: string;
  metaBusinessId: string;
  isOwner: boolean;
  preview?: boolean;
  act: Act;
  reload: () => Promise<void>;
}) {
  const statuses = steps.map((step) => stepStatus(step, facts));
  const firstOpen = statuses.indexOf("todo");
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const chosenIndex = steps.findIndex((step) => step.id === chosen);
  const index = chosenIndex >= 0 ? chosenIndex : firstOpen;
  const finishedCount = statuses.filter((status) => status !== "todo").length;

  async function run(change: () => Promise<void>, stay = false) {
    setBusy(true);
    setError("");
    try {
      await change();
      // On to the next open step, past any they chose to do later. With none
      // ahead, the first one they left behind comes back up.
      if (!stay) setChosen(steps.find((_, at) => at > index && statuses[at] === "todo")?.id ?? null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That did not save. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function go(to: number) {
    setError("");
    setChosen(steps[to]?.id ?? null);
  }

  const step = steps[index];
  return (
    <div className={styles.form}>
      <header className={styles.welcome}>
        <h2>{step ? `Let's get ${businessName} set up` : "You're all set"}</h2>
        <p>
          {step
            ? `Connecting an account lets ${agencyName} view and manage it for you. You never share a password.`
            : `Thank you. ${agencyName} has what they need and will take it from here.`}
        </p>
        <div className={styles.bar} role="progressbar" aria-label="Steps finished" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={finishedCount}>
          <span style={{ width: `${steps.length ? (finishedCount / steps.length) * 100 : 0}%` }} />
        </div>
        <small>{finishedCount} of {steps.length} done</small>
      </header>

      <div className={styles.walk}>
        <ol className={styles.rail} aria-label="All steps">
          {steps.map((item, at) => (
            <li key={item.id}>
              <button
                type="button"
                className={`crm-ob-plain ${styles.railStep}`}
                aria-current={at === index ? "step" : undefined}
                data-status={statuses[at]}
                onClick={() => go(at)}
              >
                <i aria-hidden="true">{statuses[at] === "todo" || statuses[at] === "skipped" ? at + 1 : <Check />}</i>
                <span>
                  {item.title}
                  <small>{railNote(item, statuses[at])}</small>
                </span>
              </button>
            </li>
          ))}
        </ol>

        {step ? (
          <section className={`crm-panel ${styles.card}`} aria-labelledby="onboarding-step-title">
            <p className={styles.count}>Step {index + 1} of {steps.length}{step.optional ? " · Optional" : ""}</p>
            <h3 id="onboarding-step-title">{step.title}</h3>
            {step.help ? <p className={styles.help}>{step.help}</p> : null}
            {step.note && statuses[index] === "todo" ? (
              <p className={styles.note}><strong>{agencyName} says:</strong> {step.note}</p>
            ) : null}
            <StepBody
              // A new step or a fresh answer starts with its own saved value.
              key={`${step.id}-${step.updatedAt}`}
              step={step}
              done={statuses[index] !== "todo"}
              facts={facts}
              clientId={clientId}
              agencyName={agencyName}
              metaBusinessId={metaBusinessId}
              isOwner={isOwner}
              preview={preview}
              busy={busy}
              submit={(answer) => run(() => act(step.id, "submit", { answer }))}
              reopen={() => run(() => act(step.id, "reopen"), true)}
              reload={() => run(reload)}
            />
            {error ? <p className={styles.error} role="alert">{error}</p> : null}
            <div className={styles.walkNav}>
              <button type="button" className="crm-button-secondary" disabled={index === 0} onClick={() => go(index - 1)}>
                <ArrowLeft aria-hidden="true" /> Back
              </button>
              {statuses[index] === "todo" && step.optional ? (
                <button type="button" className="crm-button-secondary" disabled={busy} onClick={() => run(() => act(step.id, "skip"))}>
                  Skip this one
                </button>
              ) : index < steps.length - 1 ? (
                <button type="button" className="crm-button-secondary" onClick={() => go(index + 1)}>
                  {statuses[index] === "todo" ? "Do this later" : "Next"} <ArrowRight aria-hidden="true" />
                </button>
              ) : firstOpen < 0 ? (
                <button type="button" className="crm-button-primary" onClick={() => setChosen(null)}>Finish</button>
              ) : null}
            </div>
          </section>
        ) : (
          <section className={`crm-panel ${styles.card} ${styles.allDone}`}>
            <i aria-hidden="true"><Check /></i>
            <h3>Nothing left to do</h3>
            <p className={styles.help}>You can open any step to check it or change an answer.</p>
          </section>
        )}
      </div>
    </div>
  );
}

function railNote(step: OnboardingStep, status: string) {
  if (status === "done") return CONNECT_KINDS.includes(step.kind) ? "Connected" : "Done";
  if (status === "submitted") return "Sent";
  if (status === "skipped") return "Skipped";
  if (step.note) return "Needs another look";
  return step.optional ? "Optional" : "To do";
}

function StepBody({
  step, done, facts, clientId, agencyName, metaBusinessId, isOwner, preview, busy, submit, reopen, reload,
}: {
  step: OnboardingStep;
  done: boolean;
  facts: ConnectionFacts;
  clientId: string;
  agencyName: string;
  metaBusinessId: string;
  isOwner: boolean;
  preview: boolean;
  busy: boolean;
  submit: (answer: string) => void;
  reopen: () => void;
  reload: () => void;
}) {
  const [answer, setAnswer] = useState(step.answer);
  const fact = facts[step.kind];
  function send(event: FormEvent) {
    event.preventDefault();
    submit(answer);
  }

  if (step.kind === "question") {
    return (
      <form className={styles.answer} onSubmit={send}>
        <label>
          <span>Your answer</span>
          <textarea value={answer} onChange={(event) => setAnswer(event.target.value)} rows={5} maxLength={4000} required />
        </label>
        <p className={styles.hint}><LockKeyhole aria-hidden="true" /> Please don&apos;t put passwords here.</p>
        <button type="submit" className="crm-button-primary" disabled={busy || !answer.trim() || (done && answer.trim() === step.answer)}>
          {step.status === "done" ? "Save changes" : "Save and continue"}
        </button>
      </form>
    );
  }

  if (done) {
    const connected = CONNECT_KINDS.includes(step.kind) || fact?.connected;
    return (
      <div className={styles.state}>
        <p>
          <Check aria-hidden="true" />
          <span>
            {step.status === "skipped" && !fact?.connected
              ? "You skipped this one."
              : connected
                ? fact?.label ? `Connected to ${fact.label}.` : "Connected."
                : `Sent. ${agencyName} will check it.`}
          </span>
        </p>
        {fact?.connected ? null : (
          <button type="button" className="crm-button-secondary" disabled={busy} onClick={reopen}>
            {step.status === "skipped" ? "Do it now" : "Change this"}
          </button>
        )}
      </div>
    );
  }

  if (CONNECT_KINDS.includes(step.kind)) {
    const href = connectHref(step.kind, clientId);
    if (OWNER_ONLY_KINDS.includes(step.kind) && !isOwner)
      return <p className={styles.note}>Only the business owner can connect this. Ask them to sign in and open Onboarding.</p>;
    return (
      <div className={styles.connect}>
        {fact?.problem ? <p className={styles.note}>{fact.problem}</p> : null}
        {step.kind === "google_profile" && fact?.problem ? (
          <GoogleLocations clientId={clientId} disabled={busy} onChosen={reload} />
        ) : null}
        {preview ? (
          <button type="button" className="crm-button-primary" disabled>Connect {PROVIDER[step.kind]}</button>
        ) : (
          <a className={fact?.problem ? "crm-button-secondary" : "crm-button-primary"} href={href!}>
            {fact?.problem ? `Connect ${PROVIDER[step.kind]} again` : `Connect ${PROVIDER[step.kind]}`}
          </a>
        )}
        <p className={styles.hint}>
          <LockKeyhole aria-hidden="true" /> You&apos;ll sign in on {step.kind === "square" ? "Square" : "Google"}&apos;s own page, then come back here.
        </p>
      </div>
    );
  }

  if (step.kind === "meta_access") {
    return (
      <form className={styles.answer} onSubmit={send}>
        {metaBusinessId ? (
          <ol className={styles.how}>
            <li>
              <a href="https://business.facebook.com/settings/partners" target="_blank" rel="noreferrer">
                Open Partners in Meta Business settings <ExternalLink aria-hidden="true" />
              </a>
            </li>
            <li>Choose <strong>Add</strong>, then <strong>Give a partner access to your assets</strong>.</li>
            <li>Paste our Business ID: <CopyValue value={metaBusinessId} /></li>
            <li>Pick your ad account and Facebook Page, and allow us to manage campaigns.</li>
          </ol>
        ) : (
          <p className={styles.help}>
            Enter your ad account ID and {agencyName} will send you a request in Meta to approve. You&apos;ll find the ID in Ads Manager, in the account menu at the top.
          </p>
        )}
        <label>
          <span>{metaBusinessId ? "Your ad account name or ID (if you know it)" : "Your ad account ID"}</span>
          <input value={answer} onChange={(event) => setAnswer(event.target.value)} maxLength={120} required={!metaBusinessId} />
        </label>
        <button type="submit" className="crm-button-primary" disabled={busy}>
          {metaBusinessId ? "I've given access" : "Send"}
        </button>
      </form>
    );
  }

  return (
    <div className={styles.connect}>
      <button type="button" className="crm-button-primary" disabled={busy} onClick={() => submit("")}>I&apos;ve done this</button>
    </div>
  );
}

function CopyValue({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={`crm-ob-plain ${styles.copy}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
        } catch {
          // The number is on the button, so it can still be typed.
        }
      }}
    >
      {value} {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      <span>{copied ? "Copied" : "Copy"}</span>
    </button>
  );
}

function GoogleLocations({ clientId, disabled, onChosen }: { clientId: string; disabled: boolean; onChosen: () => void }) {
  const [locations, setLocations] = useState<GoogleLocation[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function attempt(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Google did not answer. Try again.");
    } finally {
      setBusy(false);
    }
  }
  if (!locations)
    return (
      <>
        <button type="button" className="crm-button-primary" disabled={busy || disabled}
          onClick={() => attempt(async () => setLocations(await listGoogleLocations(clientId)))}>
          {busy ? "Asking Google..." : "Choose your business"}
        </button>
        {error ? <p className={styles.error} role="alert">{error}</p> : null}
      </>
    );
  return (
    <div className={styles.locations}>
      {locations.length ? null : <p className={styles.note}>Google didn&apos;t find a business on that account. Connect again with the account that manages it.</p>}
      {locations.map((location) => (
        <button key={location.locationResourceName} type="button" className="crm-button-secondary" disabled={busy || disabled}
          onClick={() => attempt(async () => { await chooseGoogleLocation(clientId, location); onChosen(); })}>
          {location.businessName}{location.address ? ` · ${location.address}` : ""}
        </button>
      ))}
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
    </div>
  );
}
