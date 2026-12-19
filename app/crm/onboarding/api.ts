import { workspaceFetch as fetch } from "../../workspace-fetch";
import type { OnboardingData } from "../../../lib/onboarding-core";

async function read(response: Response): Promise<OnboardingData> {
  const payload = (await response.json().catch(() => null)) as { data?: OnboardingData; error?: string } | null;
  if (!response.ok || !payload?.data)
    throw new Error(payload?.error ?? "Onboarding is temporarily unavailable. Try again.");
  return payload.data;
}

export async function loadOnboarding(signal?: AbortSignal) {
  return read(await fetch("/api/onboarding", { cache: "no-store", signal }));
}

export async function changeOnboarding(input: Record<string, unknown>) {
  return read(
    await fetch("/api/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export type GoogleLocation = {
  accountResourceName: string;
  locationResourceName: string;
  businessName: string;
  address: string | null;
};

async function crm(input: Record<string, unknown>): Promise<unknown> {
  const response = await fetch("/api/crm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const payload = (await response.json().catch(() => null)) as { result?: unknown; error?: string } | null;
  if (!response.ok) throw new Error(payload?.error ?? "Google did not answer. Try again.");
  return payload?.result;
}

export async function listGoogleLocations(clientId: string): Promise<GoogleLocation[]> {
  const result = await crm({ action: "list_google_profile_locations", clientId });
  const rows = Array.isArray(result) ? result : (result as { locations?: unknown[] } | null)?.locations ?? [];
  return (rows as Record<string, unknown>[])
    .filter((row) => typeof row.accountResourceName === "string" && typeof row.locationResourceName === "string")
    .map((row) => ({
      accountResourceName: String(row.accountResourceName),
      locationResourceName: String(row.locationResourceName),
      businessName: String(row.businessName || "Unnamed location"),
      address: typeof row.address === "string" && row.address ? row.address : null,
    }));
}

export async function chooseGoogleLocation(clientId: string, location: GoogleLocation) {
  await crm({
    action: "select_google_profile_location",
    clientId,
    accountResourceName: location.accountResourceName,
    locationResourceName: location.locationResourceName,
  });
}

const CONNECT_PATHS = {
  square: (clientId: string) => `/api/integrations/square/connect?scope=client&purpose=all&clientId=${clientId}`,
  google_profile: (clientId: string) => `/api/integrations/google/connect?clientId=${clientId}`,
  google_calendar: (clientId: string) => `/api/integrations/google-calendar/connect?clientId=${clientId}`,
};

export function connectHref(kind: string, clientId: string): string | null {
  const path = CONNECT_PATHS[kind as keyof typeof CONNECT_PATHS];
  return path ? `${path(encodeURIComponent(clientId))}&return=onboarding` : null;
}
