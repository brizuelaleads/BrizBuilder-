"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Eye, Plus, Trash2 } from "lucide-react";
import {
  STEP_LIBRARY,
  applyStepAction,
  beginStep,
  clientSteps,
  lacksChoices,
  normalizeStack,
  type OnboardingStep,
  type StackStep,
  type StepAction,
} from "../../../lib/onboarding-core";
import { Field, Modal } from "../ui";
import { ClientSteps } from "./Steps";
import styles from "./Onboarding.module.css";

export type StackDraft = {
  id: string | null;
  revision: number;
  name: string;
  description: string;
  steps: StackStep[];
};

export function newStep(key: string): StackStep {
  const entry = STEP_LIBRARY.find((item) => item.key === key)!;
  return { id: crypto.randomUUID(), ...entry.step };
}

export function StepPicker({ onPick }: { onPick: (step: StackStep) => void }) {
  return (
    <div className={styles.library}>
      {STEP_LIBRARY.map((item) => (
        <button key={item.key} type="button" className={`crm-ob-plain ${styles.pick}`} onClick={() => onPick(newStep(item.key))}>
          <Plus aria-hidden="true" />
          <span><strong>{item.label}</strong><small>{item.hint}</small></span>
        </button>
      ))}
    </div>
  );
}

export function StepFields({ step, onChange }: { step: StackStep; onChange: (step: StackStep) => void }) {
  const asks = step.kind === "question";
  return (
    <div className={styles.fields}>
      <Field label={asks ? "Question" : "Step name"}>
        <input value={step.title} maxLength={120} required onChange={(event) => onChange({ ...step, title: event.target.value })} />
      </Field>
      <Field label={step.owner === "agency" ? "Notes for yourself (optional)" : "Instructions they'll see (optional)"}>
        <textarea value={step.help} rows={2} maxLength={1000} onChange={(event) => onChange({ ...step, help: event.target.value })} />
      </Field>
      {step.choices ? (
        <>
          <Field label="Answers to pick from, one per line">
            <textarea value={step.choices.join("\n")} rows={5} placeholder={"Gel manicure\nAcrylic set\nPedicure"}
              onChange={(event) => onChange({ ...step, choices: event.target.value.split("\n") })} />
          </Field>
          <p className={styles.hint}>They can always add their own under &quot;Something else&quot;.</p>
          <label className={styles.check}>
            <input type="checkbox" checked={step.multiple === true} onChange={(event) => onChange({ ...step, multiple: event.target.checked })} />
            <span>They can pick more than one.</span>
          </label>
        </>
      ) : null}
      {step.owner === "client" ? (
        <label className={styles.check}>
          <input type="checkbox" checked={step.optional} onChange={(event) => onChange({ ...step, optional: event.target.checked })} />
          <span>Optional. They can skip it.</span>
        </label>
      ) : null}
    </div>
  );
}

export function kindLabel(step: StackStep) {
  if (step.kind === "task") return step.owner === "agency" ? "Your to-do" : "Client to-do";
  if (step.choices) return "Multiple choice";
  return STEP_LIBRARY.find((item) => item.step.kind === step.kind)?.label ?? "Step";
}

export function StackPreview({
  name, steps, agencyName, metaBusinessId, onClose,
}: {
  name: string;
  steps: StackStep[];
  agencyName: string;
  metaBusinessId: string;
  onClose: () => void;
}) {
  const [sample, setSample] = useState<OnboardingStep[]>(() => clientSteps(steps.map(beginStep)));
  async function act(stepId: string, action: StepAction, extra?: { answer?: string }) {
    setSample((current) =>
      applyStepAction(current, { stepId, action, answer: extra?.answer }, {
        side: "client", email: "", now: new Date().toISOString(), metaBusinessId,
      }));
  }
  return (
    <Modal title="What your client sees" eyebrow={name || "New stack"} onClose={onClose} wide>
      <div className={styles.preview}>
        <p className={styles.note}>This is a preview. Nothing here is saved, and the Connect buttons are turned off.</p>
        {sample.length ? (
          <ClientSteps steps={sample} facts={{}} clientId="" businessName="your client" agencyName={agencyName}
            metaBusinessId={metaBusinessId} isOwner preview act={act} reload={async () => {}} />
        ) : <p>This stack has no steps for the client, only your own to-dos.</p>}
      </div>
    </Modal>
  );
}

export function StackEditor({
  initial, agencyName, metaBusinessId, save, onClose,
}: {
  initial: StackDraft;
  agencyName: string;
  metaBusinessId: string;
  save: (draft: StackDraft) => Promise<void>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [preview, setPreview] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const changed = draft !== initial;

  function setSteps(steps: StackStep[]) {
    setDraft((current) => ({ ...current, steps }));
  }
  function move(index: number, by: number) {
    const steps = [...draft.steps];
    [steps[index], steps[index + by]] = [steps[index + by], steps[index]];
    setSteps(steps);
  }
  async function submit() {
    setError("");
    setBusy(true);
    try {
      // The same rules the server applies, so a missing name is caught here.
      normalizeStack(draft);
      await save(draft);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The stack could not be saved.");
      setOpenId((current) => draft.steps.find((step) => !step.title.trim() || lacksChoices(step))?.id ?? current);
      setBusy(false);
    }
  }

  return (
    <div className={styles.editor}>
      <header className={styles.editorHead}>
        <div>
          <h2>{draft.id ? "Edit stack" : "New stack"}</h2>
          <p>{draft.id ? "Clients who already started keep the steps they have." : "Add the steps this kind of client needs."}</p>
        </div>
        <div className={styles.actions}>
          <button type="button" className="crm-button-secondary" onClick={() => setPreview(true)} disabled={!draft.steps.length}>
            <Eye aria-hidden="true" /> Preview
          </button>
          <button type="button" className="crm-button-secondary"
            onClick={() => { if (!changed || window.confirm("Leave without saving your changes?")) onClose(); }}>
            Cancel
          </button>
          <button type="button" className="crm-button-primary" disabled={busy} onClick={() => void submit()}>
            {busy ? "Saving..." : "Save stack"}
          </button>
        </div>
      </header>
      {error ? <p className={styles.error} role="alert">{error}</p> : null}

      <section className={`crm-panel ${styles.box}`}>
        <div className={styles.fields}>
          <Field label="Stack name">
            <input value={draft.name} maxLength={80} placeholder="For example: Nail tech with Square"
              onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
          </Field>
          <Field label="Description (only you see this)">
            <input value={draft.description} maxLength={300}
              onChange={(event) => setDraft({ ...draft, description: event.target.value })} />
          </Field>
        </div>
      </section>

      <ol className={styles.stackSteps}>
        {draft.steps.map((step, index) => (
          <li key={step.id} className="crm-panel">
            <div className={styles.stepRow}>
              <button type="button" className={`crm-ob-plain ${styles.stepToggle}`} aria-expanded={openId === step.id}
                onClick={() => setOpenId(openId === step.id ? null : step.id)}>
                <span className={styles.number}>{index + 1}</span>
                <span className={styles.who}>
                  <strong>{step.title || "Untitled step"}</strong>
                  <small>{kindLabel(step)}{step.optional ? " · Optional" : ""}</small>
                </span>
                <ChevronDown aria-hidden="true" />
              </button>
              <div className={styles.rowActions}>
                <button type="button" className={`crm-ob-plain ${styles.icon}`} disabled={index === 0} onClick={() => move(index, -1)} aria-label={`Move step ${index + 1} up`}><ArrowUp aria-hidden="true" /></button>
                <button type="button" className={`crm-ob-plain ${styles.icon}`} disabled={index === draft.steps.length - 1} onClick={() => move(index, 1)} aria-label={`Move step ${index + 1} down`}><ArrowDown aria-hidden="true" /></button>
                <button type="button" className={`crm-ob-plain ${styles.icon}`} onClick={() => setSteps(draft.steps.filter((item) => item.id !== step.id))} aria-label={`Remove step ${index + 1}`}><Trash2 aria-hidden="true" /></button>
              </div>
            </div>
            {openId === step.id ? (
              <div className={styles.stepFields}>
                <StepFields step={step} onChange={(next) => setSteps(draft.steps.map((item) => (item.id === step.id ? next : item)))} />
              </div>
            ) : null}
          </li>
        ))}
      </ol>

      <section className={styles.add}>
        <h3>Add a step</h3>
        <StepPicker onPick={(step) => { setSteps([...draft.steps, step]); setOpenId(step.id); }} />
      </section>

      {preview ? (
        <StackPreview name={draft.name} steps={draft.steps} agencyName={agencyName} metaBusinessId={metaBusinessId} onClose={() => setPreview(false)} />
      ) : null}
    </div>
  );
}
