import type { ChatGPTUser } from "../app/chatgpt-auth";
import {
  MAX_STEPS,
  OnboardingError,
  applyStepAction,
  beginStep,
  clientSteps,
  normalizeMetaBusinessId,
  normalizeStack,
  normalizeStep,
  progress,
  type ClientOnboarding,
  type ConnectionFacts,
  type OnboardingData,
  type OnboardingStack,
  type OnboardingStep,
  type StackStep,
} from "../lib/onboarding-core";
import { squareEnvironment } from "../lib/square";
import { getSupabaseAdminClient } from "../lib/supabase/server";
import {
  getSupabaseTenantContext,
  requireSupabaseClientAccess,
  supabaseRoleHasPermission,
  writeSupabaseAuditEvent,
  type SupabaseTenantContext,
} from "./supabase-crm";

type StackRow = {
  id: string;
  name: string;
  description: string;
  steps: StackStep[];
  revision: number;
  updated_at: string;
};
type RunRow = {
  id: string;
  client_id: string;
  stack_name: string;
  steps: OnboardingStep[];
  revision: number;
  client_done_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
};

const STACK_COLUMNS = "id,name,description,steps,revision,updated_at";
const RUN_COLUMNS =
  "id,client_id,stack_name,steps,revision,client_done_at,finished_at,created_at,updated_at";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function database() {
  return getSupabaseAdminClient();
}

async function ok<T>(request: PromiseLike<{ data: T; error: { message: string; code?: string } | null }>) {
  const { data, error } = await request;
  if (error) throw error;
  return data;
}

function uuid(value: unknown, message: string) {
  if (typeof value !== "string" || !UUID.test(value)) throw new OnboardingError(message);
  return value;
}

type Viewer = { context: SupabaseTenantContext; side: "agency" | "client" };

/** Agency owners and admins run onboarding; a client's owner and manager fill theirs in. */
async function authorize(user: ChatGPTUser): Promise<Viewer> {
  const context = await getSupabaseTenantContext(user);
  if (context.clientId) {
    if (context.role !== "CLIENT_OWNER" && context.role !== "CLIENT_MANAGER")
      throw new OnboardingError("Forbidden", 403);
    return { context, side: "client" };
  }
  if (!supabaseRoleHasPermission(context, "clients.manage")) throw new OnboardingError("Forbidden", 403);
  return { context, side: "agency" };
}

function requireAgency(viewer: Viewer) {
  if (viewer.side !== "agency") throw new OnboardingError("Forbidden", 403);
}

/** Reads each connection itself, so a step can never claim a link that is gone. */
async function factsFor(organizationId: string, clientIds: string[]) {
  const facts = new Map<string, ConnectionFacts>(clientIds.map((id) => [id, {}]));
  if (!clientIds.length) return facts;
  const [square, google, providers] = await Promise.all([
    ok(
      database().from("square_connections")
        .select("client_id,status,merchant_name,last_error")
        .eq("organization_id", organizationId).in("client_id", clientIds)
        .eq("environment", squareEnvironment()).is("disconnected_at", null),
    ),
    ok(
      database().from("google_business_profiles")
        .select("client_id,status,business_name,last_error")
        .eq("organization_id", organizationId).in("client_id", clientIds),
    ),
    ok(
      database().from("provider_connections")
        .select("client_id,provider,status,disconnected_at")
        .eq("organization_id", organizationId).in("client_id", clientIds)
        .in("provider", ["google_calendar", "meta_ads"]),
    ),
  ]);
  for (const row of square ?? []) {
    if (row.status === "connected" || row.status === "attention")
      facts.get(row.client_id)!.square = {
        connected: row.status === "connected",
        label: row.merchant_name ?? null,
        problem: row.status === "attention" ? row.last_error ?? "Square needs attention." : null,
      };
  }
  for (const row of google ?? []) {
    if (row.status === "connected" || row.status === "attention")
      facts.get(row.client_id)!.google_profile = {
        connected: row.status === "connected",
        label: row.business_name ?? null,
        problem: row.status === "attention" ? row.last_error ?? "Google needs attention." : null,
      };
  }
  for (const row of providers ?? []) {
    if (row.status !== "connected" || row.disconnected_at) continue;
    facts.get(row.client_id)![row.provider === "meta_ads" ? "meta_access" : "google_calendar"] = {
      connected: true,
      label: null,
      problem: null,
    };
  }
  return facts;
}

function runView(row: RunRow, facts: ConnectionFacts): ClientOnboarding {
  return {
    id: row.id,
    clientId: row.client_id,
    stackName: row.stack_name,
    steps: row.steps,
    facts,
    startedAt: row.created_at,
    updatedAt: row.updated_at,
    finishedAt: row.finished_at,
  };
}

function stackView(row: StackRow): OnboardingStack {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    steps: row.steps,
    revision: row.revision,
    updatedAt: row.updated_at,
  };
}

async function metaBusinessIdFor(organizationId: string) {
  const row = await ok(
    database().from("onboarding_settings").select("meta_business_id")
      .eq("organization_id", organizationId).maybeSingle(),
  );
  return String(row?.meta_business_id ?? "");
}

function clientDoneAt(steps: OnboardingStep[], facts: ConnectionFacts, current: string | null) {
  return progress(steps, facts).clientLeft === 0 ? current ?? new Date().toISOString() : null;
}

/** Connecting happens outside this table, so the client's finish line is re-read here. */
async function settleClientDone(row: RunRow, facts: ConnectionFacts) {
  if (row.finished_at) return;
  const doneAt = clientDoneAt(row.steps, facts, row.client_done_at);
  if (Boolean(doneAt) === Boolean(row.client_done_at)) return;
  // Losing a race to a real change is fine: that change settles it itself.
  await ok(
    database().from("client_onboardings").update({ client_done_at: doneAt })
      .eq("id", row.id).eq("revision", row.revision),
  );
}

export async function getOnboarding(user: ChatGPTUser): Promise<OnboardingData> {
  const viewer = await authorize(user);
  const { context } = viewer;
  const organizationId = context.organizationId;
  let runs = database().from("client_onboardings").select(RUN_COLUMNS).eq("organization_id", organizationId);

  if (viewer.side === "client") {
    const [row, metaBusinessId] = await Promise.all([
      ok(runs.eq("client_id", context.clientId!).is("finished_at", null).maybeSingle()) as Promise<RunRow | null>,
      metaBusinessIdFor(organizationId),
    ]);
    const facts = row ? (await factsFor(organizationId, [row.client_id])).get(row.client_id)! : {};
    if (row) await settleClientDone(row, facts);
    return {
      mode: "client",
      agencyName: context.organizationName,
      metaBusinessId,
      isOwner: context.role === "CLIENT_OWNER",
      onboarding: row ? { ...runView(row, facts), steps: clientSteps(row.steps) } : null,
    };
  }

  if (context.accessibleClientIds) runs = runs.in("client_id", context.accessibleClientIds);
  const [rows, stacks, metaBusinessId] = await Promise.all([
    ok(runs.order("created_at", { ascending: false }).limit(500)) as Promise<RunRow[] | null>,
    ok(
      database().from("onboarding_stacks").select(STACK_COLUMNS)
        .eq("organization_id", organizationId).is("archived_at", null).order("created_at").order("name"),
    ) as Promise<StackRow[] | null>,
    metaBusinessIdFor(organizationId),
  ]);
  const facts = await factsFor(organizationId, [...new Set((rows ?? []).map((row) => row.client_id))]);
  return {
    mode: "agency",
    metaBusinessId,
    stacks: (stacks ?? []).map(stackView),
    onboardings: (rows ?? []).map((row) => runView(row, facts.get(row.client_id)!)),
  };
}

/** Re-reads and retries, so two people changing different steps both succeed. */
async function changeRun(
  viewer: Viewer,
  runId: unknown,
  change: (steps: OnboardingStep[]) => OnboardingStep[],
) {
  const { context } = viewer;
  const id = uuid(runId, "Choose an onboarding.");
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const row = (await ok(
      database().from("client_onboardings").select(RUN_COLUMNS)
        .eq("organization_id", context.organizationId).eq("id", id).maybeSingle(),
    )) as RunRow | null;
    if (!row || (context.clientId && row.client_id !== context.clientId))
      throw new OnboardingError("This onboarding is no longer here. Reload the page.", 404);
    await requireSupabaseClientAccess(context, row.client_id);
    if (row.finished_at) throw new OnboardingError("This onboarding is already finished.", 409);
    const steps = change(row.steps);
    const facts = (await factsFor(context.organizationId, [row.client_id])).get(row.client_id)!;
    const saved = await ok(
      database().from("client_onboardings").update({
        steps,
        revision: row.revision + 1,
        client_done_at: clientDoneAt(steps, facts, row.client_done_at),
        updated_at: new Date().toISOString(),
      }).eq("id", id).eq("revision", row.revision).is("finished_at", null).select("id").maybeSingle(),
    );
    if (saved) return row;
  }
  throw new OnboardingError("Someone else is changing this right now. Try again.", 409);
}

async function saveStack(viewer: Viewer, input: Record<string, unknown>) {
  const { context } = viewer;
  const stack = normalizeStack(input);
  const stacks = database().from("onboarding_stacks");
  try {
    if (!input.id) {
      const created = await ok(
        stacks.insert({ organization_id: context.organizationId, ...stack }).select("id").single(),
      );
      await writeSupabaseAuditEvent(context, "onboarding.stack.created", "onboarding_stack", created!.id,
        { name: stack.name, steps: stack.steps.length });
      return;
    }
    const id = uuid(input.id, "Choose a stack.");
    const revision = Number(input.revision);
    if (!Number.isInteger(revision) || revision < 1) throw new OnboardingError("Reload the stack before changing it.");
    const saved = await ok(
      stacks.update({ ...stack, revision: revision + 1, updated_at: new Date().toISOString() })
        .eq("organization_id", context.organizationId).eq("id", id).eq("revision", revision)
        .is("archived_at", null).select("id").maybeSingle(),
    );
    if (!saved)
      throw new OnboardingError("Someone else changed this stack. Close it and open it again.", 409);
    await writeSupabaseAuditEvent(context, "onboarding.stack.updated", "onboarding_stack", id,
      { name: stack.name, steps: stack.steps.length });
  } catch (error) {
    if ((error as { code?: string }).code === "23505")
      throw new OnboardingError("You already have a stack with that name.");
    throw error;
  }
}

async function startRun(viewer: Viewer, input: Record<string, unknown>) {
  const { context } = viewer;
  const clientId = uuid(input.clientId, "Choose a client.");
  const stackId = uuid(input.stackId, "Choose a stack.");
  await requireSupabaseClientAccess(context, clientId);
  const stack = (await ok(
    database().from("onboarding_stacks").select(STACK_COLUMNS)
      .eq("organization_id", context.organizationId).eq("id", stackId).is("archived_at", null).maybeSingle(),
  )) as StackRow | null;
  if (!stack) throw new OnboardingError("That stack was deleted. Choose another one.", 404);
  const steps = stack.steps.map(beginStep);
  const facts = (await factsFor(context.organizationId, [clientId])).get(clientId)!;
  try {
    const created = await ok(
      database().from("client_onboardings").insert({
        organization_id: context.organizationId,
        client_id: clientId,
        stack_name: stack.name,
        steps,
        client_done_at: clientDoneAt(steps, facts, null),
        started_by_email: context.email,
      }).select("id").single(),
    );
    await writeSupabaseAuditEvent(context, "onboarding.started", "client_onboarding", created!.id,
      { stack: stack.name }, clientId);
  } catch (error) {
    if ((error as { code?: string }).code === "23505")
      throw new OnboardingError("This client is already being onboarded.");
    throw error;
  }
}

async function ownedRun(viewer: Viewer, runId: unknown) {
  const row = (await ok(
    database().from("client_onboardings").select(RUN_COLUMNS)
      .eq("organization_id", viewer.context.organizationId)
      .eq("id", uuid(runId, "Choose an onboarding.")).maybeSingle(),
  )) as RunRow | null;
  if (!row) throw new OnboardingError("This onboarding is no longer here. Reload the page.", 404);
  await requireSupabaseClientAccess(viewer.context, row.client_id);
  return row;
}

export async function changeOnboarding(
  user: ChatGPTUser,
  input: Record<string, unknown>,
): Promise<OnboardingData> {
  const viewer = await authorize(user);
  const { context } = viewer;

  if (input.action === "step") {
    const metaBusinessId = await metaBusinessIdFor(context.organizationId);
    const row = await changeRun(viewer, input.onboardingId, (steps) =>
      applyStepAction(
        steps,
        { stepId: input.stepId, action: input.change, answer: input.answer, note: input.note },
        { side: viewer.side, email: context.email, now: new Date().toISOString(), metaBusinessId },
      ),
    );
    // Answers stay out of the audit log.
    await writeSupabaseAuditEvent(context, "onboarding.step_changed", "client_onboarding", row.id,
      { step: String(input.stepId), change: String(input.change) }, row.client_id);
    return getOnboarding(user);
  }

  requireAgency(viewer);
  switch (input.action) {
    case "save_stack":
      await saveStack(viewer, input);
      break;
    case "delete_stack": {
      const id = uuid(input.id, "Choose a stack.");
      await ok(
        database().from("onboarding_stacks").update({ archived_at: new Date().toISOString() })
          .eq("organization_id", context.organizationId).eq("id", id).is("archived_at", null),
      );
      await writeSupabaseAuditEvent(context, "onboarding.stack.deleted", "onboarding_stack", id);
      break;
    }
    case "save_settings":
      await ok(
        database().from("onboarding_settings").upsert({
          organization_id: context.organizationId,
          meta_business_id: normalizeMetaBusinessId(input.metaBusinessId),
          updated_at: new Date().toISOString(),
        }),
      );
      break;
    case "start":
      await startRun(viewer, input);
      break;
    case "add_step": {
      const step = beginStep(normalizeStep(input.step));
      await changeRun(viewer, input.onboardingId, (steps) => {
        if (steps.length >= MAX_STEPS) throw new OnboardingError(`A client can have up to ${MAX_STEPS} steps.`);
        if (steps.some((item) => item.id === step.id)) throw new OnboardingError("That step was already added.");
        return [...steps, step];
      });
      break;
    }
    case "remove_step":
      await changeRun(viewer, input.onboardingId, (steps) => {
        const left = steps.filter((step) => step.id !== input.stepId);
        if (!left.length) throw new OnboardingError("Keep at least one step, or remove the whole onboarding.");
        return left;
      });
      break;
    case "finish": {
      const row = await ownedRun(viewer, input.onboardingId);
      const facts = (await factsFor(context.organizationId, [row.client_id])).get(row.client_id)!;
      if (progress(row.steps, facts).phase !== "ready")
        throw new OnboardingError("Finish or skip every step first.");
      const saved = await ok(
        database().from("client_onboardings").update({ finished_at: new Date().toISOString() })
          .eq("id", row.id).eq("revision", row.revision).is("finished_at", null).select("id").maybeSingle(),
      );
      if (!saved) throw new OnboardingError("This onboarding just changed. Check it and try again.", 409);
      await writeSupabaseAuditEvent(context, "onboarding.finished", "client_onboarding", row.id, {}, row.client_id);
      break;
    }
    case "remove": {
      const row = await ownedRun(viewer, input.onboardingId);
      await ok(
        database().from("client_onboardings").delete()
          .eq("organization_id", context.organizationId).eq("id", row.id),
      );
      await writeSupabaseAuditEvent(context, "onboarding.removed", "client_onboarding", row.id,
        { stack: row.stack_name }, row.client_id);
      break;
    }
    default:
      throw new OnboardingError("Unknown change.");
  }
  return getOnboarding(user);
}
