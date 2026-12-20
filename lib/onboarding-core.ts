// Client onboarding: what a stack and a step may contain, who may change a
// step, and how progress is counted. No database or provider calls belong here,
// so the browser preview and the server follow exactly the same rules.

export const STEP_KINDS = [
  "square",
  "google_profile",
  "google_calendar",
  "meta_access",
  "question",
  "task",
] as const;
export type StepKind = (typeof STEP_KINDS)[number];
export type StepOwner = "client" | "agency";
export type StepStatus = "todo" | "submitted" | "done" | "skipped";

export type StackStep = {
  id: string;
  kind: StepKind;
  owner: StepOwner;
  title: string;
  help: string;
  optional: boolean;
  /** A question answered by tapping. The answer keeps one choice per line. */
  choices?: string[];
  multiple?: boolean;
};

export type OnboardingStep = StackStep & {
  status: StepStatus;
  answer: string;
  /** The agency's message when it sends a step back. */
  note: string;
  updatedAt: string | null;
  updatedBy: string | null;
};

/** What a live connection says about a step, read from the connection itself. */
export type ConnectionFact = {
  connected: boolean;
  label: string | null;
  problem: string | null;
};
export type ConnectionFacts = Partial<Record<StepKind, ConnectionFact>>;

export type OnboardingStack = {
  id: string;
  name: string;
  description: string;
  steps: StackStep[];
  revision: number;
  updatedAt: string;
};

export type ClientOnboarding = {
  id: string;
  clientId: string;
  stackName: string;
  steps: OnboardingStep[];
  facts: ConnectionFacts;
  startedAt: string;
  updatedAt: string;
  finishedAt: string | null;
};

export type AgencyOnboardingData = {
  mode: "agency";
  metaBusinessId: string;
  stacks: OnboardingStack[];
  onboardings: ClientOnboarding[];
};

export type ClientOnboardingData = {
  mode: "client";
  agencyName: string;
  metaBusinessId: string;
  /** Square and the Business Profile can only be linked by the owner. */
  isOwner: boolean;
  onboarding: ClientOnboarding | null;
};

export type OnboardingData = AgencyOnboardingData | ClientOnboardingData;

export class OnboardingError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export const MAX_STEPS = 40;
export const MAX_CHOICES = 12;
export const CONNECT_KINDS: readonly StepKind[] = ["square", "google_profile", "google_calendar"];
export const OWNER_ONLY_KINDS: readonly StepKind[] = ["square", "google_profile"];

export const STEP_LIBRARY: ReadonlyArray<{
  key: string;
  label: string;
  hint: string;
  step: Omit<StackStep, "id">;
}> = [
  {
    key: "square",
    label: "Connect Square",
    hint: "They sign in to Square and approve access.",
    step: {
      kind: "square",
      owner: "client",
      title: "Connect Square",
      help: "Sign in to Square and approve access, so we can work with your bookings and invoices.",
      optional: false,
    },
  },
  {
    key: "google_profile",
    label: "Connect Google Business Profile",
    hint: "They sign in to Google and approve access.",
    step: {
      kind: "google_profile",
      owner: "client",
      title: "Connect your Google Business Profile",
      help: "Sign in with the Google account that manages your business on Google Maps, so we can look after your listing and reviews.",
      optional: false,
    },
  },
  {
    key: "meta_access",
    label: "Facebook Ads access",
    hint: "Walks them through adding you in Meta. You confirm it.",
    step: {
      kind: "meta_access",
      owner: "client",
      title: "Give us access to Facebook Ads",
      help: "This lets us run your ads from our side. You never share your password.",
      optional: false,
    },
  },
  {
    key: "google_calendar",
    label: "Connect Google Calendar",
    hint: "Appointments show up on their own calendar.",
    step: {
      kind: "google_calendar",
      owner: "client",
      title: "Connect Google Calendar",
      help: "New appointments will show up on your own calendar.",
      optional: true,
    },
  },
  {
    key: "question",
    label: "Ask a question",
    hint: "They type an answer or paste a link.",
    step: { kind: "question", owner: "client", title: "", help: "", optional: false },
  },
  {
    key: "choice",
    label: "Multiple choice",
    hint: "They tap one answer, or as many as they like.",
    step: { kind: "question", owner: "client", title: "", help: "", optional: false, choices: [], multiple: false },
  },
  {
    key: "client_task",
    label: "To-do for the client",
    hint: "They do something and tell you it's done.",
    step: { kind: "task", owner: "client", title: "", help: "", optional: false },
  },
  {
    key: "agency_task",
    label: "To-do for you",
    hint: "Private. The client never sees it.",
    step: { kind: "task", owner: "agency", title: "", help: "", optional: false },
  },
];

function text(value: unknown, max: number, label: string): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new OnboardingError(`${label} is not valid.`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw new OnboardingError(`${label} is too long. Keep it under ${max} characters.`);
  return trimmed;
}

/** Whether a multiple choice question still needs answers to pick from. */
export function lacksChoices(step: Pick<StackStep, "kind" | "choices">): boolean {
  return step.kind === "question" && step.choices !== undefined && step.choices.filter((choice) => choice.trim()).length < 2;
}

function normalizeChoices(value: unknown, title: string): string[] {
  if (!Array.isArray(value)) throw new OnboardingError("A step is not valid.");
  // One per line is how an answer is stored, so a choice is always one line.
  const choices = value.map((choice) => text(choice, 80, "An answer").replace(/\s+/g, " ")).filter(Boolean);
  const unique = [...new Set(choices)];
  if (unique.length < 2) throw new OnboardingError(`Give "${title}" at least two answers to pick from.`);
  if (unique.length > MAX_CHOICES) throw new OnboardingError(`"${title}" can have up to ${MAX_CHOICES} answers.`);
  return unique;
}

/** Splits a saved answer into the choices tapped and anything typed in. */
export function readChoices(answer: string, choices: readonly string[]) {
  const lines = answer.split("\n").map((line) => line.trim()).filter(Boolean);
  return {
    picked: choices.filter((choice) => lines.includes(choice)),
    other: lines.filter((line) => !choices.includes(line)).join(", "),
  };
}

export function normalizeStep(value: unknown): StackStep {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new OnboardingError("A step is not valid.");
  const input = value as Record<string, unknown>;
  const kind = input.kind as StepKind;
  if (!STEP_KINDS.includes(kind)) throw new OnboardingError("Choose a type for every step.");
  if (typeof input.id !== "string" || !/^[\w-]{1,64}$/.test(input.id))
    throw new OnboardingError("A step is not valid.");
  const title = text(input.title, 120, "A step name");
  if (!title) throw new OnboardingError("Give every step a name.");
  return {
    id: input.id,
    kind,
    // Only a plain to-do can be the agency's own private step.
    owner: kind === "task" && input.owner === "agency" ? "agency" : "client",
    title,
    help: text(input.help, 1000, "Step instructions"),
    optional: input.optional === true,
    ...(kind === "question" && input.choices !== undefined
      ? { choices: normalizeChoices(input.choices, title), multiple: input.multiple === true }
      : {}),
  };
}

export function normalizeStack(input: Record<string, unknown>) {
  const name = text(input.name, 80, "The stack name");
  if (!name) throw new OnboardingError("Give this stack a name.");
  if (!Array.isArray(input.steps) || input.steps.length === 0)
    throw new OnboardingError("Add at least one step.");
  if (input.steps.length > MAX_STEPS)
    throw new OnboardingError(`A stack can have up to ${MAX_STEPS} steps.`);
  const steps = input.steps.map(normalizeStep);
  if (new Set(steps.map((step) => step.id)).size !== steps.length)
    throw new OnboardingError("Two steps share the same ID. Remove one and add it again.");
  return { name, description: text(input.description, 300, "The description"), steps };
}

export function normalizeMetaBusinessId(value: unknown): string {
  const id = text(value, 40, "The Business ID").replace(/\s+/g, "");
  if (id && !/^\d{5,25}$/.test(id))
    throw new OnboardingError("A Meta Business ID is numbers only. Copy it from Meta Business settings, under Business info.");
  return id;
}

export function beginStep(step: StackStep): OnboardingStep {
  return { ...step, status: "todo", answer: "", note: "", updatedAt: null, updatedBy: null };
}

/** A live connection always wins: if it is linked, the step is done. */
export function stepStatus(step: OnboardingStep, facts: ConnectionFacts): StepStatus {
  return facts[step.kind]?.connected ? "done" : step.status;
}

export type Phase = "client" | "review" | "agency" | "ready";

export function progress(steps: OnboardingStep[], facts: ConnectionFacts) {
  let done = 0;
  let clientTotal = 0;
  let clientLeft = 0;
  let toCheck = 0;
  for (const step of steps) {
    const status = stepStatus(step, facts);
    if (status === "done" || status === "skipped") done += 1;
    if (status === "submitted") toCheck += 1;
    if (step.owner === "client") {
      clientTotal += 1;
      if (status === "todo") clientLeft += 1;
    }
  }
  const phase: Phase = clientLeft ? "client" : toCheck ? "review" : done < steps.length ? "agency" : "ready";
  return { done, total: steps.length, clientTotal, clientLeft, toCheck, phase };
}

export type StepAction = "submit" | "skip" | "reopen" | "done";

/**
 * Applies one change to one step. The actor is decided by the server from the
 * signed-in account, never by the request.
 */
export function applyStepAction(
  steps: OnboardingStep[],
  change: { stepId: unknown; action: unknown; answer?: unknown; note?: unknown },
  actor: { side: StepOwner; email: string; now: string; metaBusinessId?: string },
): OnboardingStep[] {
  const index = steps.findIndex((step) => step.id === change.stepId);
  const step = steps[index];
  // The client is told the same thing for a private step as for one that
  // never existed.
  if (!step || (actor.side === "client" && step.owner !== "client"))
    throw new OnboardingError("That step is no longer here. Reload the page.", 404);

  const next: OnboardingStep = { ...step, updatedAt: actor.now, updatedBy: actor.email };
  switch (change.action) {
    case "submit": {
      if (CONNECT_KINDS.includes(step.kind))
        throw new OnboardingError("Use the Connect button for this step.");
      const answer = text(change.answer, 4000, "Your answer");
      if (step.kind === "question" && !answer) throw new OnboardingError(step.choices ? "Pick an answer first." : "Type an answer first.");
      // Without a Business ID to add, the ad account is the only way to find them.
      if (step.kind === "meta_access" && actor.side === "client" && !actor.metaBusinessId && !answer)
        throw new OnboardingError("Enter your ad account ID first.");
      next.answer = answer;
      next.note = "";
      // An answer speaks for itself. Anything done somewhere else is checked.
      next.status = step.kind === "question" || actor.side === "agency" ? "done" : "submitted";
      break;
    }
    case "skip":
      if (actor.side === "client" && !step.optional)
        throw new OnboardingError("This step is needed. You can come back to it later.");
      next.status = "skipped";
      next.note = "";
      break;
    case "reopen":
      next.status = "todo";
      next.note = actor.side === "agency" ? text(change.note, 500, "Your note") : "";
      break;
    case "done":
      if (actor.side !== "agency") throw new OnboardingError("Forbidden", 403);
      next.status = "done";
      next.note = "";
      break;
    default:
      throw new OnboardingError("Unknown change.");
  }
  return steps.map((item, at) => (at === index ? next : item));
}

/** What a client's own browser receives: their steps only. */
export function clientSteps(steps: OnboardingStep[]): OnboardingStep[] {
  return steps
    .filter((step) => step.owner === "client")
    .map((step) => ({ ...step, updatedBy: null }));
}
