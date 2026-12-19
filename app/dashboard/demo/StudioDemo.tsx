"use client";

import { useLayoutEffect, useState } from "react";
import { CrmApp } from "../../CrmApp";
import { mountDemo } from "../../workspace-fetch";
import type { CrmPermission } from "../../../db/crm";
import { createSession } from "./session";

export function StudioDemo({
  now,
  permissions,
}: {
  now: number;
  permissions: CrmPermission[];
}) {
  const [session] = useState(() => createSession(now, permissions));
  useLayoutEffect(() => mountDemo(session.request), [session]);
  return <CrmApp initialData={session.initial} signOutPath="/dashboard" />;
}
