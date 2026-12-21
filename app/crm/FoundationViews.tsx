"use client";

import { useMemo, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import type { CrmAuditLog, CrmCall, CrmClient, CrmCompany, CrmContact, CrmCustomFieldDefinition, CrmCustomFieldValue, CrmCustomValue, CrmFeatureFlag, CrmLead } from "../../db/crm";
import {Directory,Identity,Metrics,formatLeadPhone,matchesPhone} from "./RecordCards";
import cards from "./RecordCards.module.css";
import { Mail, Phone, ArrowUpRight } from "lucide-react";
import { CallsSection } from "./CallsSection";
import { Badge, dateTime, EmptyState, Modal, money, shortDate } from "./ui";

type Mutate = (input: Record<string, unknown>, success: string) => Promise<unknown>;

export function FoundationContactsView({
  initialContact,
  contacts,
  clients,
  calls,
  leads,
  onOpenLead,
  onAddContact,
}: {
  initialContact?: string;
  leads: CrmLead[];
  onOpenLead: (lead: CrmLead) => void;
  contacts: CrmContact[];
  clients: CrmClient[];
  calls: CrmCall[];
  onAddContact: () => void;
}) {
  const [query, setQuery] = useState("");
  // One person can ring about several jobs, so their calls hang off the
  // contact rather than only off whichever lead each one attached to.
  const [openContactId, setOpenContactId] = useState<string | null>(initialContact ?? null);
  const callsFor = (contactId: string) => calls.filter((call) => call.contactId === contactId);
  const [consent, setConsent] = useState("all");
  const clientName = (id: string) => clients.find((client) => client.id === id)?.businessName ?? "Unknown client";
  const counts = useMemo(() => {
    const byContact = new Map<string, number>();
    for (const call of calls)
      if (call.contactId) {
        const key = JSON.stringify([call.clientId, call.contactId]);
        byContact.set(key, (byContact.get(key) ?? 0) + 1);
      }
    return byContact;
  }, [calls]);
  const filtered = contacts.filter((contact) => {
    const group = ["granted", "revoked"].includes(contact.marketingConsent) ? contact.marketingConsent : "unknown";
    return (
      (consent === "all" || consent === group) &&
      (matchesPhone(contact.phone, query) ||
        [contact.firstName, contact.lastName, contact.phone, contact.email, clientName(contact.clientId), ...contact.tags]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()))
    );
  });
  function exportContacts() {
    const header = ["first_name", "last_name", "phone", "email", "address", "city", "state", "zip", "tags", "marketing_consent"];
    const rows = filtered.map((contact) => [
      contact.firstName,
      contact.lastName,
      contact.phone ?? "",
      contact.email ?? "",
      contact.address ?? "",
      contact.city ?? "",
      contact.state ?? "",
      contact.zip ?? "",
      contact.tags.join("; "),
      contact.marketingConsent,
    ]);
    const csv = [header, ...rows].map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "brizuela-contacts-export.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="crm-view">
      <Directory
        name="contacts"
        query={query}
        search={setQuery}
        count={filtered.length}
        download={exportContacts}
        filters={
          <select value={consent} onChange={(event) => setConsent(event.target.value)} aria-label="Filter marketing consent">
            <option value="all">All consent</option>
            <option value="granted">Opted in</option>
            <option value="revoked">Opted out</option>
            <option value="unknown">Unknown</option>
          </select>
        }
      >
        {filtered.map((contact) => {
          const name = [contact.firstName, contact.lastName].filter(Boolean).join(" ") || "Unnamed contact";
          const open = openContactId === contact.id;
          const contactCalls = open ? callsFor(contact.id).filter((call) => call.clientId === contact.clientId) : [];
          const jobs = open ? leads.filter((lead) => lead.clientId === contact.clientId && lead.contactId === contact.id) : [];
          const count = counts.get(JSON.stringify([contact.clientId, contact.id])) ?? 0;
          const agreed = contact.marketingConsent === "granted",
            revoked = contact.marketingConsent === "revoked";
          return (
            <article key={contact.id} className={cards.card}>
              <Identity
                name={name}
                subtitle={clientName(contact.clientId)}
                status={agreed ? "Opted in" : revoked ? "Opted out" : "Unknown"}
                tone={agreed ? "green" : revoked ? "red" : "neutral"}
                open={() => setOpenContactId(contact.id)}
              />
              <div className={cards.facts}>
                <div>
                  <Phone />
                  {contact.phone ? (
                    <a href={"tel:" + contact.phone} title={contact.phone}>
                      {formatLeadPhone(contact.phone)}
                    </a>
                  ) : (
                    <span>No phone</span>
                  )}
                </div>
                <div>
                  <Mail />
                  {contact.email ? (
                    <a href={"mailto:" + contact.email} title={contact.email}>
                      {contact.email}
                    </a>
                  ) : (
                    <span>No email</span>
                  )}
                </div>
              </div>
              <Metrics
                items={[
                  ["Last interaction", contact.lastInteractionAt ? shortDate(contact.lastInteractionAt) : "None"],
                  ["Lifetime value", money(contact.lifetimeValueCents)],
                ]}
              />
              <footer>
                <div className={cards.tags}>
                  {contact.tags.length ? (
                    <>
                      <span title={contact.tags.join(", ")}>{contact.tags[0]}</span>
                      {contact.tags.length > 1 && <small>+{contact.tags.length - 1}</small>}
                    </>
                  ) : (
                    <small>{count ? "Call history" : "No tags"}</small>
                  )}
                </div>
                <button className={cards.primary} onClick={() => setOpenContactId(contact.id)}>
                  {count ? count + " " + (count === 1 ? "call" : "calls") : "View contact"} <ArrowUpRight />
                </button>
              </footer>
              {open
                ? createPortal(
                    <Modal eyebrow={clientName(contact.clientId)} title={name} onClose={() => setOpenContactId(null)}>
                      <div className={cards.profile}>
                        <div className={cards.facts}>
                          <div>
                            <Phone />
                            {contact.phone ? formatLeadPhone(contact.phone) : "No phone"}
                          </div>
                          <div>
                            <Mail />
                            {contact.email || "No email"}
                          </div>
                          <p>{[contact.address, contact.city, contact.state, contact.zip].filter(Boolean).join(", ")}</p>
                          <p>Marketing consent · {contact.marketingConsent}</p>
                        </div>
                        {contact.tags.length > 0 && (
                          <div className={cards.tags}>
                            {contact.tags.map((tag) => (
                              <span key={tag}>{tag}</span>
                            ))}
                          </div>
                        )}
                        {jobs.length > 0 && (
                          <section>
                            <h3>Linked leads</h3>
                            {jobs.map((lead) => (
                              <button
                                className={cards.job}
                                key={lead.id}
                                onClick={() => {
                                  setOpenContactId(null);
                                  onOpenLead(lead);
                                }}
                              >
                                {lead.serviceRequested || lead.source}
                                <small>{lead.stageName}</small>
                                <ArrowUpRight />
                              </button>
                            ))}
                          </section>
                        )}
                        <section>
                          <CallsSection calls={contactCalls}
                            clientId={contact.clientId}
                            emptyMessage="No tracked calls from this contact yet."
                          />
                        </section>
                      </div>
                    </Modal>,
                    document.getElementById("crm-app") ?? document.body,
                  )
                : null}
            </article>
          );
        })}
        {!filtered.length && (
          <EmptyState
            title={contacts.length ? "No matching contacts" : "No contacts yet"}
            description={contacts.length ? "Try another name or consent filter." : "Add a contact or import a CSV."}
            action={
              <button className="crm-button-primary" onClick={onAddContact}>
                Add contact
              </button>
            }
          />
        )}
      </Directory>
    </div>
  );
}

function CompanyCard({ company, clientName, contacts, mutate }: { company: CrmCompany; clientName: string; contacts: CrmContact[]; mutate: Mutate }) {
  const [contactId, setContactId] = useState(contacts[0]?.id ?? "");
  const [relationship, setRelationship] = useState("employee");
  async function link(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await mutate({ action: "link_contact_company", companyId: company.id, contactId, relationship }, "Contact linked to company");
  }
  return <article className="crm-company-card"><header><div><span className="crm-avatar">{company.name.split(/\s+/).map((word) => word[0]).slice(0, 2).join("")}</span><div><strong>{company.name}</strong><small>{company.industry ?? "Industry not set"}</small></div></div><Badge tone="neutral">{company.contactCount} contacts</Badge></header><dl><div><dt>Client</dt><dd>{clientName}</dd></div><div><dt>Phone</dt><dd>{company.phone ?? "Not provided"}</dd></div><div><dt>Email</dt><dd>{company.email ?? "Not provided"}</dd></div><div><dt>Location</dt><dd>{[company.city, company.state].filter(Boolean).join(", ") || "Not provided"}</dd></div></dl>{company.tags.length ? <footer>{company.tags.map((tag) => <Badge key={tag} tone="purple">{tag}</Badge>)}</footer> : null}<form className="crm-company-link" onSubmit={(event) => void link(event)}><label><span>Link contact</span><select value={contactId} onChange={(event) => setContactId(event.target.value)} required><option value="">Select contact</option>{contacts.map((contact) => <option key={contact.id} value={contact.id}>{contact.firstName} {contact.lastName}</option>)}</select></label><label><span>Relationship</span><input value={relationship} onChange={(event) => setRelationship(event.target.value)} maxLength={80} /></label><button className="crm-button-secondary" type="submit" disabled={!contactId}>Link</button></form><button className="crm-danger-link" onClick={() => { if (window.confirm(`Archive ${company.name}? Existing contact history will remain intact.`)) void mutate({ action: "archive_company", companyId: company.id }, "Company archived"); }}>Archive company</button></article>;
}

export function CompaniesView({ companies, clients, contacts, mutate, onAddCompany, initialQuery }: { initialQuery?: string; companies: CrmCompany[]; clients: CrmClient[]; contacts: CrmContact[]; mutate: Mutate; onAddCompany: () => void }) {
  const [query, setQuery] = useState(initialQuery ?? "");
  const filtered = companies.filter((company) => `${company.name} ${company.industry ?? ""} ${company.email ?? ""}`.toLowerCase().includes(query.toLowerCase()));
  return <div className="crm-view"><section className="crm-page-heading"><div><p>ACCOUNT RELATIONSHIPS</p><h2>Companies</h2><span>Connect contacts to commercial accounts while preserving tenant boundaries.</span></div></section><section className="crm-filterbar"><label className="crm-search"><span>⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search companies" aria-label="Search companies" /></label><span>{filtered.length} companies</span></section>{filtered.length ? <section className="crm-company-grid">{filtered.map((company) => <CompanyCard key={company.id} company={company} clientName={clients.find((client) => client.id === company.clientId)?.businessName ?? "Unknown client"} contacts={contacts.filter((contact) => contact.clientId === company.clientId)} mutate={mutate} />)}</section> : <EmptyState title="No companies yet" description="Create a company to organize commercial accounts and their contacts." action={<button className="crm-button-primary" onClick={onAddCompany}>Add Company</button>} />}</div>;
}

type EntityType = "CONTACT" | "COMPANY" | "OPPORTUNITY";
type FieldValue = string | number | boolean | string[] | null;

function CustomFieldEditor({ field, entityId, existing, mutate }: { field: CrmCustomFieldDefinition; entityId: string; existing: FieldValue; mutate: Mutate }) {
  const [value, setValue] = useState<FieldValue>(existing);
  const save = () => void mutate({ action: "set_custom_field_value", fieldId: field.id, entityId, value }, `${field.label} updated`);
  let input: React.ReactNode;
  if (field.fieldType === "CHECKBOX") input = <input type="checkbox" checked={Boolean(value)} onChange={(event) => setValue(event.target.checked)} />;
  else if (["RADIO", "DROPDOWN"].includes(field.fieldType)) input = <select value={String(value ?? "")} onChange={(event) => setValue(event.target.value)}><option value="">Select</option>{field.options.map((option) => <option key={option}>{option}</option>)}</select>;
  else if (field.fieldType === "MULTI_SELECT") input = <select multiple value={Array.isArray(value) ? value : []} onChange={(event) => setValue(Array.from(event.target.selectedOptions, (option) => option.value))}>{field.options.map((option) => <option key={option}>{option}</option>)}</select>;
  else if (field.fieldType === "TEXTAREA" || field.fieldType === "ADDRESS") input = <textarea rows={3} value={String(value ?? "")} onChange={(event) => setValue(event.target.value)} />;
  else if (["NUMBER", "CURRENCY", "PERCENTAGE"].includes(field.fieldType)) input = <input type="number" value={value === null ? "" : Number(value)} onChange={(event) => setValue(event.target.value === "" ? null : Number(event.target.value))} />;
  else input = <input type={field.fieldType === "DATE" ? "date" : field.fieldType === "DATETIME" ? "datetime-local" : field.fieldType === "EMAIL" ? "email" : field.fieldType === "URL" ? "url" : field.fieldType === "PHONE" ? "tel" : "text"} value={String(value ?? "")} onChange={(event) => setValue(event.target.value)} />;
  return <label className="crm-custom-field-editor"><span>{field.label}{field.isRequired ? " *" : ""}<small>{field.fieldKey}</small></span>{input}<button type="button" className="crm-button-secondary" onClick={save}>Save</button></label>;
}

export function CustomDataView({ clients, contacts, companies, leads, fields, fieldValues, customValues, featureFlags, mutate, onAddField, onAddValue }: { clients: CrmClient[]; contacts: CrmContact[]; companies: CrmCompany[]; leads: CrmLead[]; fields: CrmCustomFieldDefinition[]; fieldValues: CrmCustomFieldValue[]; customValues: CrmCustomValue[]; featureFlags: CrmFeatureFlag[]; mutate: Mutate; onAddField: () => void; onAddValue: () => void }) {
  const [entityType, setEntityType] = useState<EntityType>("CONTACT");
  const records = useMemo(() => entityType === "CONTACT" ? contacts.map((record) => ({ id: record.id, clientId: record.clientId, label: `${record.firstName} ${record.lastName}` })) : entityType === "COMPANY" ? companies.map((record) => ({ id: record.id, clientId: record.clientId, label: record.name })) : leads.map((record) => ({ id: record.id, clientId: record.clientId, label: `${record.firstName} ${record.lastName} · ${record.serviceRequested}` })), [entityType, contacts, companies, leads]);
  const [selectedRecordId, setSelectedRecordId] = useState("");
  const activeRecord = records.find((record) => record.id === selectedRecordId) ?? records[0] ?? null;
  const activeFields = fields.filter((field) => field.entityType === entityType && (!activeRecord || field.clientId === activeRecord.clientId));
  const enabledModules = new Set(featureFlags.filter((flag) => flag.enabled).map((flag) => flag.moduleKey));
  return <div className="crm-view"><section className="crm-page-heading"><div><p>CONFIGURABLE DATA MODEL</p><h2>Custom data</h2><span>Define tenant-specific record fields and reusable merge values without changing application code.</span></div><div className="crm-heading-actions"><button className="crm-button-secondary" onClick={onAddValue}>+ Custom Value</button><button className="crm-button-primary" onClick={onAddField}>+ Custom Field</button></div></section><section className="crm-foundation-grid"><article className="crm-panel crm-custom-definitions"><header><div><p>FIELD DEFINITIONS</p><h3>Custom fields</h3></div><Badge tone="purple">{fields.length}</Badge></header><div className="crm-tabs">{(["CONTACT", "COMPANY", "OPPORTUNITY"] as EntityType[]).map((type) => <button key={type} className={entityType === type ? "active" : ""} onClick={() => { setEntityType(type); setSelectedRecordId(""); }}>{type.toLowerCase()}</button>)}</div>{activeFields.length ? <div className="crm-definition-list">{activeFields.map((field) => <div key={field.id}><span><strong>{field.label}</strong><small>{field.fieldType.replaceAll("_", " ")} · {clients.find((client) => client.id === field.clientId)?.businessName}</small></span><code>{field.fieldKey}</code><button aria-label={`Archive ${field.label}`} onClick={() => { if (window.confirm(`Archive the ${field.label} custom field? Existing values will be retained.`)) void mutate({ action: "archive_custom_field", fieldId: field.id }, "Custom field archived"); }}>×</button></div>)}</div> : <EmptyState title={`No ${entityType.toLowerCase()} fields`} description="Create a field when the standard record does not capture required business information." />}</article><article className="crm-panel crm-record-fields"><header><div><p>RECORD VALUES</p><h3>Edit custom fields</h3></div></header><label className="crm-select-stack"><span>Record</span><select value={activeRecord?.id ?? ""} onChange={(event) => setSelectedRecordId(event.target.value)}><option value="">Select a record</option>{records.map((record) => <option key={record.id} value={record.id}>{record.label}</option>)}</select></label>{activeRecord && activeFields.length ? <div className="crm-custom-editors">{activeFields.map((field) => <CustomFieldEditor key={`${activeRecord.id}-${field.id}`} field={field} entityId={activeRecord.id} existing={fieldValues.find((value) => value.definitionId === field.id && value.entityId === activeRecord.id)?.value ?? null} mutate={mutate} />)}</div> : <EmptyState title="No editable fields" description="Select a record type with active custom fields." />}</article></section><section className="crm-foundation-grid"><article className="crm-panel"><header><div><p>MERGE VALUES</p><h3>Reusable custom values</h3></div><button className="crm-button-secondary" onClick={onAddValue}>Add value</button></header>{customValues.length ? <div className="crm-value-list">{customValues.map((item) => <div key={item.id}><span><strong>{item.label}</strong><code>{`{{${item.valueKey}}}`}</code></span><p>{item.value}</p><button onClick={() => { if (window.confirm(`Delete ${item.label}? Templates using this key will render an empty value.`)) void mutate({ action: "delete_custom_value", valueId: item.id }, "Custom value deleted"); }}>Delete</button></div>)}</div> : <EmptyState title="No custom values" description="Add frequently reused business information, offers, and links." />}</article><article className="crm-panel"><header><div><p>MODULE GATES</p><h3>Feature flags</h3></div><Badge tone="green">Persisted</Badge></header><p className="crm-panel-copy">Only implemented modules appear in navigation. Future modules remain disabled until their complete phase ships.</p><div className="crm-flag-list">{Array.from(new Set(featureFlags.map((flag) => flag.moduleKey))).map((moduleKey) => <div key={moduleKey}><span>{moduleKey.replaceAll("_", " ")}</span><Badge tone={enabledModules.has(moduleKey) ? "green" : "neutral"}>{enabledModules.has(moduleKey) ? "Enabled" : "Disabled"}</Badge></div>)}</div></article></section></div>;
}

export function AuditLogView({ logs }: { logs: CrmAuditLog[] }) {
  const [query, setQuery] = useState("");
  const filtered = logs.filter((log) => `${log.actorEmail} ${log.action} ${log.recordType} ${log.recordId ?? ""}`.toLowerCase().includes(query.toLowerCase()));
  return <div className="crm-view"><section className="crm-page-heading"><div><p>SECURITY AND CHANGE HISTORY</p><h2>Audit log</h2><span>Immutable application events attributed to authenticated users.</span></div><Badge tone="green">Server recorded</Badge></section><section className="crm-filterbar"><label className="crm-search"><span>⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search action, actor, or record" aria-label="Search audit log" /></label><span>{filtered.length} events</span></section>{filtered.length ? <section className="crm-table-panel"><table className="crm-table"><thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Record</th><th>Context</th></tr></thead><tbody>{filtered.map((log) => <tr key={log.id}><td>{dateTime(log.createdAt)}</td><td>{log.actorEmail}</td><td><code>{log.action}</code></td><td>{log.recordType}{log.recordId ? <small>{log.recordId}</small> : null}</td><td>{Object.keys(log.metadata).length ? JSON.stringify(log.metadata) : "—"}</td></tr>)}</tbody></table></section> : <EmptyState title="No audit events found" description="Change the search or complete a CRM action to create an audit entry." />}</div>;
}
