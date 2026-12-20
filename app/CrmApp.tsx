"use client";
import { workspaceFetch as fetch } from "./workspace-fetch";

import {
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Bell,
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  ChartNoAxesCombined,
  Check,
  CircleUserRound,
  ClipboardCheck,
  ContactRound,
  CreditCard,
  Database,
  FileText,
  Funnel,
  Globe2,
  History,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  LogOut,
  MapPin,
  Megaphone,
  Menu,
  MessageSquareText,
  PhoneCall,
  Plus,
  Plug,
  Search,
  Settings as SettingsIcon,
  Share2,
  Sparkles,
  Star,
  UserRoundSearch,
  UsersRound,
  Workflow,
  TriangleAlert,
  X,
} from "lucide-react";
import { BrandLogo } from "./components/BrandLogo";
import type { CrmBootstrap, CrmLead, CrmPermission, CrmRole } from "../db/crm";
import { CRM_PICKER_THEMES, DEFAULT_CRM_BACKDROP, DEFAULT_CRM_BACKDROP_BLUR, backdropTint, isCrmBackdrop, isCrmBackdropBlur, type CrmBackdrop, type CrmBackdropBlur, type CrmTheme } from "../db/theme";
import { GlassBackdrop } from "./crm/GlassBackdrop";
import type { TenantBranding } from "../db/branding";
import { DEFAULT_BRANDING, brandingCssVariables } from "../db/branding";
import { PushOptIn } from "./components/PushOptIn";
import { DashboardView } from "./crm/DashboardView";
import { LeadDetail, LeadsView, PipelineView } from "./crm/LeadsViews";
import {
  CalendarView,
  ClientsView,
  TasksView,
  TeamView,
} from "./crm/OperationsViews";
import { ReportsView } from "./crm/ReportsView";
import { SettingsView } from "./crm/SettingsView";
import {
  AddAppointmentModal,
  AddClientModal,
  AddContactModal,
  AddLeadModal,
  AddTaskModal,
  AdminAssignmentsModal,
  InviteMemberModal,
} from "./crm/ActionForms";
import {
  AddCompanyModal,
  AddCustomFieldModal,
  AddCustomValueModal,
  ContactImportModal,
} from "./crm/FoundationForms";
import {
  AuditLogView,
  CompaniesView,
  CustomDataView,
  FoundationContactsView,
} from "./crm/FoundationViews";
import { FutureModuleView, type FutureModule } from "./crm/FutureModuleViews";
import { AdsView } from "./crm/AdsView";
import { WebsitesView } from "./crm/WebsitesView";
import { ConversationsView, PhoneSystemView } from "./crm/PhoneViews";
import { ConnectionsView, VisualAutomationsView } from "./crm/WorkflowViews";
import { GoogleProfilesView } from "./crm/GoogleProfilesView";
import { PaymentsView } from "./crm/PaymentsView";
import { ReviewsView } from "./crm/ReviewsView";
import { SocialView } from "./crm/SocialView";
import { OnboardingView } from "./crm/OnboardingView";
import { AiConnectorView } from "./crm/AiConnectorView";
import { CallsView } from "./crm/CallsView";
import { Badge, BusinessMark, EmptyState, initials, Modal } from "./crm/ui";
import { callNeedsFollowUp } from "../lib/call-attention";

// The Glass theme's own accent, used while a tenant keeps the default brand colour.
const GLASS_ACCENT = "#f25c3b";

type View =
  | "dashboard"
  | "leads"
  | "pipeline"
  | "calls"
  | "contacts"
  | "companies"
  | "calendar"
  | "tasks"
  | "clients"
  | "onboarding"
  | "reports"
  | "ads"
  | "websites"
  | "seo"
  | "profiles"
  | "reviews"
  | "social"
  | "payments"
  | "connections"
  | "phone-system"
  | "ai"
  | "custom-data"
  | "audit"
  | "team"
  | "settings"
  | FutureModule;
type ModalName =
  | "lead"
  | "contact"
  | "contact-import"
  | "company"
  | "custom-field"
  | "custom-value"
  | "task"
  | "appointment"
  | "client"
  | "invite"
  | "search"
  | null;

const futureModules: FutureModule[] = [
  "forms",
  "funnels",
];

function crmTimestamp(value: string | null) {
  if (!value) return 0;
  const normalized = value.includes("T")
    ? value
    : `${value.replace(" ", "T")}Z`;
  const parsed = new Date(normalized).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

type NavItem = {
  id: View;
  label: string;
  icon: ReactNode;
  agencyOnly?: boolean;
  permission?: CrmPermission;
  section: string;
  preview?: boolean;
  /** Built but waiting on something outside the app (e.g. Meta business verification). */
  comingSoon?: boolean;
};

const clientNavigation: NavItem[] = [
  // Shown to a client only while their setup is open.
  { id: "onboarding", label: "Onboarding", icon: <ClipboardCheck />, section: "MAIN" },
  { id: "dashboard", label: "Dashboard", icon: <LayoutDashboard />, section: "MAIN" },
  { id: "leads", label: "Leads", icon: <UserRoundSearch />, section: "MAIN" },
  { id: "pipeline", label: "Pipeline", icon: <Funnel />, section: "MAIN" },
  { id: "calls", label: "Calls", icon: <PhoneCall />, section: "MAIN" },
  { id: "calendar", label: "Calendar", icon: <CalendarDays />, section: "MAIN" },
  { id: "ads", label: "Ads", icon: <Megaphone />, section: "MAIN" },
  { id: "social", label: "Social", icon: <Share2 />, section: "MAIN", permission: "social.plan", comingSoon: true },
  { id: "connections", label: "Connections", icon: <Plug />, section: "MAIN" },
  // Invoicing through the business's own Square account. The server decides
  // who may use it: owners and managers, never by what the browser sends.
  { id: "payments", label: "Payments", icon: <CreditCard />, section: "MAIN" },
];

const agencyNavigation: NavItem[] = [
  // The full agency navigation is the pre-simplification menu, with Pipeline
  // and Calls retained as the two legitimate additions from unified Calls.
  { id: "dashboard", label: "Dashboard", icon: <LayoutDashboard />, section: "MAIN" },
  { id: "leads", label: "Leads", icon: <UserRoundSearch />, section: "MAIN" },
  { id: "pipeline", label: "Pipeline", icon: <Funnel />, section: "MAIN" },
  { id: "calls", label: "Calls", icon: <PhoneCall />, section: "MAIN" },
  { id: "contacts", label: "Contacts", icon: <ContactRound />, section: "MAIN" },
  {
    id: "companies",
    label: "Companies",
    icon: <Building2 />,
    section: "MAIN",
    permission: "companies.write",
  },
  { id: "calendar", label: "Calendar", icon: <CalendarDays />, section: "MAIN" },
  { id: "tasks", label: "Tasks", icon: <ListChecks />, section: "MAIN" },
  { id: "ads", label: "Ads", icon: <Megaphone />, section: "MAIN", permission: "reports.read" },
  {
    id: "conversations",
    label: "Conversations",
    icon: <MessageSquareText />,
    section: "COMMUNICATIONS",
    permission: "messages.write",
  },
  {
    id: "connections",
    label: "Connections",
    icon: <Plug />,
    section: "COMMUNICATIONS",
    agencyOnly: true,
    permission: "phone_system.manage",
  },
  {
    id: "phone-system",
    label: "Phone & Texting",
    icon: <PhoneCall />,
    section: "COMMUNICATIONS",
    agencyOnly: true,
    permission: "phone_system.manage",
  },
  {
    id: "automations",
    label: "Automations",
    icon: <Workflow />,
    section: "COMMUNICATIONS",
    agencyOnly: true,
    permission: "automations.manage",
  },
  { id: "websites", label: "Websites", icon: <Globe2 />, section: "GROWTH" },
  { id: "social", label: "Social", icon: <Share2 />, section: "GROWTH", permission: "social.plan", comingSoon: true },
  {
    id: "reviews",
    label: "Reviews",
    icon: <Star />,
    section: "GROWTH",
    permission: "reviews.read",
  },
  {
    id: "profiles",
    label: "Google Profiles",
    icon: <MapPin />,
    section: "GROWTH",
    agencyOnly: true,
    permission: "profiles.manage",
  },
  {
    id: "forms",
    label: "Forms",
    icon: <FileText />,
    section: "GROWTH",
    agencyOnly: true,
    preview: true,
  },
  {
    id: "funnels",
    label: "Funnels",
    icon: <Funnel />,
    section: "GROWTH",
    agencyOnly: true,
    preview: true,
  },
  { id: "reports", label: "Reports", icon: <ChartNoAxesCombined />, section: "BUSINESS", permission: "reports.read" },
  {
    id: "payments",
    label: "Payments",
    icon: <CreditCard />,
    section: "BUSINESS",
    agencyOnly: true,
    permission: "payments.manage",
  },
  {
    id: "clients",
    label: "Sub-accounts",
    icon: <BriefcaseBusiness />,
    section: "BUSINESS",
    agencyOnly: true,
    permission: "clients.manage",
  },
  {
    id: "onboarding",
    label: "Onboarding",
    icon: <ClipboardCheck />,
    section: "BUSINESS",
    agencyOnly: true,
    permission: "clients.manage",
  },
  { id: "team", label: "Team", icon: <UsersRound />, section: "BUSINESS", permission: "team.manage" },
  {
    id: "ai",
    label: "AI Connector",
    icon: <Sparkles />,
    section: "TOOLS",
    agencyOnly: true,
    permission: "ai_connector.manage",
  },
  {
    id: "custom-data",
    label: "Custom data",
    icon: <Database />,
    section: "TOOLS",
    agencyOnly: true,
    permission: "custom_data.manage",
  },
  {
    id: "audit",
    label: "Audit log",
    icon: <History />,
    section: "TOOLS",
    agencyOnly: true,
    permission: "audit.read",
  },
  { id: "settings", label: "Settings", icon: <SettingsIcon />, section: "TOOLS", permission: "clients.manage" },
];

const knownViews = new Set<View>([
  ...[...agencyNavigation, ...clientNavigation].map((item) => item.id),
  "seo",
]);

function canAccessNavigationItem(
  item: NavItem,
  isAgency: boolean,
  permissions: CrmPermission[],
  hasFullSidebar: boolean,
  socialPlannerAvailable: boolean,
) {
  if (item.id === "social") return socialPlannerAvailable && permissions.includes("social.plan");
  return (
    (!item.agencyOnly || isAgency) &&
    (hasFullSidebar || !item.permission || permissions.includes(item.permission))
  );
}

const viewChangeEvent = "brizuela:crm-view-change";

function roleLabel(role: CrmRole) {
  const labels: Record<CrmRole, string> = {
    LB_OWNER: "LB Owner",
    LB_ADMIN: "LB Admin",
    LB_TEAM_MEMBER: "LB Team Member",
    SUPER_ADMIN: "LB Owner",
    AGENCY_OWNER: "LB Owner",
    AGENCY_ADMIN: "LB Admin",
    AGENCY_MEMBER: "LB Team Member",
    CLIENT_OWNER: "Client Owner",
    CLIENT_MANAGER: "Client Manager",
    CLIENT_EMPLOYEE: "Client Employee",
  };
  return labels[role] ?? role.replaceAll("_", " ");
}

function readViewFromLocation(): View {
  const requested = new URLSearchParams(window.location.search).get(
    "view",
  ) as View | null;
  return requested && knownViews.has(requested) ? requested : "dashboard";
}

function subscribeToViewChange(onStoreChange: () => void) {
  window.addEventListener("popstate", onStoreChange);
  window.addEventListener(viewChangeEvent, onStoreChange);
  return () => {
    window.removeEventListener("popstate", onStoreChange);
    window.removeEventListener(viewChangeEvent, onStoreChange);
  };
}

export function CrmApp({
  initialData,
  signOutPath,
  branding = DEFAULT_BRANDING,
}: {
  initialData: CrmBootstrap;
  signOutPath: string;
  branding?: TenantBranding;
}) {
  const [data, setData] = useState(initialData);
  const requestedView = useSyncExternalStore(
    subscribeToViewChange,
    readViewFromLocation,
    () => "dashboard",
  );
  const [selectedClientId, setSelectedClientId] = useState(
    initialData.demoData ? initialData.clients[0].id : initialData.viewer.clientId ??
      (initialData.viewer.canViewAllClients
        ? "all"
        : initialData.clients[0]?.id ?? ""),
  );
  const [initialWorkspaceResolved, setInitialWorkspaceResolved] = useState(false);
  const [range, setRange] = useState("30");
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  // A business opened from its Agency card lands on its profile in Settings.
  const [settingsBusinessId, setSettingsBusinessId] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalName>(null);
  const [adminAssignmentMemberId, setAdminAssignmentMemberId] = useState<string | null>(null);
  const [mobileNav, setMobileNav] = useState(false);
  // While the phone menu sheet is open it is the only thing that scrolls: the
  // page behind it is locked, the way native apps behave. The CSS lock in
  // mobile.css covers browsers with :has(); this covers the rest.
  useEffect(() => {
    if (!mobileNav) return;
    const root = document.documentElement;
    const previous = [root.style.overflow, document.body.style.overflow];
    root.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    return () => {
      [root.style.overflow, document.body.style.overflow] = previous;
    };
  }, [mobileNav]);
  const [toast, setToast] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [theme, setTheme] = useState<CrmTheme>(initialData.viewer.theme);
  const [backdrop, setBackdrop] = useState<CrmBackdrop>(
    isCrmBackdrop(initialData.viewer.backdrop) ? initialData.viewer.backdrop : DEFAULT_CRM_BACKDROP,
  );
  const [backdropBlur, setBackdropBlur] = useState<CrmBackdropBlur>(
    isCrmBackdropBlur(initialData.viewer.backdropBlur) ? initialData.viewer.backdropBlur : DEFAULT_CRM_BACKDROP_BLUR,
  );
  const [search, setSearch] = useState("");
  // Workspace switcher: agency users pick which sub-account they are managing.
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [accountSearch, setAccountSearch] = useState("");
  const switcherRef = useRef<HTMLDivElement | null>(null);
  const firstVisibleClientId = data.clients[0]?.id ?? "";
  const effectiveSelectedClientId = data.viewer.isAgency
    ? data.viewer.canViewAllClients
      ? selectedClientId
      : data.clients.some((client) => client.id === selectedClientId)
        ? selectedClientId
        : firstVisibleClientId
    : data.viewer.clientId;

  const scopedAdmin = data.viewer.isAgency && data.viewer.role === "LB_ADMIN";
  const isAgencyOwner = data.viewer.isAgency && data.viewer.canViewAllClients;
  const adminAssignmentMember = data.team.find((member) => member.id === adminAssignmentMemberId);
  const navigation = data.viewer.isAgency
    ? agencyNavigation
    : [
        ...clientNavigation,
        ...agencyNavigation.filter((item) => item.id === "team"),
      ];
  const canReadSeoReviews = data.viewer.permissions.includes("reviews.read");
  const canOpenSeoProfile = data.viewer.isAgency && data.viewer.permissions.includes("profiles.manage");
  const visibleNav = navigation.filter((item) =>
    item.id !== "reviews" && item.id !== "profiles" &&
    (item.id !== "onboarding" || data.onboarding !== undefined) &&
    canAccessNavigationItem(
      item,
      data.viewer.isAgency,
      data.viewer.permissions,
      scopedAdmin,
      data.socialPlannerAvailable === true,
    ),
  );
  // SEO (the Google Business Profile) and Reviews are separate menu items,
  // side by side at the top of Growth. Client sessions have no Reviews entry
  // in their own list, so both are added here from the same permissions.
  const growthItems: NavItem[] = [
    ...(canOpenSeoProfile ? [{ id: "seo", label: "SEO", icon: <MapPin />, section: "GROWTH" } satisfies NavItem] : []),
    ...(canReadSeoReviews ? [{ id: "reviews", label: "Reviews", icon: <Star />, section: "GROWTH" } satisfies NavItem] : []),
  ];
  if (growthItems.length) {
    const growthIndex = visibleNav.findIndex((item) => item.section === "GROWTH");
    visibleNav.splice(growthIndex < 0 ? visibleNav.length : growthIndex, 0, ...growthItems);
  }
  // Hidden legacy routes remain available to roles that historically had
  // access, while agency-only routes are rejected for true client sessions.
  const accessibleSecondaryViews = agencyNavigation.filter((item) =>
    (item.id !== "onboarding" || data.onboarding !== undefined) &&
    canAccessNavigationItem(
      item,
      data.viewer.isAgency,
      data.viewer.permissions,
      scopedAdmin,
      data.socialPlannerAvailable === true,
    ),
  );
  const logoFor = (clientId: string) =>
    data.branding.find((entry) => entry.clientId === clientId)?.logoUrl ?? null;
  const scopedClient = data.clients.find(
    (client) => client.id === effectiveSelectedClientId,
  );
  const workspaceName = scopedClient?.businessName ?? data.organization.name;
  const showStudioDemo = isAgencyOwner && ["LB_OWNER", "AGENCY_OWNER", "SUPER_ADMIN"].includes(data.viewer.role)
    && "val's studio demo beauty".includes(accountSearch.trim().toLowerCase().replace(/’/g, "'"));
  const matchingAccounts = useMemo(() => {
    const query = accountSearch.trim().toLocaleLowerCase();
    return data.clients.filter((client) =>
      (client.businessName + " " + (client.industry || "")).toLocaleLowerCase().includes(query),
    );
  }, [data.clients, accountSearch]);
  const requested = requestedView as View;
  // "seo" opens the Business Profile. Links saved while Reviews lived inside
  // SEO still land on Reviews for people who can only read reviews.
  const view: View =
    requested === "seo" && (canOpenSeoProfile || canReadSeoReviews)
      ? canOpenSeoProfile ? "profiles" : "reviews"
      : visibleNav.some((item) => item.id === requested) ||
    accessibleSecondaryViews.some((item) => item.id === requested)
      ? requested
      : "dashboard";
  const isSeo = view === "profiles";
  const title = isSeo ? "SEO" :
    visibleNav.find((item) => item.id === view)?.label ??
    agencyNavigation.find((item) => item.id === view)?.label ??
    view.replaceAll("-", " ").replace(/^\w/u, (letter) => letter.toUpperCase());

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setModal("search");
      }
      if (event.key === "Escape") {
        setModal(null);
        setSelectedLeadId(null);
        setMobileNav(false);
        setSwitcherOpen(false);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  useEffect(() => {
    if (!switcherOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!switcherRef.current?.contains(event.target as Node))
        setSwitcherOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [switcherOpen]);

  useEffect(() => {
    // Read and validate the callback's workspace before normalizing the URL.
    if (!initialWorkspaceResolved) return;
    if (!data.viewer.isAgency) {
      if (selectedClientId !== data.viewer.clientId) {
        // Keep client sessions pinned even if a stale agency query is present.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setSelectedClientId(data.viewer.clientId ?? "");
      }
      return;
    }

    if (!data.viewer.canViewAllClients) {
      const nextClientId = data.clients.some(
        (client) => client.id === selectedClientId,
      )
        ? selectedClientId
        : data.clients[0]?.id ?? "";
      if (selectedClientId !== nextClientId) {
        setSelectedClientId(nextClientId);
      }
      const url = new URL(window.location.href);
      if (nextClientId) url.searchParams.set("client", nextClientId);
      else url.searchParams.delete("client");
      window.history.replaceState({}, "", url);
      return;
    }

    const url = new URL(window.location.href);
    if (selectedClientId !== "all")
      url.searchParams.set("client", selectedClientId);
    else url.searchParams.delete("client");
    window.history.replaceState({}, "", url);
  }, [
    data.clients,
    data.viewer.canViewAllClients,
    data.viewer.clientId,
    data.viewer.isAgency,
    initialWorkspaceResolved,
    selectedClientId,
  ]);

  useEffect(() => {
    window.dispatchEvent(new Event(viewChangeEvent));
    const timer = window.setTimeout(() => {
      const query = new URLSearchParams(window.location.search);
      const requestedClient = query.get("client");
      if (
        initialData.viewer.isAgency &&
        requestedClient &&
        initialData.clients.some((client) => client.id === requestedClient)
      )
        setSelectedClientId(requestedClient);
      setInitialWorkspaceResolved(true);
      // A client with setup left to do starts there, unless a link named a page.
      if (!query.has("view") && initialData.onboarding?.waitingOnClient) {
        const url = new URL(window.location.href);
        url.searchParams.set("view", "onboarding");
        window.history.replaceState({}, "", url);
        window.dispatchEvent(new Event(viewChangeEvent));
      }
      const connectionError = query.get("connection_error");
      if (connectionError) setError(connectionError);
      if (query.get("connected") === "twilio") {
        setToast(
          "Twilio connected. The customer keeps ownership and billing.",
        );
        window.setTimeout(() => setToast(""), 5000);
      } else if (query.get("connected") === "stripe") {
        setToast(
          "Stripe connected. The business keeps ownership, billing, and payouts.",
        );
        window.setTimeout(() => setToast(""), 5000);
      } else if (query.get("connected") === "square") {
        setToast(
          "Square connected. Review your settings in Payments.",
        );
        window.setTimeout(() => setToast(""), 5000);
      } else if (query.get("connected") === "google_calendar") {
        setToast(
          "Google Calendar linked. BrizBuilder appointments will sync automatically.",
        );
        window.setTimeout(() => setToast(""), 5000);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [initialData.clients, initialData.onboarding, initialData.viewer.isAgency]);

  const workspaceLeads = useMemo(
    () =>
      data.leads.filter(
        (lead) =>
          effectiveSelectedClientId === "all" ||
          lead.clientId === effectiveSelectedClientId,
      ),
    [data.leads, effectiveSelectedClientId],
  );
  const rangeCutoff = useMemo(() => {
    const days = Number(range);
    if (range === "all" || !Number.isFinite(days) || days <= 0) return null;
    return crmTimestamp(data.generatedAt) - days * 86400000;
  }, [data.generatedAt, range]);
  const filteredLeads = useMemo(() => {
    return workspaceLeads.filter(
      (lead) => !rangeCutoff || crmTimestamp(lead.createdAt) >= rangeCutoff,
    );
  }, [rangeCutoff, workspaceLeads]);
  const filteredContacts = data.contacts.filter(
    (contact) =>
      effectiveSelectedClientId === "all" ||
      contact.clientId === effectiveSelectedClientId,
  );
  const filteredCompanies = data.companies.filter(
    (company) =>
      effectiveSelectedClientId === "all" ||
      company.clientId === effectiveSelectedClientId,
  );
  const filteredWebsites = data.websites.filter(
    (website) =>
      effectiveSelectedClientId === "all" ||
      website.clientId === effectiveSelectedClientId,
  );
  const filteredCustomFields = data.customFields.filter(
    (field) =>
      effectiveSelectedClientId === "all" ||
      field.clientId === effectiveSelectedClientId,
  );
  const filteredCustomFieldValues = data.customFieldValues.filter(
    (value) =>
      effectiveSelectedClientId === "all" ||
      value.clientId === effectiveSelectedClientId,
  );
  const filteredCustomValues = data.customValues.filter(
    (value) =>
      effectiveSelectedClientId === "all" ||
      value.clientId === effectiveSelectedClientId,
  );
  const filteredFeatureFlags = data.featureFlags.filter(
    (flag) =>
      effectiveSelectedClientId === "all" ||
      flag.clientId === null ||
      flag.clientId === effectiveSelectedClientId,
  );
  const filteredTasks = data.tasks.filter(
    (task) =>
      effectiveSelectedClientId === "all" ||
      task.clientId === effectiveSelectedClientId,
  );
  const appointmentsForView = view === "calendar" && data.squareAppointments?.length
    ? data.appointments.concat(data.squareAppointments).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
    : data.appointments;
  const filteredAppointments = appointmentsForView.filter(
    (appointment) =>
      effectiveSelectedClientId === "all" ||
      appointment.clientId === effectiveSelectedClientId,
  );
  // Money counts every booking. The list above leaves Square's out everywhere
  // but the calendar, because they cannot be edited here.
  const allBookings = data.appointments.concat(data.squareAppointments ?? []);
  const canEditAppointments = data.viewer.permissions.includes("appointments.write");
  const filteredPhoneCalls = data.phoneCalls.filter(
    (call) =>
      (effectiveSelectedClientId === "all" ||
        call.clientId === effectiveSelectedClientId) &&
      (!rangeCutoff || crmTimestamp(call.startedAt) >= rangeCutoff),
  );
  const filteredCalls = data.calls.filter(
    (call) =>
      (effectiveSelectedClientId === "all" ||
        call.clientId === effectiveSelectedClientId) &&
      (!rangeCutoff || crmTimestamp(call.startedAt) >= rangeCutoff),
  );
  const missedCallsNeedingFollowUp = filteredCalls.filter((call) =>
    callNeedsFollowUp(call, data.calls),
  );
  // Ad spend follows the same client and date filters as everything else on the
  // dashboard, so a cost-per-lead figure is always spend and leads measured
  // over the same window rather than a month-to-date total beside a week of
  // leads.
  const filteredMetaAdInsights = data.metaAdInsights.filter(
    (insight) =>
      (effectiveSelectedClientId === "all" ||
        insight.clientId === effectiveSelectedClientId) &&
      (!rangeCutoff || crmTimestamp(insight.date) >= rangeCutoff),
  );
  const filteredClients = data.clients.filter(
    (client) =>
      effectiveSelectedClientId === "all" ||
      client.id === effectiveSelectedClientId,
  );
  const filteredProviderConnections = data.providerConnections.filter(
    (connection) =>
      effectiveSelectedClientId === "all" ||
      connection.clientId === effectiveSelectedClientId,
  );
  const selectedLead =
    data.leads.find((lead) => lead.id === selectedLeadId) ?? null;

  async function refresh() {
    const response = await fetch("/api/crm", { cache: "no-store" });
    const body = (await response.json()) as {
      data?: CrmBootstrap;
      error?: string;
    };
    if (!response.ok || !body.data)
      throw new Error(body.error ?? "Could not refresh the workspace.");
    setData(body.data);
  }

  async function mutate(
    input: Record<string, unknown>,
    success: string,
  ): Promise<unknown> {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/crm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const body = (await response.json()) as {
        error?: string;
        result?: unknown;
      };
      if (!response.ok)
        throw new Error(body.error ?? "The change could not be saved.");
      await refresh();
      setToast(success);
      window.setTimeout(() => setToast(""), 3200);
      // A saved change can still carry a warning — an ad platform refusing a
      // conversion, for instance. The save succeeded, so this is shown for
      // attention rather than raised as a failure.
      const warning =
        body.result &&
        typeof body.result === "object" &&
        typeof (body.result as { warning?: unknown }).warning === "string"
          ? (body.result as { warning: string }).warning
          : "";
      if (warning) setError(warning);
      return body.result;
    } catch (caught) {
      try {
        await refresh();
      } catch {
        // Keep the original mutation error. A failed provider request may still
        // have created an audit or failed-delivery record worth refreshing.
      }
      const message =
        caught instanceof Error
          ? caught.message
          : "The change could not be saved.";
      setError(message);
      throw caught;
    } finally {
      setBusy(false);
    }
  }

  // Applied immediately; the saved preference only decides the next sign-in,
  // so a failed save keeps the chosen theme for this session and says so.
  async function chooseTheme(next: CrmTheme) {
    if (next === theme) return;
    setTheme(next);
    try {
      const response = await fetch("/api/crm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_theme", theme: next }),
      });
      if (!response.ok) throw new Error();
    } catch {
      setError("Your theme could not be saved. It will reset next time you sign in.");
    }
  }

  // Same contract as chooseTheme: shown immediately, saved for next sign-in.
  async function chooseBackdrop(next: CrmBackdrop) {
    if (next === backdrop) return;
    setBackdrop(next);
    try {
      const response = await fetch("/api/crm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_backdrop", backdrop: next }),
      });
      if (!response.ok) throw new Error();
    } catch {
      setError("Your background could not be saved. It will reset next time you sign in.");
    }
  }

  async function chooseBackdropBlur(next: CrmBackdropBlur) {
    if (next === backdropBlur) return;
    setBackdropBlur(next);
    try {
      const response = await fetch("/api/crm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_backdrop_blur", blur: next }),
      });
      if (!response.ok) throw new Error();
    } catch {
      setError("Your blur setting could not be saved. It will reset next time you sign in.");
    }
  }

  async function changeOwnPassword() {
    if (data.demoData) return setError("Password changes are disabled in the demo.");
    const password = window.prompt(
      "Choose a new password for your own account (at least 12 characters):",
    );
    if (!password) return;
    try {
      await mutate({ action: "change_own_password", password }, "Password changed.");
    } catch {
      // mutate surfaces the error banner already.
    }
  }

  function navigate(next: View) {
    const url = new URL(window.location.href);
    url.searchParams.set("view", next);
    window.history.replaceState({}, "", url);
    window.dispatchEvent(new Event(viewChangeEvent));
    setMobileNav(false);
  }

  function openConnections(clientId: string) {
    setSelectedClientId(clientId);
    const url = new URL(window.location.href);
    url.searchParams.set("view", "connections");
    url.searchParams.set("client", clientId);
    window.history.replaceState({}, "", url);
    window.dispatchEvent(new Event(viewChangeEvent));
    setMobileNav(false);
  }

  function openGoogleProfiles(clientId: string) {
    setSelectedClientId(clientId);
    const url = new URL(window.location.href);
    url.searchParams.set("view", "profiles");
    url.searchParams.set("client", clientId);
    window.history.replaceState({}, "", url);
    window.dispatchEvent(new Event(viewChangeEvent));
    setMobileNav(false);
  }

  function openAiConnector(clientId: string) {
    setSelectedClientId(clientId);
    const url = new URL(window.location.href);
    url.searchParams.set("view", "ai");
    url.searchParams.set("client", clientId);
    window.history.replaceState({}, "", url);
    window.dispatchEvent(new Event(viewChangeEvent));
    setMobileNav(false);
  }

  function openLead(lead: CrmLead) {
    setSelectedLeadId(lead.id);
  }

  const searchResults = useMemo(() => {
    if (!search.trim()) return [];
    const needle = search.toLowerCase();
    return [
      ...data.leads
        .filter((lead) =>
          `${lead.firstName} ${lead.lastName} ${lead.phone ?? ""} ${lead.serviceRequested}`
            .toLowerCase()
            .includes(needle),
        )
        .slice(0, 6)
        .map((lead) => ({
          id: lead.id,
          type: "Lead",
          title: `${lead.firstName} ${lead.lastName}`,
          detail: lead.serviceRequested,
          lead,
        })),
      ...data.contacts
        .filter((contact) =>
          `${contact.firstName} ${contact.lastName} ${contact.phone ?? ""} ${contact.email ?? ""}`
            .toLowerCase()
            .includes(needle),
        )
        .slice(0, 4)
        .map((contact) => ({
          id: contact.id,
          type: "Contact",
          title: `${contact.firstName} ${contact.lastName}`,
          detail: contact.phone ?? contact.email ?? "No contact method",
          lead: null,
        })),
      ...data.companies
        .filter((company) =>
          `${company.name} ${company.industry ?? ""}`
            .toLowerCase()
            .includes(needle),
        )
        .slice(0, 4)
        .map((company) => ({
          id: company.id,
          type: "Company",
          title: company.name,
          detail: company.industry ?? "Company",
          lead: null,
        })),
      ...data.clients
        .filter((client) => client.businessName.toLowerCase().includes(needle))
        .slice(0, 3)
        .map((client) => ({
          id: client.id,
          type: "Client",
          title: client.businessName,
          detail: client.industry,
          lead: null,
        })),
    ];
  }, [search, data]);

  const openTaskCount = filteredTasks.filter(
    (task) => !["COMPLETED", "CANCELED"].includes(task.status),
  ).length;
  const dashboardNotificationCount =
    filteredLeads.filter((lead) => lead.status === "NEW").length +
    openTaskCount;
  const topbarDetail =
    view === "leads"
      ? `${filteredLeads.length} ${filteredLeads.length === 1 ? "lead" : "leads"}`
       : view === "pipeline"
         ? `${workspaceLeads.length} ${workspaceLeads.length === 1 ? "lead" : "leads"}`
       : view === "calls"
         ? `${filteredCalls.length} ${filteredCalls.length === 1 ? "call" : "calls"}`
      : view === "contacts"
        ? `${filteredContacts.length} ${filteredContacts.length === 1 ? "contact" : "contacts"}`
        : view === "companies"
          ? `${filteredCompanies.length} ${filteredCompanies.length === 1 ? "company" : "companies"}`
          : view === "calendar"
            ? `${filteredAppointments.length} ${filteredAppointments.length === 1 ? "appointment" : "appointments"}`
            : view === "tasks"
              ? `${openTaskCount} open`
              : view === "clients"
                ? `${data.clients.length} ${data.clients.length === 1 ? "sub-account" : "sub-accounts"}`
                : view === "team"
                  ? `${data.team.length} ${data.team.length === 1 ? "team member" : "team members"}`
                  : null;
  const showRangeFilter = ["dashboard", "leads", "calls", "ads"].includes(
    view,
  );
  // Glass brings its own accent unless the tenant chose a brand colour.
  const shellBranding =
    theme === "glass" && branding.primaryColor === DEFAULT_BRANDING.primaryColor
      ? { ...branding, primaryColor: GLASS_ACCENT }
      : branding;

  return (
    // Brand tokens remain inline so each tenant's identity wins over the
    // shared light component system without duplicating per-view rules.
    <div
      id="crm-app"
      onClickCapture={data.demoData ? event => {
        const link = (event.target as Element).closest("a");
        if (link && !link.hasAttribute("data-exit-demo") && !link.href.startsWith("blob:")) {
          event.preventDefault();
          setError("External links and integrations are disabled in the demo.");
        }
      } : undefined}
      className={`crm-shell crm-design-system crm-shell-view-${view}`}
      data-ui="light"
      data-theme={theme === "glass" ? "glass" : undefined}
      data-backdrop-blur={theme === "glass" && backdropBlur !== "none" ? backdropBlur : undefined}
      style={
        {
          ...brandingCssVariables(shellBranding),
          // Glass panels take their smoke from the chosen backdrop.
          ...(theme === "glass" ? { "--glass-tint": backdropTint(backdrop) } : {}),
        } as React.CSSProperties
      }
    >
      {theme === "glass" ? <GlassBackdrop variant={backdrop} /> : null}
      <aside className={`crm-sidebar ${mobileNav ? "crm-sidebar-open" : ""}`}>
        <div className="crm-brand">
          <button
            type="button"
            className="crm-brand-home"
            onClick={() => navigate("dashboard")}
            aria-label={`Open ${branding.appName} dashboard`}
          >
            <BrandLogo
              className="crm-brand-logo"
              size={126}
              tone="light"
              decorative
              priority
              logoUrl={branding.logoUrl}
              brandName={branding.businessName}
            />
          </button>
          <button
            type="button"
            className="crm-sidebar-close"
            onClick={() => setMobileNav(false)}
            aria-label="Close navigation"
          >
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="crm-org-switcher" ref={switcherRef}>
          {data.demoData ? (
            <button type="button" className="crm-org-card crm-org-card-button" onClick={() => window.location.assign("/dashboard")}>
              <BusinessMark name={workspaceName} logoUrl={null} />
              <div><strong>{workspaceName}</strong><small>Exit demo</small></div>
              <LogOut size={16} />
            </button>
          ) : data.viewer.isAgency ? (
            <>
              <button
                type="button"
                className="crm-org-card crm-org-card-button"
                aria-haspopup="dialog"
                aria-controls="crm-account-picker"
                aria-expanded={switcherOpen}
                onClick={() => { setAccountSearch(""); setSwitcherOpen((open) => !open); }}
              >
                <BusinessMark name={workspaceName} logoUrl={scopedClient ? logoFor(scopedClient.id) : null} />
                <div>
                  <strong>{workspaceName}</strong>
                  <small>
                    {scopedClient ? "Switch sub-account" : "Agency workspace"}
                  </small>
                </div>
                <b aria-hidden="true">⌄</b>
              </button>
              {switcherOpen ? (
                <div className="crm-org-menu crm-account-picker" id="crm-account-picker" role="dialog" aria-label="Switch sub-account"
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      event.stopPropagation();
                      setSwitcherOpen(false);
                      switcherRef.current?.querySelector<HTMLButtonElement>(".crm-org-card-button")?.focus();
                    }
                    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                      const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(".crm-account-option"));
                      if (!options.length) return;
                      event.preventDefault();
                      const index = options.indexOf(document.activeElement as HTMLButtonElement);
                      options[(index + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length]?.focus();
                    }
                  }}
                  onBlur={(event) => {
                    if (event.relatedTarget && !switcherRef.current?.contains(event.relatedTarget as Node)) setSwitcherOpen(false);
                  }}
                >
                  <div className="crm-account-picker-heading"><strong>Switch sub-account</strong><span>{data.clients.length}</span></div>
                  <label className="crm-account-search">
                    <Search size={16} aria-hidden="true" />
                    <input autoFocus type="search" placeholder="Search accounts?" aria-label="Search sub-accounts" value={accountSearch} onChange={(event) => setAccountSearch(event.target.value)} />
                  </label>
                  {data.viewer.canViewAllClients ? (
                    <button type="button" className="crm-account-option crm-account-all" aria-pressed={selectedClientId === "all"}
                      onClick={() => { setSelectedClientId("all"); setSwitcherOpen(false); switcherRef.current?.querySelector<HTMLButtonElement>(".crm-org-card-button")?.focus(); }}>
                      <span className="crm-account-avatar"><Building2 size={18} /></span>
                      <span className="crm-account-copy"><strong>All sub-accounts</strong><small>Agency overview</small></span>
                      {selectedClientId === "all" ? <Check className="crm-account-check" size={17} aria-hidden="true" /> : null}
                    </button>
                  ) : null}
                  <div className="crm-account-results">
                    {showStudioDemo && (
                      <button type="button" className="crm-account-option" onClick={() => window.location.assign("/dashboard/demo")}>
                        <span className="crm-account-avatar"><Sparkles size={17} aria-hidden="true" /></span>
                        <span className="crm-account-copy"><strong>Val&apos;s Studio</strong><small>Demo &middot; Sample data only</small></span>
                      </button>
                    )}
                    {matchingAccounts.map((client) => (
                      <button key={client.id} type="button" className="crm-account-option" aria-pressed={selectedClientId === client.id}
                        onClick={() => { setSelectedClientId(client.id); setSwitcherOpen(false); switcherRef.current?.querySelector<HTMLButtonElement>(".crm-org-card-button")?.focus(); }}>
                        <BusinessMark name={client.businessName} logoUrl={logoFor(client.id)} className="crm-account-avatar" />
                        <span className="crm-account-copy"><strong>{client.businessName}</strong><small>{client.industry || "Sub-account"}</small></span>
                        {selectedClientId === client.id ? <Check className="crm-account-check" size={17} aria-hidden="true" /> : null}
                      </button>
                    ))}
                    {!data.clients.length ? <p>Add your first account from Sub-accounts.</p> : !matchingAccounts.length && !showStudioDemo ? <p role="status">No accounts match ?{accountSearch}?.</p> : null}
                  </div>
                </div>
              ) : null}
            </>
          ) : (
            <div className="crm-org-card">
              <BusinessMark name={workspaceName} logoUrl={scopedClient ? logoFor(scopedClient.id) : null} />
              <div>
                <strong>{workspaceName}</strong>
                <small>Client workspace</small>
              </div>
            </div>
          )}
        </div>
        <nav className="crm-primary-nav input" aria-label="Main navigation">
          {visibleNav.map((item, index) => (
            <div className="crm-nav-item" key={item.id}>
              {item.section &&
              (index === 0 ||
                visibleNav[index - 1]?.section !== item.section) ? (
                <p className="crm-nav-section">{item.section}</p>
              ) : null}
              <button
                className={
                  (view === item.id || (item.id === "seo" && isSeo))
                    ? "value active"
                    : "value"
                }
                onClick={() => navigate(item.id)}
                aria-current={
                  (view === item.id || (item.id === "seo" && isSeo))
                    ? "page"
                    : undefined
                }
              >
                <i aria-hidden="true">{item.icon}</i>
                <span>{item.label}</span>
                {item.id === "leads" && (
                  <em>
                    {
                      filteredLeads.filter((lead) => lead.status === "NEW")
                        .length
                    }
                  </em>
                )}
                {item.id === "calls" && missedCallsNeedingFollowUp.length > 0 ? (
                  <em>{missedCallsNeedingFollowUp.length}</em>
                ) : null}
                {item.id === "tasks" && (
                  <em>
                    {
                      filteredTasks.filter(
                        (task) =>
                          !["COMPLETED", "CANCELED"].includes(task.status),
                      ).length
                    }
                  </em>
                )}
                {item.preview && <em className="crm-nav-preview">Preview</em>}
                {item.comingSoon && <em className="crm-nav-preview">Coming soon</em>}
              </button>
            </div>
          ))}
        </nav>
        <div className="crm-sidebar-foot">
          <div className="crm-theme-switch" role="radiogroup" aria-label="Theme">
            {CRM_PICKER_THEMES.map((option) => (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={(theme === "glass" ? "glass" : "classic") === option.id}
                onClick={() => void chooseTheme(option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
          <div className="crm-user-summary">
            <span className="crm-avatar">{initials(data.viewer.name)}</span>
            <p>
              <strong>{data.viewer.name}</strong>
              <small>{roleLabel(data.viewer.role)}</small>
            </p>
          </div>
          <div className="crm-sidebar-foot-actions">
            <button
              type="button"
              onClick={() => void changeOwnPassword()}
              aria-label="Change password"
              title="Change password"
            >
              <KeyRound aria-hidden="true" />
            </button>
            {/* POST so a prefetch or stray link can never sign someone out. */}
            {!data.demoData && <form method="post" action={signOutPath}>
              <button type="submit" aria-label="Sign out" title="Sign out">
                <LogOut aria-hidden="true" />
              </button>
            </form>}
          </div>
        </div>
      </aside>
      {mobileNav ? (
        <button
          className="crm-nav-scrim"
          onClick={() => setMobileNav(false)}
          aria-label="Close navigation"
        />
      ) : null}

      <main className={`crm-main crm-main-dashboard crm-main-${view}`}>
        {data.demoData && <div className="crm-demo-strip" style={{display:"flex",alignItems:"center",gap:10,padding:"7px 14px",background:"#e9edff",color:"#273c80",fontSize:12,borderRadius:8,marginBottom:8}}>
          <strong>Demo</strong><span style={{flex:1}}>Simulated actions only. Refresh to reset.</span>
          <a href="/dashboard" data-exit-demo="" style={{color:"inherit",fontWeight:600}}>Exit demo</a>
        </div>}
        <header className={`crm-topbar crm-topbar-${view}`}>
          <div className="crm-topbar-title">
            <button
              onClick={() => setMobileNav(true)}
              aria-label="Open navigation"
            >
              <Menu aria-hidden="true" />
            </button>
            <div>
              <h1>{title}</h1>
              <span>{topbarDetail ?? workspaceName}</span>
            </div>
          </div>
          <div className="crm-topbar-filters crm-topbar-actions">
            {showRangeFilter ? (
              <select
                value={range}
                onChange={(event) => setRange(event.target.value)}
                aria-label="Filter by date range"
              >
                <option value="7">Last 7 days</option>
                <option value="30">Last 30 days</option>
                <option value="90">Last 90 days</option>
                <option value="all">All time</option>
              </select>
            ) : null}
            {view === "contacts" &&
            data.viewer.permissions.includes("contacts.import") ? (
              <button
                type="button"
                className="crm-topbar-action"
                onClick={() => setModal("contact-import")}
              >
                Import
              </button>
            ) : null}
            {["dashboard", "leads", "pipeline"].includes(view) ? (
              <button
                type="button"
                className={`crm-topbar-action crm-topbar-action-primary${
                  view === "dashboard" ? " button" : ""
                }`}
                onClick={() => setModal("lead")}
              >
                {view === "dashboard" ? (
                  <>
                    <span className="blob1" aria-hidden="true" />
                    <span className="inner">
                      <Plus aria-hidden="true" />
                      <span>Add lead</span>
                    </span>
                  </>
                ) : (
                  <>
                    <Plus aria-hidden="true" />
                    <span>Add lead</span>
                  </>
                )}
              </button>
            ) : null}
            {view === "contacts" ? (
              <button
                type="button"
                className="crm-topbar-action crm-topbar-action-primary"
                onClick={() => setModal("contact")}
              >
                <Plus aria-hidden="true" />
                <span>Add contact</span>
              </button>
            ) : null}
            {view === "companies" ? (
              <button
                type="button"
                className="crm-topbar-action crm-topbar-action-primary"
                onClick={() => setModal("company")}
              >
                <Plus aria-hidden="true" />
                <span>Add company</span>
              </button>
            ) : null}
            {view === "calendar" && canEditAppointments ? (
              <button
                type="button"
                className="crm-topbar-action crm-topbar-action-primary"
                onClick={() => setModal("appointment")}
              >
                <Plus aria-hidden="true" />
                <span>New appointment</span>
              </button>
            ) : null}
            {view === "tasks" ? (
              <button
                type="button"
                className="crm-topbar-action crm-topbar-action-primary"
                onClick={() => setModal("task")}
              >
                <Plus aria-hidden="true" />
                <span>New task</span>
              </button>
            ) : null}
            {view === "clients" && isAgencyOwner ? (
              <button
                type="button"
                className="crm-topbar-action crm-topbar-action-primary"
                onClick={() => setModal("client")}
              >
                <Plus aria-hidden="true" />
                <span>Add sub-account</span>
              </button>
            ) : null}
            {view === "team" &&
            data.viewer.permissions.includes("team.manage") ? (
              <button
                type="button"
                className="crm-topbar-action crm-topbar-action-primary"
                onClick={() => setModal("invite")}
              >
                <Plus aria-hidden="true" />
                <span>Invite</span>
              </button>
            ) : null}
            {["phone-system", "automations", "payments", "ai"].includes(view) &&
            visibleNav.some((item) => item.id === "connections") ? (
              <button
                type="button"
                className="crm-topbar-action"
                onClick={() => navigate("connections")}
              >
                Connections
              </button>
            ) : null}
            {view === "reviews" && canOpenSeoProfile ? (
              <button
                type="button"
                className="crm-topbar-action"
                onClick={() => navigate("profiles")}
              >
                Google Profiles
              </button>
            ) : null}
            <button
              className="crm-command-button"
              type="button"
              onClick={() => setModal("search")}
              aria-label="Search workspace"
            >
              <Search aria-hidden="true" />
              <span>Search...</span>
              <kbd>Ctrl K</kbd>
            </button>
            {view === "dashboard" ? (
              <>
                <button
                  type="button"
                  className={`crm-topbar-icon-button${
                    dashboardNotificationCount ? " has-alert" : ""
                  }`}
                  onClick={() => navigate("tasks")}
                  aria-label="Open notifications"
                >
                  <Bell aria-hidden="true" />
                  {dashboardNotificationCount ? (
                    <span>
                      {dashboardNotificationCount > 9
                        ? "9+"
                        : dashboardNotificationCount}
                    </span>
                  ) : null}
                </button>
                <button
                  type="button"
                  className="crm-topbar-icon-button"
                  onClick={() => navigate("settings")}
                  aria-label="Open account settings"
                  title={data.viewer.name}
                >
                  <CircleUserRound aria-hidden="true" />
                </button>
              </>
            ) : null}
          </div>
        </header>
        <div className="crm-mobile-filterbar">
          {data.viewer.isAgency ? (
            <select
              value={selectedClientId}
              onChange={(event) => setSelectedClientId(event.target.value)}
              aria-label="Filter workspace by client"
            >
              <option value="all">All clients</option>
              {data.clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.businessName}
                </option>
              ))}
            </select>
          ) : null}
          {showRangeFilter ? (
            <select
              value={range}
              onChange={(event) => setRange(event.target.value)}
              aria-label="Filter by date range"
            >
              <option value="7">7 days</option>
              <option value="30">30 days</option>
              <option value="90">90 days</option>
              <option value="all">All time</option>
            </select>
          ) : null}
        </div>
        {/*
          Client users have no Settings tab, so the alert opt-in lives on the
          dashboard where they will actually meet it. Agency viewers are
          excluded: alerts are registered against a single tenant, and the
          subscribe endpoint refuses an account that spans several.
        */}
        {view === "dashboard" && !data.viewer.isAgency && (
          // Wrapped in the same width/padding container the views use, so the
          // card lines up with the dashboard content instead of sitting flush
          // against the edges of crm-main.
          <div className="crm-view crm-push-optin-shell">
            <PushOptIn
              configured={data.pushRuntime.configured}
              vapidPublicKey={data.pushRuntime.vapidPublicKey}
              initialDeviceCount={data.pushRuntime.subscribedDevices}
            />
          </div>
        )}
        {view === "dashboard" && (
          <DashboardView
            leads={filteredLeads}
            pipelineLeads={workspaceLeads}
            appointments={filteredAppointments}
            tasks={filteredTasks}
            clients={filteredClients}
            phoneCalls={filteredPhoneCalls}
            providerConnections={filteredProviderConnections}
            metaAdInsights={filteredMetaAdInsights}
            stages={data.stages}
            range={range}
            generatedAt={data.generatedAt}
            onOpenLead={openLead}
            onNavigate={navigate}
          />
        )}
        {view === "leads" && (
          <LeadsView
            leads={filteredLeads}
            onOpenLead={openLead}
            onAddLead={() => setModal("lead")}
            mutate={mutate}
            onShowPipeline={() => navigate("pipeline")}
          />
        )}
        {view === "pipeline" && (
          <PipelineView
            leads={workspaceLeads}
            stages={data.stages}
            mutate={mutate}
            onOpenLead={openLead}
            onShowList={() => navigate("leads")}
          />
        )}
        {view === "calls" && (
          <CallsView
            calls={filteredCalls}
            allCalls={data.calls}
            leads={data.leads}
            clients={data.clients}
            phoneNumbers={data.phoneNumbers}
            mutate={mutate}
            onOpenLead={openLead}
          />
        )}
        {view === "contacts" && (
          <FoundationContactsView
            contacts={filteredContacts}
            clients={data.clients}
            leads={workspaceLeads}
            onOpenLead={openLead}
            calls={data.calls}
            onAddContact={() => setModal("contact")}
          />
        )}
        {view === "companies" && (
          <CompaniesView
            companies={filteredCompanies}
            clients={data.clients}
            contacts={filteredContacts}
            mutate={mutate}
            onAddCompany={() => setModal("company")}
          />
        )}
        {view === "calendar" && (
          <CalendarView
            leads={data.leads}
            onOpenLead={openLead}
            appointments={filteredAppointments}
            mutate={mutate}
            onAddAppointment={() => setModal("appointment")}
            canEditAppointments={canEditAppointments}
            selectedClientId={
              effectiveSelectedClientId === "all"
                ? null
                : effectiveSelectedClientId
            }
            clients={data.clients}
            googleCalendarConnections={data.providerConnections.filter(
              (connection) => connection.provider === "google_calendar",
            )}
            googleCalendarConfigured={
              data.googleProfileRuntime.configured
            }
            canConnectGoogleCalendar={data.viewer.permissions.includes(
              "calendar.connect",
            )}
          />
        )}
        {view === "tasks" && (
          <TasksView
            tasks={filteredTasks}
            clients={data.clients}
            mutate={mutate}
          />
        )}
        {view === "clients" && data.viewer.isAgency && (
          <ClientsView
            clients={data.clients}
            leads={data.leads}
            onOpen={(id) => { setSelectedClientId(id); navigate("dashboard"); }}
            onDeleted={() => setSelectedClientId("all")}
            mutate={mutate}
            canDelete={data.viewer.permissions.includes("clients.delete")}
            adminEmail={data.viewer.email}
            branding={data.branding}
            onEdit={
              // Only roles that can edit businesses get the card's Settings
              // button; the server enforces the same permission on save.
              data.viewer.permissions.includes("clients.manage")
                ? (clientId) => {
                    setSettingsBusinessId(clientId);
                    navigate("settings");
                  }
                : undefined
            }
          />
        )}
        {view === "reports" && (
          <ReportsView
            leads={workspaceLeads}
            demo={data.demoData}
            clients={filteredClients}
            metaAdInsights={data.metaAdInsights.filter((insight) => effectiveSelectedClientId === "all" || insight.clientId === effectiveSelectedClientId)}
            appointments={allBookings.filter(item => effectiveSelectedClientId === "all" || item.clientId === effectiveSelectedClientId)}
            generatedAt={data.generatedAt}
            websiteDays={data.websiteDays}
            spendEntries={data.adSpendEntries}
            sharing={data.metaBookingSharing.some(item => item.enabled && (effectiveSelectedClientId === "all" || item.clientId === effectiveSelectedClientId))}
            squareLinked={data.squareConnections.some(item => item.status === "connected" && item.clientId && (effectiveSelectedClientId === "all" || item.clientId === effectiveSelectedClientId))}
            canReadPayments={data.viewer.permissions.includes("payments.manage")}
            openLead={setSelectedLeadId}
            openPayments={() => navigate("payments")}
            phoneCalls={data.phoneCalls.filter((call) => effectiveSelectedClientId === "all" || call.clientId === effectiveSelectedClientId)}
            selectedClientId={effectiveSelectedClientId ?? "all"}
            organizationName={data.organization.name}
          />
        )}
        {view === "ads" && (
          <AdsView
            leads={filteredLeads}
            appointments={allBookings.filter((item) => effectiveSelectedClientId === "all" || item.clientId === effectiveSelectedClientId)}
            attributionLeads={workspaceLeads}
            attributionInsights={data.metaAdInsights.filter(row => effectiveSelectedClientId === "all" || row.clientId === effectiveSelectedClientId)}
            generatedAt={data.generatedAt}
            metaAdInsights={filteredMetaAdInsights}
            providerConnections={filteredProviderConnections}
            metaAdsBackfills={data.metaAdsBackfills}
            clients={filteredClients}
            selectedClientId={effectiveSelectedClientId ?? "all"}
            range={range}
            onOpenLead={(lead) => setSelectedLeadId(lead.id)}
            onOpenConnections={() => navigate("connections")}
            websiteDays={data.websiteDays.filter((day) => effectiveSelectedClientId === "all" || day.clientId === effectiveSelectedClientId)}
            adSpendEntries={data.adSpendEntries.filter((entry) => effectiveSelectedClientId === "all" || entry.clientId === effectiveSelectedClientId)}
            metaBookingSharing={data.metaBookingSharing}
            canManage={data.viewer.permissions.includes("websites.manage")}
            mutate={mutate}
            onOpenWebsites={() => navigate("websites")}
          />
        )}
        {view === "websites" && (
          <WebsitesView
            websites={filteredWebsites}
            clients={data.clients}
            leads={filteredLeads}
            connections={data.providerConnections}
            mutate={mutate}
            canManage={data.viewer.permissions.includes("websites.manage")}
          />
        )}
        {view === "profiles" && (
          <GoogleProfilesView
            clients={data.clients}
            profiles={data.googleProfiles}
            selectedClientId={effectiveSelectedClientId ?? ""}
            mutate={mutate}
            runtime={data.googleProfileRuntime}
            canManage={data.viewer.permissions.includes("profiles.manage")}
            canConnect={data.viewer.permissions.includes("profiles.connect")}
            canReadReviews={canReadSeoReviews}
          />
        )}
        {view === "reviews" && (
          <ReviewsView
            clients={data.clients}
            contacts={data.contacts}
            phoneConfigs={data.phoneConfigs}
            googleProfiles={data.googleProfiles}
            reviewRequests={data.reviewRequests}
            reviewSettings={data.reviewSettings}
            connections={data.providerConnections}
            selectedClientId={effectiveSelectedClientId ?? ""}
            mutate={mutate}
            canReply={data.viewer.permissions.includes("reviews.reply")}
            canRequest={data.viewer.permissions.includes("reviews.request")}
            canManage={data.viewer.permissions.includes(
              "reviews.settings.manage",
            )}
            canManageGoogle={data.viewer.permissions.includes(
              "profiles.manage",
            )}
            canManageConnections={data.viewer.permissions.includes(
              "phone_system.manage",
            )}
            onOpenGoogleProfiles={openGoogleProfiles}
            onOpenConnections={openConnections}
          />
        )}
        {view === "social" && (
          <SocialView
            clients={data.clients}
            selectedClientId={effectiveSelectedClientId}
            isAgency={data.viewer.isAgency}
            canReview={data.viewer.permissions.includes("social.review")}
            onSelectClient={setSelectedClientId}
          />
        )}
        {view === "payments" && (scopedAdmin ? (
          <div className="crm-view">
            <EmptyState title="Payments" description="The agency owner manages payment accounts and invoices. You can view connection status for your assigned businesses." action={
              <button type="button" className="crm-button-secondary" onClick={() => navigate("connections")}>View connections</button>
            } />
          </div>
        ) : (
          <PaymentsView
            clients={data.clients}
            connections={data.providerConnections}
            selectedClientId={effectiveSelectedClientId ?? ""}
            viewerRole={data.viewer.role}
            isAgency={data.viewer.isAgency}
            organizationName={data.organization.name}
            leads={data.leads}
            appointments={allBookings}
            mutate={mutate}
          />
        ))}
        {view === "connections" && (
          <ConnectionsView
            clients={data.clients}
            connections={data.providerConnections}
            metaAdsBackfills={data.metaAdsBackfills}
            metaBookingSharing={data.metaBookingSharing}
            aiAuthorizations={data.aiAuthorizations}
            selectedClientId={effectiveSelectedClientId ?? ""}
            mutate={mutate}
            canReadSharedBilling={data.viewer.permissions.includes(
              "billing.read_shared",
            )}
            onOpenAiConnector={openAiConnector}
            onViewCalls={() => navigate("calls")}
            squareConnections={data.squareConnections}
            squareSandbox={data.squareMode === "sandbox"}
            googleProfiles={data.googleProfiles}
            googleAccess={{
              configured: data.googleProfileRuntime.configured,
              connectCalendar: data.viewer.permissions.includes("calendar.connect"),
              // Clients link theirs from Onboarding, which can also pick a location.
              connectProfile: data.viewer.isAgency && data.viewer.permissions.includes("profiles.connect"),
              manageProfile: accessibleSecondaryViews.some((item) => item.id === "profiles"),
            }}
            onOpenView={(next) => navigate(next)}
          />
        )}
        {view === "onboarding" && (
          <OnboardingView
            clients={data.clients}
            team={data.team}
            selectedClientId={effectiveSelectedClientId ?? ""}
            businessName={workspaceName}
            organizationName={data.organization.name}
            canInvite={data.viewer.permissions.includes("team.manage")}
            onInvite={() => setModal("invite")}
            logoFor={logoFor}
          />
        )}
        {view === "phone-system" && (
          <PhoneSystemView
            clients={data.clients}
            configs={data.phoneConfigs}
            connections={data.providerConnections}
            selectedClientId={effectiveSelectedClientId ?? ""}
            mutate={mutate}
            canManage={data.viewer.permissions.includes("phone_system.manage")}
            onOpenConnections={openConnections}
          />
        )}
        {view === "conversations" && (
          <ConversationsView
            clients={data.clients}
            contacts={filteredContacts}
            connections={data.providerConnections}
            conversations={data.conversations}
            messages={data.messages}
            calls={data.phoneCalls}
            selectedClientId={effectiveSelectedClientId ?? ""}
            mutate={mutate}
          />
        )}
        {view === "automations" && (
          <VisualAutomationsView
            clients={data.clients}
            connections={data.providerConnections}
            workflows={data.workflows}
            runs={data.workflowRuns}
            stages={data.stages}
            selectedClientId={effectiveSelectedClientId ?? ""}
            mutate={mutate}
            onOpenConnections={openConnections}
          />
        )}
        {view === "ai" && (scopedAdmin ? (
          <div className="crm-view">
            <EmptyState title="AI Connector" description="The agency owner manages which AI apps can access workspace data." />
          </div>
        ) : (
            <AiConnectorView
              clients={data.clients}
              authorizations={data.aiAuthorizations}
              activities={data.aiActivities}
              runtime={data.aiConnectorRuntime}
              selectedClientId={effectiveSelectedClientId ?? ""}
              mutate={mutate}
              canManage={data.viewer.permissions.includes(
                "ai_connector.manage",
              )}
            />
        ))}
        {futureModules.includes(view as FutureModule) && (
          <FutureModuleView module={view as FutureModule} />
        )}
        {view === "custom-data" && (
          data.viewer.permissions.includes("custom_data.manage") ? (
            <CustomDataView
              clients={data.clients}
              contacts={filteredContacts}
              companies={filteredCompanies}
              leads={filteredLeads}
              fields={filteredCustomFields}
              fieldValues={filteredCustomFieldValues}
              customValues={filteredCustomValues}
              featureFlags={filteredFeatureFlags}
              mutate={mutate}
              onAddField={() => setModal("custom-field")}
              onAddValue={() => setModal("custom-value")}
            />
          ) : (
            <div className="crm-view">
              <EmptyState title="Custom data" description="The agency owner manages custom fields and reusable values." />
            </div>
          )
        )}
        {view === "audit" && data.viewer.permissions.includes("audit.read") && (
          <AuditLogView logs={data.auditLogs} />
        )}
        {view === "team" && (
          <TeamView
            team={data.team}
            clients={data.clients}
            canManage={data.viewer.permissions.includes("team.manage")}
            onEditAdmin={isAgencyOwner ? setAdminAssignmentMemberId : undefined}
            onInvite={() => setModal("invite")}
            mutate={mutate}
          />
        )}
        {view === "settings" && data.viewer.permissions.includes("clients.manage") && (
          <SettingsView
            organizationName={data.organization.name}
            viewer={data.viewer}
            clients={data.clients}
            branding={data.branding}
            mutate={mutate}
            tenantRootDomain={data.pwaRuntime.tenantRootDomain}
            appearance={{
              theme,
              onTheme: (next) => void chooseTheme(next),
              glass: theme === "glass",
              backdrop,
              onBackdrop: (next) => void chooseBackdrop(next),
              blur: backdropBlur,
              onBlur: (next) => void chooseBackdropBlur(next),
            }}
            push={data.pushRuntime}
            providerConnections={filteredProviderConnections}
            squareConnections={data.squareConnections}
            googleProfiles={data.googleProfiles}
            team={data.team}
            leads={workspaceLeads}
            contacts={filteredContacts}
            selectedClientId={effectiveSelectedClientId ?? "all"}
            onNavigate={(next) => navigate(next)}
            key={settingsBusinessId ?? "settings"}
            initialBusinessId={settingsBusinessId}
          />
        )}
      </main>

      <nav className="crm-mobile-dock" aria-label="Mobile quick navigation">
        <button
          type="button"
          className={view === "dashboard" ? "active" : ""}
          onClick={() => navigate("dashboard")}
        >
          <LayoutDashboard aria-hidden="true" />
          Dashboard
        </button>
        <button
          type="button"
          className={["leads", "pipeline"].includes(view) ? "active" : ""}
          onClick={() => navigate("leads")}
        >
          <UserRoundSearch aria-hidden="true" />
          Leads
        </button>
        <button
          type="button"
          className={view === "calls" ? "active" : ""}
          onClick={() => navigate("calls")}
        >
          <PhoneCall aria-hidden="true" />
          Calls
          {missedCallsNeedingFollowUp.length ? (
            <span className="crm-mobile-call-badge">{missedCallsNeedingFollowUp.length}</span>
          ) : null}
        </button>
        <button
          type="button"
          className={view === "calendar" ? "active" : ""}
          onClick={() => navigate("calendar")}
        >
          <CalendarDays aria-hidden="true" />
          Calendar
        </button>
        <button
          type="button"
          className={mobileNav ? "active" : ""}
          aria-expanded={mobileNav}
          onClick={() => setMobileNav(true)}
        >
          <Menu aria-hidden="true" />
          More
        </button>
      </nav>

      {selectedLead ? (
        <LeadDetail
          key={selectedLead.id}
          lead={selectedLead}
          stages={data.stages}
          notes={data.notes}
          activities={data.activities}
          tasks={data.tasks}
          appointments={data.appointments.concat(data.squareAppointments ?? [])}
          calls={data.calls}
          metaAdInsights={data.metaAdInsights}
          mutate={mutate}
          onClose={() => setSelectedLeadId(null)}
        />
      ) : null}
      {modal === "lead" && (
        <AddLeadModal
          clients={filteredClients}
          mutate={async (input, success) => {
            const result = await mutate(input, success);
            // Show the new lead even if it created/used a different business.
            setSelectedClientId(data.viewer.isAgency ? "all" : data.viewer.clientId ?? "");
            return result;
          }}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "contact" && (
        <AddContactModal
          clients={filteredClients}
          mutate={mutate}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "contact-import" && (
        <ContactImportModal
          clients={filteredClients}
          mutate={mutate}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "company" && (
        <AddCompanyModal
          clients={filteredClients}
          mutate={mutate}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "custom-field" && (
        <AddCustomFieldModal
          clients={data.clients}
          mutate={mutate}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "custom-value" && (
        <AddCustomValueModal
          clients={data.clients}
          mutate={mutate}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "task" && (
        <AddTaskModal
          clients={filteredClients}
          leads={filteredLeads}
          mutate={mutate}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "appointment" && (
        <AddAppointmentModal
          clients={filteredClients}
          contacts={filteredContacts}
          leads={filteredLeads}
          mutate={mutate}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "client" && (
        <AddClientModal mutate={mutate} onClose={() => setModal(null)} />
      )}
      {modal === "invite" && (
        <InviteMemberModal clients={data.clients} isAgency={data.viewer.isAgency} viewerRole={data.viewer.role} mutate={mutate} onClose={() => setModal(null)} />
      )}
      {adminAssignmentMember && isAgencyOwner && (
        <AdminAssignmentsModal
          key={adminAssignmentMember.id}
          member={adminAssignmentMember}
          clients={data.clients}
          mutate={mutate}
          onClose={() => setAdminAssignmentMemberId(null)}
        />
      )}
      {modal === "search" && (
        <Modal
          title="Search BrizBuilder"
          eyebrow="COMMAND MENU"
          onClose={() => {
            setModal(null);
            setSearch("");
          }}
        >
          <div className="crm-command">
            <label>
              <span>⌕</span>
              <input
                autoFocus
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search leads, contacts, companies, or clients"
              />
            </label>
            <div>
              {searchResults.map((result) => (
                <button
                  key={`${result.type}-${result.id}`}
                  onClick={() => {
                    setModal(null);
                    setSearch("");
                    if (result.lead) openLead(result.lead);
                    else
                      navigate(
                        result.type === "Client"
                          ? "clients"
                          : result.type === "Company"
                            ? "companies"
                            : "contacts",
                      );
                  }}
                >
                  <Badge tone="neutral">{result.type}</Badge>
                  <span>
                    <strong>{result.title}</strong>
                    <small>{result.detail}</small>
                  </span>
                </button>
              ))}
              {search && !searchResults.length ? (
                <p>No matching records.</p>
              ) : !search ? (
                <p>Start typing to search the protected workspace.</p>
              ) : null}
            </div>
          </div>
        </Modal>
      )}
      {toast ? (
        <div className="crm-toast" role="status">
          <span className="crm-toast-icon" aria-hidden="true">
            <Check />
          </span>
          <div className="crm-toast-body">
            <p className="crm-toast-title">{data.demoData ? "Demo · " : ""}{toast}</p>
          </div>
          <div className="crm-toast-actions">
            <button
              type="button"
              className="crm-toast-close"
              onClick={() => setToast("")}
              aria-label="Dismiss notification"
            >
              <X aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}
      {error ? (
        <div className="crm-error-toast" role="alert">
          <span className="crm-toast-icon" aria-hidden="true">
            <TriangleAlert />
          </span>
          <div className="crm-toast-body">
            <p className="crm-toast-title">That did not go through</p>
            <p className="crm-toast-detail">{error}</p>
          </div>
          <div className="crm-toast-actions">
            <button onClick={() => setError("")}>Dismiss</button>
          </div>
        </div>
      ) : null}
      {busy ? (
        <div className="crm-busy" role="status">
          <span className="crm-loading-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span className="crm-busy-text">Working…</span>
        </div>
      ) : null}
    </div>
  );
}
