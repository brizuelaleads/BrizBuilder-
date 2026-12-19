import type { CrmPermission } from "../../../db/crm";
import type { GoogleBusinessReview } from "../../../lib/google-business";
import type { SocialPost } from "../../../lib/social-core";
import { workspace } from "./workspace.ts";

export function createSession(now: number, permissions: CrmPermission[]) {
  const { data: d, square, services } = workspace(now, permissions);
  const client = d.clients[0],
    clientId = client.id;
  let sequence = 0;
  const id = () => "sample-" + ++sequence;
  const reviews: GoogleBusinessReview[] = [
    "The highlights look so natural. Thank you, Val!",
    "Easy to book and I love the cut.",
    "Great color and friendly staff.",
  ].map((comment, i) => ({
    reviewId: id(),
    reviewerName: d.conversations[i].contactName,
    starRating: i === 2 ? 4 : 5,
    comment,
    createTime: d.leads[i].updatedAt,
    updateTime: d.leads[i].updatedAt,
    reply: null,
  }));
  const posts: SocialPost[] = [
    "Fresh color for spring",
    "Last-minute openings",
    "Caring for your highlights",
  ].map((title, i) => ({
    title,
    caption: [
      "A soft balayage with a sunlit finish.",
      "Two appointments just opened for Saturday.",
      "Keep your color bright with a weekly hydrating mask.",
    ][i],
    channels: ["instagram", "facebook"],
    plannedDate: new Date(now + (i + 1) * 86400000).toISOString().slice(0, 10),
    mediaUrl: null,
    id: id(),
    status: i === 0 ? "draft" : i === 1 ? "in_review" : "approved",
    revision: 1,
    feedback: null,
    publishedAt: null,
    deliveries: {},
    publishingStartedAt: null,
  }));
  function workflow(name: string, triggerKey: string) {
    const updatedAt = new Date(now).toISOString();
    const item: (typeof d.workflows)[number] = {
      id: id(),
      clientId,
      name,
      description: "",
      status: "draft",
      triggerKey,
      currentVersion: 1,
      publishedVersion: null,
      updatedAt,
      graph: {
        nodes: [
          {
            id: "start",
            type: "trigger",
            label: "New inquiry",
            x: 60,
            y: 80,
            config: { eventKey: triggerKey },
          },
          {
            id: "task",
            type: "create_task",
            label: "Follow up",
            x: 360,
            y: 80,
            config: { title: "Call the new lead" },
          },
        ],
        edges: [{ id: "edge", source: "start", target: "task" }],
      },
    };
    d.workflows.push(item);
    return item;
  }
  workflow("Follow up on new inquiries", "lead.created");
  const inbox = d.conversations.map((c, i) => ({
    ref: c.id,
    channel: i % 2 ? "facebook" : "instagram",
    kind: i % 2 ? "comment" : "dm",
    name: c.contactName,
    text: d.messages[i].body,
    date: c.lastMessageAt,
  }));
  const replies: {
    ref: string;
    id: string;
    name: string;
    text: string;
    date: string;
    outgoing: boolean;
  }[] = [];
  const initial = structuredClone(d);
  const blocked = () =>
    Response.json(
      {
        error:
          "This action is unavailable in the demo. No live changes were made.",
      },
      { status: 403 },
    );
  async function request(path: string, init?: RequestInit): Promise<Response> {
    const { pathname, searchParams: q } = new URL(path, "https://demo.invalid");
    const read = !init?.method || init.method === "GET";
    const raw =
      typeof init?.body === "string"
        ? init.body
        : init?.body instanceof FormData
          ? init.body.get("payload")
          : null;
    const p = typeof raw === "string" ? JSON.parse(raw) : {};
    const stamp = new Date().toISOString();
    const { action, ...fields } = p;
    const result = (value: unknown = {}) => Response.json({ result: value });
    if (pathname === "/api/crm") {
      if (read) return Response.json({ data: d });
      const lead = d.leads.find((l) => l.id === p.leadId);
      const task = d.tasks.find((t) => t.id === p.taskId);
      const meeting = d.appointments.find((a) => a.id === p.appointmentId);
      const flow = d.workflows.find((w) => w.id === p.workflowId);
      const review = reviews.find((r) => r.reviewId === p.reviewId);
      switch (action) {
        case "set_theme":
        case "set_backdrop":
        case "set_backdrop_blur":
          break;
        case "create_task":
          d.tasks.unshift({
            ...fields,
            id: id(),
            clientId,
            status: "OPEN",
            createdAt: stamp,
          });
          break;
        case "toggle_task":
          if (task)
            task.status = task.status === "COMPLETED" ? "OPEN" : "COMPLETED";
          break;
        case "add_note":
          d.notes.unshift({
            id: id(),
            clientId,
            leadId: p.leadId,
            contactId: lead?.contactId ?? null,
            body: p.body,
            authorEmail: d.viewer.email,
            createdAt: stamp,
          });
          break;
        case "create_lead":
        case "create_contact": {
          const contact = {
            id: id(),
            clientId,
            firstName: p.firstName,
            lastName: p.lastName,
            phone: p.phone,
            email: p.email,
            address: p.address,
            city: p.city,
            state: p.state,
            zip: p.zip,
            tags: [],
            marketingConsent: p.marketingConsent || "unknown",
            lastInteractionAt: stamp,
            lifetimeValueCents: 0,
            createdAt: stamp,
          };
          d.contacts.unshift(contact);
          square.recipients.push({
            id: contact.id,
            name: p.firstName + " " + p.lastName,
            email: p.email,
          });
          if (action === "create_lead")
            d.leads.unshift({
              ...fields,
              id: id(),
              clientId,
              clientName: client.businessName,
              contactId: contact.id,
              stageId: d.stages[0].id,
              stageName: d.stages[0].name,
              stageColor: d.stages[0].color,
              status: "NEW",
              finalRevenueCents: 0,
              tags: [],
              appointmentStatus: "none",
              createdAt: stamp,
              updatedAt: stamp,
            });
          break;
        }
        case "update_lead":
          if (lead) Object.assign(lead, fields, { updatedAt: stamp });
          break;
        case "move_lead": {
          const stage = d.stages.find((s) => s.id === p.stageId);
          if (lead && stage)
            Object.assign(lead, {
              stageId: stage.id,
              stageName: stage.name,
              stageColor: stage.color,
              status:
                stage.id === "new"
                  ? "NEW"
                  : stage.name.toUpperCase().replaceAll(" ", "_"),
              updatedAt: stamp,
            });
          break;
        }
        case "archive_lead":
        case "delete_lead":
          d.leads = d.leads.filter((l) => l !== lead);
          break;
        case "create_company":
          d.companies.push({
            ...fields,
            id: id(),
            clientId,
            tags: p.tags?.split(",") || [],
            contactCount: 0,
            createdAt: stamp,
          });
          break;
        case "archive_company":
          d.companies = d.companies.filter((c) => c.id !== p.companyId);
          break;
        case "create_appointment": {
          const c = d.contacts.find(
            (c) => c.id === (p.contactId || lead?.contactId),
          );
          d.appointments.push({
            ...fields,
            id: id(),
            clientId,
            clientName: client.businessName,
            contactId: c?.id,
            contactName: c ? c.firstName + " " + c.lastName : "Guest",
            status: "CONFIRMED",
          });
          break;
        }
        case "update_appointment":
        case "update_appointment_status":
          if (meeting) Object.assign(meeting, fields);
          break;
        case "delete_appointment":
          d.appointments = d.appointments.filter((a) => a !== meeting);
          break;
        case "add_ad_spend":
          d.adSpendEntries.push({ ...fields, clientId, id: id() });
          break;
        case "delete_ad_spend":
          d.adSpendEntries = d.adSpendEntries.filter(
            (a) => a.id !== (p.entryId || p.id),
          );
          break;
        case "set_meta_booking_sharing":
          d.metaBookingSharing[0].enabled = p.enabled;
          square.bookings!.metaSharing = p.enabled;
          break;
        case "create_workflow":
          return result(workflow(p.name, p.triggerKey));
        case "save_workflow":
          if (flow)
            Object.assign(flow, fields, {
              updatedAt: stamp,
              currentVersion: flow.currentVersion + 1,
            });
          break;
        case "publish_workflow":
        case "pause_workflow":
          if (flow) {
            flow.status = action === "pause_workflow" ? "paused" : "active";
            flow.publishedVersion = flow.currentVersion;
          }
          break;
        case "update_client":
          Object.assign(client, fields, {
            serviceAreas: p.serviceAreas.split(","),
          });
          break;
        case "save_website": {
          const site = d.websites.find((s) => s.id === p.websiteId);
          if (site) Object.assign(site, fields, { updatedAt: stamp });
          else
            d.websites.push({
              ...fields,
              clientId,
              id: id(),
              createdAt: stamp,
              updatedAt: stamp,
              status: "active",
            });
          break;
        }
        case "delete_website":
          d.websites = d.websites.filter((s) => s.id !== p.websiteId);
          break;
        case "upsert_custom_value":
          d.customValues = d.customValues.filter(
            (v) => v.valueKey !== p.valueKey,
          );
          d.customValues.push({
            ...fields,
            clientId,
            id: id(),
            updatedAt: stamp,
          });
          break;
        case "delete_custom_value":
          d.customValues = d.customValues.filter((v) => v.id !== p.valueId);
          break;
        case "publish_google_review_reply":
        case "delete_google_review_reply":
          if (review)
            review.reply = action.startsWith("delete")
              ? null
              : {
                  comment: p.comment || p.reply,
                  updateTime: stamp,
                  status: "APPROVED",
                  policyViolation: null,
                };
          break;
        case "save_phone_settings":
          Object.assign(d.phoneConfigs[0], fields);
          break;
        case "mark_call_handled": {
          const call = d.calls.find((c) => c.id === p.callId);
          if (call) call.handledAt = stamp;
          break;
        }
        case "send_sms": {
          const c = d.contacts.find((c) => c.id === p.contactId);
          let thread = d.conversations.find(
            (t) => t.id === p.conversationId || t.contactId === p.contactId,
          );
          if (!thread && c) {
            thread = {
              id: id(),
              clientId,
              contactId: c.id,
              contactName: c.firstName + " " + c.lastName,
              contactPhone: c.phone,
              status: "open",
              unreadCount: 0,
              lastMessageAt: stamp,
            };
            d.conversations.unshift(thread);
          }
          if (!thread) return blocked();
          thread.lastMessageAt = stamp;
          thread.unreadCount = 0;
          d.messages.push({
            id: id(),
            clientId,
            conversationId: thread.id,
            contactId: thread.contactId,
            direction: "outbound",
            body: p.body,
            status: "sent",
            automationKey: null,
            createdAt: stamp,
          });
          break;
        }
        default:
          return blocked();
      }
      d.auditLogs.unshift({
        id: id(),
        actorEmail: d.viewer.email,
        action,
        recordType: "demo",
        recordId: null,
        metadata: {},
        createdAt: stamp,
      });
      return result();
    }
    if (pathname === "/api/square") {
      if (read && q.get("view") === "services")
        return Response.json({
          services: services.filter((s) =>
            s.name
              .toLowerCase()
              .includes((q.get("search") || "").toLowerCase()),
          ),
        });
      const invoice = square.invoices.find((i) => i.id === p.invoiceId);
      if (!read)
        switch (action) {
          case "save_service": {
            const item = services.find((s) => s.id === p.id);
            const option = item?.variations.find((v) => v.id === p.variationId);
            if (!item || !option) return blocked();
            item.name = p.name ?? item.name;
            option.minutes = p.minutes ?? option.minutes;
            option.amount = p.amount ?? option.amount;
            return Response.json({ service: item, demo: true });
          }
          case "booking_pause":
          case "booking_resume":
            square.bookings!.paused = action === "booking_pause";
            break;
          case "sync":
          case "booking_retry":
            square.bookings!.lastChecked = stamp;
            break;
          case "create_invoice": {
            const i = p.invoice;
            const lineItems = i.lineItems.map(
              (line: {
                name: string;
                quantity: number;
                unitPrice: string;
              }) => ({
                name: line.name,
                quantity: line.quantity,
                unitCents: Math.round(Number(line.unitPrice) * 100),
              }),
            );
            const amountCents = lineItems.reduce(
              (sum: number, line: { quantity: number; unitCents: number }) =>
                sum + line.quantity * line.unitCents,
              0,
            );
            square.invoices.unshift({
              ...i,
              id: id(),
              lineItems,
              amountCents,
              paidCents: 0,
              invoiceNumber: "D-" + sequence,
              currency: "USD",
              status: i.send ? "unpaid" : "draft",
              actionable: true,
              createdAt: stamp,
              sentAt: i.send ? stamp : null,
              paidAt: null,
            });
            break;
          }
          case "send_invoice":
            if (invoice) {
              invoice.status = "unpaid";
              invoice.sentAt = stamp;
            }
            break;
          case "cancel_invoice":
            if (invoice) invoice.status = "canceled";
            break;
          case "delete_invoice":
            square.invoices = square.invoices.filter((i) => i !== invoice);
            break;
          default:
            return blocked();
        }
      const unpaid = square.invoices.filter((i) => i.status === "unpaid");
      const total = (list: typeof unpaid) =>
        list.reduce((sum, i) => sum + i.amountCents, 0);
      square.totals = {
        paidLast30DaysCents: total(
          square.invoices.filter((i) => i.status === "paid"),
        ),
        outstandingCents: total(unpaid),
        overdueCents: total(
          unpaid.filter((i) => i.dueDate < stamp.slice(0, 10)),
        ),
      };
      return Response.json({ data: square, demo: true });
    }
    if (pathname === "/api/integrations/twilio/balance" && read)
      return Response.json({
        data: { balance: 48.5, balanceStatus: "available", currency: "USD" },
      });
    if (pathname === "/api/social" && read && q.has("view")) {
      switch (q.get("view")) {
        case "accounts":
          return Response.json({
            data: {
              configured: true,
              canConnect: false,
              account: {
                id: "fb",
                name: client.businessName,
                instagram: { id: "ig", name: "vals_studio" },
              },
              instagramConfigured: true,
              instagramAccount: {
                id: "ig",
                name: "vals_studio",
                source: "facebook",
              },
              pages: [],
            },
          });
        case "inbox":
          return Response.json({
            data: {
              items: inbox.filter(
                (t) =>
                  !q.get("kind") ||
                  q.get("kind") === "all" ||
                  t.kind === q.get("kind"),
              ),
              errors: [],
              next: null,
            },
          });
        case "thread": {
          const item = inbox.find((t) => t.ref === q.get("ref"));
          if (!item) return blocked();
          return Response.json({
            data: {
              entries: [
                { ...item, id: item.ref, outgoing: false },
                ...replies.filter((r) => r.ref === item.ref),
              ],
              canReply: true,
            },
          });
        }
        case "published":
          return Response.json({
            data: {
              items: [
                {
                  id: "published",
                  channel: "instagram",
                  caption: "A fresh cut for the weekend.",
                  mediaType: "IMAGE",
                  imageUrl: null,
                  permalink: null,
                  date: d.leads[1].createdAt,
                  commentCount: 6,
                  likeCount: 127,
                },
              ],
              stories: [],
              tagged: [],
              profile: null,
              errors: [],
            },
          });
        default:
          return blocked();
      }
    }
    if (pathname === "/api/social" && !q.has("view")) {
      if (action === "social_reply") {
        replies.push({
          ref: p.ref,
          id: id(),
          name: client.businessName,
          text: p.text,
          date: stamp,
          outgoing: true,
        });
        return Response.json({ data: { ok: true } });
      }
      if (read)
        return Response.json({
          data: {
            posts: posts.filter(
              (post) => !q.get("status") || post.status === q.get("status"),
            ),
            hasMore: false,
          },
        });
      const post = posts.find((post) => post.id === p.id);
      if (action === "create") {
        posts.unshift({
          ...fields,
          id: id(),
          status: "draft",
          revision: 1,
          deliveries: {},
        });
        return Response.json({ data: posts[0] });
      }
      const status: Record<string, SocialPost["status"]> = {
        submit: "in_review",
        withdraw: "draft",
        approve: "approved",
        request_changes: "changes_requested",
        record_published: "published",
      };
      if (!post || (!status[action] && action !== "edit")) return blocked();
      Object.assign(post, fields, {
        revision: post.revision + 1,
        status: status[action] || "draft",
      });
      return Response.json({ data: post });
    }
    if (!read) return blocked();
    if (pathname === "/api/reviews")
      return Response.json({
        data: {
          reviews,
          averageRating: 4.67,
          totalReviewCount: reviews.length,
          nextPageToken: null,
        },
      });
    if (pathname === "/api/integrations/google/listing") {
      const title = client.businessName,
        description =
          "An Austin salon specializing in lived-in color and cuts.",
        website = client.website,
        phone = client.phone;
      const primaryCategory = "Hair salon";
      return Response.json({
        data: {
          title,
          description,
          website,
          phone,
          primaryCategory,
          address: client.address,
          openStatus: "OPEN",
          serviceAreas: client.serviceAreas,
          services: services.map((s) => s.name),
          hours: [],
          specialHours: [],
          additionalCategories: [],
          detailsAvailable: true,
          mediaAvailable: true,
          media: [],
          editable: {
            title,
            description,
            website,
            primaryPhone: phone,
            additionalPhones: [],
            primaryCategory: {
              name: "categories/salon",
              displayName: primaryCategory,
            },
            additionalCategories: [],
            address: {
              addressLines: [client.address],
              locality: client.city,
              administrativeArea: client.state,
              postalCode: client.zip,
              regionCode: "US",
            },
            hasStorefront: true,
            serviceItems: [],
            openStatus: "OPEN",
          },
        },
      });
    }
    if (pathname === "/api/integrations/google/performance") {
      const count = Number(q.get("days")) || 28;
      const days = Array.from({ length: Math.min(180, count) }, (_, i) => ({
        date: new Date(now - (count - i) * 86400000).toISOString().slice(0, 10),
        searchMobile: 12 + (i % 5),
        searchDesktop: 4,
        mapsMobile: 7,
        mapsDesktop: 2,
        calls: 2,
        website: 5,
        directions: 2,
        messages: 0,
        bookings: 1,
      }));
      const totals = {
        searchMobile: days.reduce((n, d) => n + d.searchMobile, 0),
        searchDesktop: 4 * count,
        mapsMobile: 7 * count,
        mapsDesktop: 2 * count,
        calls: 2 * count,
        website: 5 * count,
        directions: 2 * count,
        messages: 0,
        bookings: count,
        views: 0,
      };
      totals.views = totals.searchMobile + 13 * count;
      return Response.json({
        data: {
          days,
          startDate: days[0].date,
          endDate: days[days.length - 1].date,
          totals,
          previousTotals: totals,
          keywords: [],
          keywordsAvailable: false,
          keywordRange: {},
        },
      });
    }
    return blocked();
  }
  return { initial, request };
}
