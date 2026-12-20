"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, Check, Copy, ExternalLink, LockKeyhole } from "lucide-react";
import {
  CONNECT_KINDS,
  OWNER_ONLY_KINDS,
  readChoices,
  stepStatus,
  type ConnectionFacts,
  type OnboardingStep,
  type StepAction,
  type StepKind,
  type StepStatus,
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

/** The step a client left to sign in for, so coming back can confirm it. */
const CONNECTING = "bb-onboarding-connecting";
function leftToConnect(clientId: string): string | null {
  try {
    const [client, stepId] = (window.sessionStorage.getItem(CONNECTING) ?? "").split(":");
    return client === clientId ? stepId ?? null : null;
  } catch {
    return null;
  }
}

/**
 * The client's own form: one step fills the screen at a time. The agency's
 * preview renders this same component with its changes kept in the browser, so
 * it can never drift from what a client really gets.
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
  const finishedCount = statuses.filter((status) => status !== "todo").length;

  const [returned] = useState(() => {
    const id = preview ? null : leftToConnect(clientId);
    return steps.find((step) => step.id === id) ?? null;
  });
  const [started, setStarted] = useState(finishedCount > 0 || returned !== null);
  const [chosen, setChosen] = useState<string | null>(() =>
    returned && stepStatus(returned, facts) === "todo" ? returned.id : null);
  // A short confirmation between steps.
  const [beat, setBeat] = useState<{ text: string; next: string | null } | null>(() =>
    returned && stepStatus(returned, facts) === "done" ? { text: confirmation(returned, agencyName), next: null } : null);
  const [listing, setListing] = useState(false);
  const [back, setBack] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const chosenIndex = steps.findIndex((step) => step.id === chosen);
  const index = chosenIndex >= 0 ? chosenIndex : firstOpen;
  const step = steps[index];
  const screen = beat ? "beat" : listing ? "list" : !started ? "intro" : step ? `step-${step.id}` : "done";

  useEffect(() => {
    try {
      window.sessionStorage.removeItem(CONNECTING);
    } catch {
      // Without storage there is simply no confirmation to show.
    }
  }, []);
  useEffect(() => {
    if (!beat) return;
    const timer = setTimeout(() => {
      setChosen(beat.next);
      setBeat(null);
    }, 1000);
    return () => clearTimeout(timer);
  }, [beat]);

  // Each new screen takes the keyboard with it. On a touch screen the heading
  // gets focus instead of the answer, so the on-screen keyboard stays down.
  const stage = useRef<HTMLDivElement>(null);
  const shown = useRef(screen);
  useEffect(() => {
    if (shown.current === screen) return;
    shown.current = screen;
    const field = window.matchMedia("(pointer: fine)").matches ? stage.current?.querySelector<HTMLElement>("[data-first]") : null;
    (field ?? stage.current?.querySelector<HTMLElement>("h2"))?.focus({ preventScroll: true });
    stage.current?.scrollIntoView({ block: "start" });
  }, [screen]);

  async function run(change: () => Promise<void>, after: "confirm" | "next" | "stay") {
    if (!step) return;
    // On to the next open step, past any they chose to do later. With none
    // ahead, the first one they left behind comes back up.
    const next = steps.find((_, at) => at > index && statuses[at] === "todo")?.id ?? null;
    setBusy(true);
    setError("");
    setBack(false);
    // Held here until the confirmation ends; saving would otherwise move on.
    setChosen(step.id);
    try {
      await change();
      if (after === "confirm") setBeat({ text: confirmation(step, agencyName), next });
      else if (after === "next") setChosen(next);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That did not save. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function go(to: number) {
    setError("");
    setBack(to < index);
    setListing(false);
    setStarted(true);
    setChosen(steps[to]?.id ?? null);
  }

  return (
    <div className={styles.form} ref={stage}>
      <div className={styles.segments} role="progressbar" aria-label="Steps finished" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={finishedCount}>
        {steps.map((item, at) => (
          <span key={item.id} data-status={statuses[at]} data-here={at === index && started ? "" : undefined} />
        ))}
      </div>

      <div className={styles.screen} key={screen} data-back={back ? "" : undefined}>
        {beat ? (
          <div className={styles.beat} role="status">
            <Tick />
            <p>{beat.text}</p>
          </div>
        ) : listing ? (
          <>
            <h2 tabIndex={-1}>All steps</h2>
            <StepList steps={steps} statuses={statuses} facts={facts} onOpen={go} />
          </>
        ) : !started ? (
          <>
            <h2 tabIndex={-1}>Let&apos;s get {businessName} set up</h2>
            <p className={styles.help}>
              {steps.length === 1 ? "There's just one step." : `There are ${steps.length} steps, one at a time.`} Stop whenever you like. Your answers are saved as you go.
            </p>
            <p className={styles.hint}>
              <LockKeyhole aria-hidden="true" /> Connecting an account lets {agencyName} view and manage it for you. You never share a password.
            </p>
            <button type="button" className="crm-button-primary" data-first onClick={() => setStarted(true)}>Start</button>
          </>
        ) : step ? (
          <>
            <p className={styles.count}>Step {index + 1} of {steps.length}{step.optional ? ", optional" : ""}</p>
            <h2 id="onboarding-step-title" tabIndex={-1}>{step.title}</h2>
            {step.help ? <p className={styles.help} id="onboarding-step-help">{step.help}</p> : null}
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
              submit={(answer) => void run(() => act(step.id, "submit", { answer }), "confirm")}
              keep={() => (index < steps.length - 1 ? go(index + 1) : setChosen(null))}
              reopen={() => void run(() => act(step.id, "reopen"), "stay")}
              reload={() => void run(reload, "confirm")}
            />
            {error ? <p className={styles.error} role="alert">{error}</p> : null}
          </>
        ) : (
          <>
            <Tick />
            <h2 tabIndex={-1}>You&apos;re all set</h2>
            <p className={styles.help}>Thank you. {agencyName} has what they need and will take it from here. Open any step to check it or change an answer.</p>
            <StepList steps={steps} statuses={statuses} facts={facts} onOpen={go} />
          </>
        )}
      </div>

      {listing ? (
        <nav className={styles.formNav} aria-label="Move between steps">
          <button type="button" className="crm-button-secondary" onClick={() => { setBack(true); setListing(false); }}>
            <ArrowLeft aria-hidden="true" /> Back to the form
          </button>
        </nav>
      ) : started && step && !beat ? (
        <nav className={styles.formNav} aria-label="Move between steps">
          <button type="button" className="crm-button-secondary" disabled={index === 0 || busy} onClick={() => go(index - 1)}>
            <ArrowLeft aria-hidden="true" /> Back
          </button>
          <button type="button" className="crm-button-secondary" disabled={busy} onClick={() => { setError(""); setBack(false); setListing(true); }}>All steps</button>
          {statuses[index] === "todo" && step.optional ? (
            <button type="button" className="crm-button-secondary" disabled={busy} onClick={() => void run(() => act(step.id, "skip"), "next")}>Skip</button>
          ) : index < steps.length - 1 ? (
            <button type="button" className="crm-button-secondary" disabled={busy} onClick={() => go(index + 1)}>
              {statuses[index] === "todo" ? "Do this later" : "Next"}
            </button>
          ) : firstOpen < 0 ? (
            <button type="button" className="crm-button-secondary" onClick={() => setChosen(null)}>Finish</button>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}

function confirmation(step: OnboardingStep, agencyName: string) {
  if (CONNECT_KINDS.includes(step.kind)) return `${PROVIDER[step.kind]} is connected`;
  if (step.kind === "question") return "Got it";
  return `Sent to ${agencyName}`;
}

function Tick() {
  return (
    <svg className={styles.tick} viewBox="0 0 56 56" aria-hidden="true">
      <circle cx="28" cy="28" r="28" />
      <path d="M17 29l8 8 15-17" />
    </svg>
  );
}

function StepList({ steps, statuses, facts, onOpen }: {
  steps: OnboardingStep[];
  statuses: StepStatus[];
  facts: ConnectionFacts;
  onOpen: (index: number) => void;
}) {
  return (
    <ol className={styles.recap}>
      {steps.map((item, at) => (
        <li key={item.id}>
          <button type="button" className={`crm-ob-plain ${styles.recapStep}`} data-status={statuses[at]} onClick={() => onOpen(at)}>
            <i aria-hidden="true">{statuses[at] === "todo" || statuses[at] === "skipped" ? at + 1 : <Check />}</i>
            <span>
              {item.title}
              <small>{statuses[at] !== "todo" && item.answer ? item.answer.split("\n").join(", ") : statusNote(item, statuses[at])}</small>
            </span>
          </button>
        </li>
      ))}
    </ol>
  );

  function statusNote(step: OnboardingStep, status: StepStatus) {
    const label = facts[step.kind]?.label;
    if (status === "done") return CONNECT_KINDS.includes(step.kind) ? (label ? `Connected to ${label}` : "Connected") : "Done";
    if (status === "submitted") return "Sent";
    if (status === "skipped") return "Skipped";
    if (step.note) return "Needs another look";
    return step.optional ? "Optional" : "To do";
  }
}

function Question({ step, done, busy, submit, keep }: {
  step: OnboardingStep;
  done: boolean;
  busy: boolean;
  submit: (answer: string) => void;
  keep: () => void;
}) {
  const choices = step.choices;
  const saved = readChoices(step.answer, choices ?? []);
  const [answer, setAnswer] = useState(step.answer);
  const [picked, setPicked] = useState(saved.picked);
  const [other, setOther] = useState(saved.other);
  const [otherOpen, setOtherOpen] = useState(Boolean(saved.other));

  const value = choices
    ? [...choices.filter((choice) => picked.includes(choice)), otherOpen ? other.trim() : ""].filter(Boolean).join("\n")
    : answer.trim();
  function send(event?: FormEvent) {
    event?.preventDefault();
    if (busy || !value) return;
    if (done && value === step.answer) keep();
    else submit(value);
  }

  function pick(choice: string) {
    if (busy) return;
    if (step.multiple) {
      setPicked(picked.includes(choice) ? picked.filter((item) => item !== choice) : [...picked, choice]);
      return;
    }
    // One answer is all this needs, so a tap is the whole step.
    setPicked([choice]);
    setOtherOpen(false);
    if (done && choice === step.answer) keep();
    else submit(choice);
  }
  function toggleOther() {
    if (!step.multiple) setPicked([]);
    setOtherOpen(!otherOpen);
  }

  if (!choices)
    return (
      <form className={styles.answer} onSubmit={send}>
        <textarea
          data-first
          value={answer}
          rows={2}
          maxLength={4000}
          placeholder="Type your answer"
          aria-labelledby="onboarding-step-title"
          aria-describedby={step.help ? "onboarding-step-help" : undefined}
          onChange={(event) => setAnswer(event.target.value)}
          onKeyDown={(event) => {
            // Enter makes a new line on a phone, where there is no Shift + Enter.
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || !window.matchMedia("(pointer: fine)").matches) return;
            event.preventDefault();
            send();
          }}
        />
        <div className={styles.send}>
          <button type="submit" className="crm-button-primary" disabled={busy || !value}>{busy ? "Saving..." : "Continue"}</button>
          <small className={styles.keys}>or press Enter</small>
        </div>
        <p className={styles.hint}><LockKeyhole aria-hidden="true" /> Please don&apos;t put passwords here.</p>
      </form>
    );

  const letter = (at: number) => String.fromCharCode(65 + at);
  return (
    <form
      className={styles.answer}
      onSubmit={send}
      onKeyDown={(event) => {
        if (event.target instanceof HTMLInputElement || event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1) return;
        const at = event.key.toUpperCase().charCodeAt(0) - 65;
        if (at === choices.length) toggleOther();
        else if (choices[at]) pick(choices[at]);
        else return;
        event.preventDefault();
      }}
    >
      <p className={styles.count}>{step.multiple ? "Pick as many as you like" : "Pick one"}</p>
      <div className={styles.choices} role="group" aria-labelledby="onboarding-step-title">
        {choices.map((choice, at) => (
          <button key={choice} type="button" className={`crm-ob-plain ${styles.choice}`} aria-pressed={picked.includes(choice)}
            data-first={at === 0 ? "" : undefined} disabled={busy} onClick={() => pick(choice)}>
            <kbd aria-hidden="true">{picked.includes(choice) ? <Check /> : letter(at)}</kbd> {choice}
          </button>
        ))}
        <button type="button" className={`crm-ob-plain ${styles.choice}`} aria-pressed={otherOpen} disabled={busy} onClick={toggleOther}>
          <kbd aria-hidden="true">{otherOpen ? <Check /> : letter(choices.length)}</kbd> Something else
        </button>
      </div>
      {otherOpen ? (
        <input value={other} maxLength={500} autoFocus placeholder="Type your answer" aria-label="Something else"
          onChange={(event) => setOther(event.target.value)} />
      ) : null}
      {step.multiple || otherOpen || done ? (
        <div className={styles.send}>
          <button type="submit" className="crm-button-primary" disabled={busy || !value}>{busy ? "Saving..." : "Continue"}</button>
        </div>
      ) : null}
    </form>
  );
}

function StepBody({
  step, done, facts, clientId, agencyName, metaBusinessId, isOwner, preview, busy, submit, keep, reopen, reload,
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
  keep: () => void;
  reopen: () => void;
  reload: () => void;
}) {
  const [answer, setAnswer] = useState(step.answer);
  const fact = facts[step.kind];

  if (step.kind === "question") return <Question step={step} done={done} busy={busy} submit={submit} keep={keep} />;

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
          <a className={fact?.problem ? "crm-button-secondary" : "crm-button-primary"} data-first={fact?.problem ? undefined : ""} href={href!}
            onClick={() => {
              try {
                window.sessionStorage.setItem(CONNECTING, `${clientId}:${step.id}`);
              } catch {
                // Only the confirmation on the way back depends on this.
              }
            }}>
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
      <form className={styles.answer} onSubmit={(event) => { event.preventDefault(); submit(answer); }}>
        {metaBusinessId ? (
          <Walkthrough items={[
            <a key="open" href="https://business.facebook.com/settings/partners" target="_blank" rel="noreferrer">
              Open your Meta partner settings <ExternalLink aria-hidden="true" />
            </a>,
            <span key="add">Choose <strong>Add</strong>, then <strong>Give a partner access to your assets</strong>.</span>,
            <span key="id">Paste our Business ID: <CopyValue value={metaBusinessId} /></span>,
            <span key="pick">Pick your ad account and Facebook Page, and allow us to manage campaigns.</span>,
          ]} />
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

/** Instructions for another site, ticked off as they go. Only for their own eyes. */
function Walkthrough({ items }: { items: ReactNode[] }) {
  const [ticked, setTicked] = useState(0);
  return (
    <ol className={styles.how}>
      {items.map((item, at) => (
        <li key={at} data-state={at < ticked ? "done" : at === ticked ? "now" : undefined}>
          <button type="button" className={`crm-ob-plain ${styles.howTick}`} aria-pressed={at < ticked}
            aria-label={`Part ${at + 1} done`} onClick={() => setTicked(at < ticked ? at : at + 1)}>
            {at < ticked ? <Check aria-hidden="true" /> : at + 1}
          </button>
          <div>{item}</div>
        </li>
      ))}
    </ol>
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
