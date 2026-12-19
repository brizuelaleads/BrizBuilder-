import { fullAccessPermissions } from "../../../db/crm";
import { cache } from "react";
import { getChatGPTUser } from "../../chatgpt-auth";
import { SignInPanel } from "../../auth/SignInPanel";
import { WorkspaceShell } from "../../auth/WorkspaceShell";
import { getAccountAccess } from "../../../db/runtime-access";
import { getSupabaseTenantContext } from "../../../db/supabase-crm";
import { shouldUseSupabaseBackend } from "../../../db/backend";
import { getCrmBootstrap } from "../../../db/runtime-crm";
import { StudioDemo } from "./StudioDemo";

export const dynamic = "force-dynamic";
export const metadata = { title: "Val’s Studio · BrizBuilder demo", robots: { index: false } };

const requestTime = cache(() => Date.now());

export default async function DemoPage() {
  const user = await getChatGPTUser();
  if (!user) return <WorkspaceShell><SignInPanel returnTo="/dashboard/demo" /></WorkspaceShell>;
  const access = await getAccountAccess(user);
  const viewer = !access ? null : shouldUseSupabaseBackend()
    ? await getSupabaseTenantContext(user)
    : (await getCrmBootstrap(user)).viewer;
  if (!viewer || viewer.clientId || !["LB_OWNER", "AGENCY_OWNER", "SUPER_ADMIN"].includes(viewer.role))
    return <main><p>This demo is available to agency owners.</p><a href="/dashboard">Back to dashboard</a></main>;
  // Never supply real workspace data or mutation handlers to the demo.
  return <StudioDemo now={requestTime()} permissions={fullAccessPermissions} />;
}
