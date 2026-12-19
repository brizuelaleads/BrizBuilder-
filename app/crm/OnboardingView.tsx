"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Check, ChevronRight, Copy, ListPlus, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import type { CrmClient, CrmTeamMember } from "../../db/crm";
import {
  CONNECT_KINDS,
  progress,
  stepStatus,
  type AgencyOnboardingData,
  type ClientOnboarding,
  type OnboardingData,
  type OnboardingStep,
  type Phase,
  type StackStep,
  type StepAction,
} from "../../lib/onboarding-core";
import { changeOnboarding, connectHref, loadOnboarding } from "./onboarding/api";
import { PROVIDER, ClientSteps } from "./onboarding/Steps";
import { StackEditor, StackPreview, StepFields, StepPicker, type StackDraft } from "./onboarding/StackEditor";
import { Badge, BusinessMark, EmptyState, Field, Modal, shortDate } from "./ui";
import styles from "./onboarding/Onboarding.module.css";

type Change = (input: Record<string, unknown>) => Promise<void>;

const PHASE: Record<Phase, { label: string; tone: "orange" | "blue" | "purple" | "green" }> = {
  client: { label: "Waiting on client", tone: "orange" },
  review: { label: "Ready for you to check", tone: "blue" },
  agency: { label: "Your turn", tone: "purple" },
  ready: { label: "Ready to finish", tone: "green" },
};

function message(caught: unknown, fallback: string) {
  return caught instanceof Error ? caught.message : fallback;
}

export function OnboardingView({
  clients, team, selectedClientId, businessName, organizationName, canInvite, onInvite, logoFor,
}: {
  clients: CrmClient[];
  team: CrmTeamMember[];
  selectedClientId: string;
  businessName: string;
  organizationName: string;
  canInvite: boolean;
  onInvite: () => void;
  logoFor: (clientId: string) => string | null;
}) {
  const [data, setData] = useState<OnboardingData | null>(null);
  const [error, setError] = useState("");

  const reload = useCallback(async () => setData(await loadOnboarding()), []);
  useEffect(() => {
    const controller = new AbortController();
    loadOnboarding(controller.signal).then(setData, (caught) => {
      if (!controller.signal.aborted) setError(message(caught, "Onboarding could not be loaded."));
    });
    return () => controller.abort();
  }, []);

  const change: Change = async (input) => setData(await changeOnboarding(input));

  if (!data)
    return (
      <div className={`crm-view ${styles.root}`}>
        {error ? (
          <EmptyState title="Onboarding didn't load" description={error} action={
            <button type="button" className="crm-button-primary" onClick={() => {
              setError("");
              reload().catch((caught) => setError(message(caught, "Onboarding could not be loaded.")));
            }}>Try again</button>
          } />
        ) : <p role="status">Loading...</p>}
      </div>
    );

  if (data.mode === "client") {
    const run = data.onboarding;
    return (
      <div className={`crm-view ${styles.root}`}>
        {run ? (
          <ClientSteps
            steps={run.steps} facts={run.facts} clientId={run.clientId} businessName={businessName}
            agencyName={data.agencyName} metaBusinessId={data.metaBusinessId} isOwner={data.isOwner}
            act={(stepId, action, extra) => change({ action: "step", onboardingId: run.id, stepId, change: action, ...extra })}
            reload={reload}
          />
        ) : <EmptyState title="You're all set" description="There is nothing left to set up." />}
      </div>
    );
  }

  return (
    <AgencyOnboarding
      // Switching sub-accounts starts from that account's own page.
      key={selectedClientId}
      data={data} change={change} clients={clients} team={team} selectedClientId={selectedClientId}
      organizationName={organizationName} canInvite={canInvite} onInvite={onInvite} logoFor={logoFor}
    />
  );
}

function AgencyOnboarding({
  data, change, clients, team, selectedClientId, organizationName, canInvite, onInvite, logoFor,
}: {
  data: AgencyOnboardingData;
  change: Change;
  clients: CrmClient[];
  team: CrmTeamMember[];
  selectedClientId: string;
  organizationName: string;
  canInvite: boolean;
  onInvite: () => void;
  logoFor: (clientId: string) => string | null;
}) {
  const single = selectedClientId !== "all" ? selectedClientId : null;
  const [tab, setTab] = useState<"clients" | "stacks">("clients");
  const [openId, setOpenId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [editing, setEditing] = useState<StackDraft | null>(null);

  const nameOf = (clientId: string) => clients.find((client) => client.id === clientId)?.businessName ?? "Client";
  const visible = data.onboardings.filter((run) =>
    clients.some((client) => client.id === run.clientId) && (!single || run.clientId === single));
  const active = visible.filter((run) => !run.finishedAt);
  const finished = visible.filter((run) => run.finishedAt);
  const open = visible.find((run) => run.id === openId) ?? (single ? active[0] : undefined);

  if (editing)
    return (
      <div className={`crm-view ${styles.root}`}>
        <StackEditor
          initial={editing} agencyName={organizationName} metaBusinessId={data.metaBusinessId}
          save={async (draft) => { await change({ action: "save_stack", ...draft }); setEditing(null); }}
          onClose={() => setEditing(null)}
        />
      </div>
    );

  return (
    <div className={`crm-view ${styles.root}`}>
      <div className={styles.top}>
        <div className="crm-tabs" role="tablist" aria-label="Onboarding">
          <button type="button" role="tab" aria-selected={tab === "clients"} onClick={() => { setTab("clients"); setOpenId(null); }}>Clients</button>
          <button type="button" role="tab" aria-selected={tab === "stacks"} onClick={() => setTab("stacks")}>Stacks</button>
        </div>
        {tab === "clients" ? (
          <button type="button" className="crm-button-primary" onClick={() => setStarting(true)}><Plus aria-hidden="true" /> Start onboarding</button>
        ) : (
          <button type="button" className="crm-button-primary" onClick={() => setEditing({ id: null, revision: 0, name: "", description: "", steps: [] })}><Plus aria-hidden="true" /> New stack</button>
        )}
      </div>

      {tab === "stacks" ? (
        <Stacks data={data} change={change} organizationName={organizationName} onEdit={setEditing} />
      ) : open ? (
        <ClientRun
          key={open.id} run={open} name={nameOf(open.clientId)} logoUrl={logoFor(open.clientId)} change={change}
          hasMetaId={Boolean(data.metaBusinessId)}
          hasLogin={team.some((member) => member.clientId === open.clientId && member.role.startsWith("CLIENT_") && member.status.toLowerCase() === "active")}
          canInvite={canInvite} onInvite={onInvite} onStacks={() => setTab("stacks")}
          onBack={single && open === active[0] ? undefined : () => setOpenId(null)}
        />
      ) : (
        <>
          {active.length ? (
            <ul className={`crm-panel ${styles.list}`}>
              {active.map((run) => {
                const at = progress(run.steps, run.facts);
                return (
                  <li key={run.id}>
                    <button type="button" className={`crm-ob-plain ${styles.row}`} onClick={() => setOpenId(run.id)}>
                      <BusinessMark name={nameOf(run.clientId)} logoUrl={logoFor(run.clientId)} className={styles.mark} />
                      <span className={styles.who}><strong>{nameOf(run.clientId)}</strong><small>{run.stackName}</small></span>
                      <span className={styles.meter}>
                        <span className={styles.bar}><span style={{ width: `${(at.done / at.total) * 100}%` }} /></span>
                        <small>{at.done} of {at.total} done{at.toCheck ? ` · ${at.toCheck} to check` : ""}</small>
                      </span>
                      <span className={styles.phase}>
                        <Badge tone={PHASE[at.phase].tone}>{PHASE[at.phase].label}</Badge>
                        <small>Updated {shortDate(run.updatedAt)}</small>
                      </span>
                      <ChevronRight aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState
              title={single ? `${nameOf(single)} isn't being onboarded` : "No one is being onboarded"}
              description="Start an onboarding to give a client their step-by-step setup."
            />
          )}
          {finished.length ? (
            <details className={styles.finished}>
              <summary>Finished ({finished.length})</summary>
              <ul className={`crm-panel ${styles.list}`}>
                {finished.map((run) => (
                  <li key={run.id}>
                    <button type="button" className={`crm-ob-plain ${styles.row}`} onClick={() => setOpenId(run.id)}>
                      <BusinessMark name={nameOf(run.clientId)} logoUrl={logoFor(run.clientId)} className={styles.mark} />
                      <span className={styles.who}><strong>{nameOf(run.clientId)}</strong><small>{run.stackName}</small></span>
                      <span className={styles.phase}><small>Finished {shortDate(run.finishedAt)}</small></span>
                      <ChevronRight aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      )}

      {starting ? (
        <StartModal
          data={data} clients={clients.filter((client) => !data.onboardings.some((run) => run.clientId === client.id && !run.finishedAt))}
          preselected={single} change={change} onClose={() => setStarting(false)}
        />
      ) : null}
    </div>
  );
}

function useSave(change: Change) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(input: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      await change(input);
      return true;
    } catch (caught) {
      setError(message(caught, "That did not save. Try again."));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, save };
}

function StartModal({ data, clients, preselected, change, onClose }: {
  data: AgencyOnboardingData;
  clients: CrmClient[];
  preselected: string | null;
  change: Change;
  onClose: () => void;
}) {
  const [clientId, setClientId] = useState(clients.some((client) => client.id === preselected) ? preselected! : "");
  const [stackId, setStackId] = useState(data.stacks[0]?.id ?? "");
  const { busy, error, save } = useSave(change);
  const stack = data.stacks.find((item) => item.id === stackId);
  return (
    <Modal title="Start onboarding" eyebrow="ONBOARDING" onClose={onClose}>
      <form className="crm-form" onSubmit={async (event) => {
        event.preventDefault();
        if (await save({ action: "start", clientId, stackId })) onClose();
      }}>
        <Field label="Client" span>
          <select value={clientId} required onChange={(event) => setClientId(event.target.value)}>
            <option value="" disabled>{clients.length ? "Choose a client" : "Every client already has one"}</option>
            {clients.map((client) => <option key={client.id} value={client.id}>{client.businessName}</option>)}
          </select>
        </Field>
        <Field label="Stack" span>
          <select value={stackId} required onChange={(event) => setStackId(event.target.value)}>
            {data.stacks.length ? null : <option value="">Make a stack first</option>}
            {data.stacks.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </Field>
        {stack ? (
          <div className="crm-form-note crm-field-span">
            <strong>They&apos;ll be asked for:</strong>
            <ul className={styles.summary}>
              {stack.steps.filter((step) => step.owner === "client").map((step) => (
                <li key={step.id}>{step.title}{step.optional ? " (optional)" : ""}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {error ? <p className={`${styles.error} crm-field-span`} role="alert">{error}</p> : null}
        <footer>
          <button type="button" className="crm-button-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="crm-button-primary" disabled={busy || !clientId || !stackId}>{busy ? "Starting..." : "Start"}</button>
        </footer>
      </form>
    </Modal>
  );
}

function ClientRun({ run, name, logoUrl, change, hasMetaId, hasLogin, canInvite, onInvite, onStacks, onBack }: {
  run: ClientOnboarding;
  name: string;
  logoUrl: string | null;
  change: Change;
  hasMetaId: boolean;
  hasLogin: boolean;
  canInvite: boolean;
  onInvite: () => void;
  onStacks: () => void;
  onBack?: () => void;
}) {
  const { busy, error, save } = useSave(change);
  const [adding, setAdding] = useState<StackStep | "pick" | null>(null);
  const at = progress(run.steps, run.facts);
  const locked = Boolean(run.finishedAt);
  const act = (stepId: string, action: StepAction, extra?: { note?: string }) =>
    save({ action: "step", onboardingId: run.id, stepId, change: action, ...extra });

  const groups = [
    { title: "From the client", steps: run.steps.filter((item) => item.owner === "client") },
    { title: "Your to-dos", steps: run.steps.filter((item) => item.owner === "agency") },
  ].filter((group) => group.steps.length);

  return (
    <div className={styles.run}>
      {onBack ? <button type="button" className={`crm-button-secondary ${styles.back}`} onClick={onBack}><ArrowLeft aria-hidden="true" /> All clients</button> : null}
      <header className={`crm-panel ${styles.runHead}`}>
        <BusinessMark name={name} logoUrl={logoUrl} className={styles.mark} />
        <div className={styles.who}><h2>{name}</h2><small>{run.stackName} · Started {shortDate(run.startedAt)}</small></div>
        <div className={styles.meter}>
          <span className={styles.bar}><span style={{ width: `${(at.done / at.total) * 100}%` }} /></span>
          <small>{at.done} of {at.total} done</small>
        </div>
        {locked ? <Badge tone="green">Finished {shortDate(run.finishedAt)}</Badge> : <Badge tone={PHASE[at.phase].tone}>{PHASE[at.phase].label}</Badge>}
      </header>

      {!locked && !hasLogin ? (
        <div className={styles.callout}>
          <p><strong>{name} doesn&apos;t have a login yet.</strong> They need one to see these steps. Invite them as a Client owner.</p>
          {canInvite ? <button type="button" className="crm-button-primary" onClick={onInvite}>Invite them</button> : null}
        </div>
      ) : null}
      {!locked && !hasMetaId && run.steps.some((item) => item.kind === "meta_access" && stepStatus(item, run.facts) === "todo") ? (
        <div className={styles.callout}>
          <p><strong>Add your Meta Business ID</strong> so clients can give you Facebook Ads access themselves. Without it, they can only send you their ad account ID.</p>
          <button type="button" className="crm-button-secondary" onClick={onStacks}>Add it</button>
        </div>
      ) : null}
      {error && !adding ? <p className={styles.error} role="alert">{error}</p> : null}

      {groups.map((group) => (
        <section key={group.title} className={`crm-panel ${styles.group}`}>
          <h3>{group.title}</h3>
          <ul>
            {group.steps.map((item) => (
              <RunStep key={item.id} step={item} run={run} busy={busy} locked={locked} act={act}
                remove={() => {
                  if (window.confirm(`Remove "${item.title}" for ${name}?`))
                    void save({ action: "remove_step", onboardingId: run.id, stepId: item.id });
                }} />
            ))}
          </ul>
        </section>
      ))}

      <div className={styles.actions}>
        {locked ? null : (
          <>
            <button type="button" className="crm-button-primary" disabled={busy || at.phase !== "ready"} onClick={() => void save({ action: "finish", onboardingId: run.id })}>
              <Check aria-hidden="true" /> Finish onboarding
            </button>
            <button type="button" className="crm-button-secondary" disabled={busy} onClick={() => setAdding("pick")}><ListPlus aria-hidden="true" /> Add a step</button>
          </>
        )}
        <button type="button" className="crm-button-secondary" disabled={busy} onClick={() => {
          if (window.confirm(`Remove this onboarding for ${name}? Their answers here will be deleted. Connected accounts stay connected.`))
            void save({ action: "remove", onboardingId: run.id });
        }}><Trash2 aria-hidden="true" /> Remove onboarding</button>
      </div>
      {!locked && at.phase !== "ready" ? <p className={styles.hint}>You can finish once every step is done or skipped.</p> : null}

      {adding ? (
        <Modal title="Add a step" eyebrow={name} onClose={() => setAdding(null)}>
          {adding === "pick" ? <div className={styles.preview}><StepPicker onPick={setAdding} /></div> : (
            <form className={styles.preview} onSubmit={async (event) => {
              event.preventDefault();
              if (await save({ action: "add_step", onboardingId: run.id, step: adding })) setAdding(null);
            }}>
              <StepFields step={adding} onChange={setAdding} />
              {error ? <p className={styles.error} role="alert">{error}</p> : null}
              <div className={styles.actions}>
                <button type="button" className="crm-button-secondary" onClick={() => setAdding("pick")}>Back</button>
                <button type="submit" className="crm-button-primary" disabled={busy}>Add step</button>
              </div>
            </form>
          )}
        </Modal>
      ) : null}
    </div>
  );
}

function RunStep({ step, run, busy, locked, act, remove }: {
  step: OnboardingStep;
  run: ClientOnboarding;
  busy: boolean;
  locked: boolean;
  act: (stepId: string, action: StepAction, extra?: { note?: string }) => Promise<boolean>;
  remove: () => void;
}) {
  const [returning, setReturning] = useState(false);
  const [note, setNote] = useState("");
  const fact = run.facts[step.kind];
  const status = stepStatus(step, run.facts);
  const href = connectHref(step.kind, run.clientId);
  const badge = status === "done"
    ? { tone: "green" as const, label: CONNECT_KINDS.includes(step.kind) && fact?.connected ? "Connected" : "Done" }
    : status === "submitted" ? { tone: "blue" as const, label: "Check this" }
      : status === "skipped" ? { tone: "neutral" as const, label: "Skipped" }
        : { tone: "orange" as const, label: step.owner === "client" ? "Waiting" : "To do" };

  return (
    <li className={styles.runStep}>
      <div className={styles.runStepText}>
        <strong>{step.title}{step.optional ? <small> Optional</small> : null}</strong>
        {step.owner === "agency" && step.help ? <p>{step.help}</p> : null}
        {step.answer ? <blockquote>{step.answer}</blockquote> : null}
        {fact?.connected && fact.label ? <p>{fact.label}</p> : null}
        {fact?.problem ? <p className={styles.problem}>{fact.problem}</p> : null}
        {step.note ? <p>You asked: {step.note}</p> : null}
      </div>
      <Badge tone={badge.tone}>{badge.label}</Badge>
      {locked || fact?.connected ? null : (
        <div className={styles.rowActions}>
          {status === "todo" || status === "submitted" ? (
            <button type="button" className="crm-button-secondary" disabled={busy} onClick={() => void act(step.id, "done")}>
              <Check aria-hidden="true" /> {status === "submitted" ? "Looks good" : "Mark done"}
            </button>
          ) : null}
          {status === "todo" && href ? <a className="crm-button-secondary" href={href}>Connect {PROVIDER[step.kind]}</a> : null}
          {status === "todo" ? <button type="button" className="crm-button-secondary" disabled={busy} onClick={() => void act(step.id, "skip")}>Skip</button> : null}
          {status === "todo" ? <button type="button" className={`crm-ob-plain ${styles.icon}`} disabled={busy} onClick={remove} aria-label={`Remove ${step.title}`}><Trash2 aria-hidden="true" /></button> : null}
          {status !== "todo" ? (
            <button type="button" className="crm-button-secondary" disabled={busy}
              onClick={() => (step.owner === "client" ? setReturning(true) : void act(step.id, "reopen"))}>
              <RotateCcw aria-hidden="true" /> {step.owner === "client" ? "Send back" : "Reopen"}
            </button>
          ) : null}
        </div>
      )}
      {returning ? (
        <form className={styles.sendBack} onSubmit={async (event) => {
          event.preventDefault();
          if (await act(step.id, "reopen", { note })) { setReturning(false); setNote(""); }
        }}>
          <label><span>What do you need from them?</span>
            <input value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} autoFocus /></label>
          <button type="submit" className="crm-button-primary" disabled={busy}>Send back</button>
          <button type="button" className="crm-button-secondary" onClick={() => setReturning(false)}>Cancel</button>
        </form>
      ) : null}
    </li>
  );
}

function Stacks({ data, change, organizationName, onEdit }: {
  data: AgencyOnboardingData;
  change: Change;
  organizationName: string;
  onEdit: (draft: StackDraft) => void;
}) {
  const { busy, error, save } = useSave(change);
  const [metaId, setMetaId] = useState(data.metaBusinessId);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const preview = data.stacks.find((stack) => stack.id === previewId);
  return (
    <>
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      <ul className={styles.stacks}>
        {data.stacks.map((stack) => {
          const theirs = stack.steps.filter((step) => step.owner === "client").length;
          return (
            <li key={stack.id} className={`crm-panel ${styles.stack}`}>
              <h3>{stack.name}</h3>
              {stack.description ? <p>{stack.description}</p> : null}
              <small>{theirs} for the client · {stack.steps.length - theirs} for you</small>
              <ol>
                {stack.steps.slice(0, 5).map((step) => <li key={step.id}>{step.title}</li>)}
                {stack.steps.length > 5 ? <li className={styles.more}>and {stack.steps.length - 5} more</li> : null}
              </ol>
              <div className={styles.rowActions}>
                <button type="button" className="crm-button-secondary" onClick={() => onEdit({ ...stack })}><Pencil aria-hidden="true" /> Edit</button>
                <button type="button" className="crm-button-secondary" onClick={() => setPreviewId(stack.id)}>Preview</button>
                <button type="button" className={`crm-ob-plain ${styles.icon}`} aria-label={`Copy ${stack.name}`} title="Copy"
                  onClick={() => onEdit({ id: null, revision: 0, name: `${stack.name.slice(0, 75)} copy`, description: stack.description, steps: stack.steps })}><Copy aria-hidden="true" /></button>
                <button type="button" className={`crm-ob-plain ${styles.icon}`} disabled={busy} aria-label={`Delete ${stack.name}`} title="Delete"
                  onClick={() => {
                    if (window.confirm(`Delete "${stack.name}"? Clients already using it keep their steps.`))
                      void save({ action: "delete_stack", id: stack.id });
                  }}><Trash2 aria-hidden="true" /></button>
              </div>
            </li>
          );
        })}
      </ul>
      {data.stacks.length ? null : <EmptyState title="No stacks yet" description="Make one for each kind of client you take on." />}

      <form className={`crm-panel ${styles.settings}`} onSubmit={(event) => { event.preventDefault(); void save({ action: "save_settings", metaBusinessId: metaId }); }}>
        <div>
          <h3>Your Meta Business ID</h3>
          <p>Clients add this number in Meta to give you Facebook Ads access. Find it in Meta Business settings, under Business info.</p>
        </div>
        <label><span>Business ID</span><input value={metaId} inputMode="numeric" maxLength={40} onChange={(event) => setMetaId(event.target.value)} /></label>
        <button type="submit" className="crm-button-primary" disabled={busy || metaId.trim() === data.metaBusinessId}>Save</button>
      </form>

      {preview ? <StackPreview name={preview.name} steps={preview.steps} agencyName={organizationName} metaBusinessId={data.metaBusinessId} onClose={() => setPreviewId(null)} /> : null}
    </>
  );
}
