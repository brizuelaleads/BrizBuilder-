// Only return the fields needed by the editor. Never round-trip catalog JSON through the client.
export type Service = {
  id: string;
  version: number;
  name: string;
  variations: {
    id: string;
    version: number;
    name: string;
    minutes: number | null;
    amount: number | null;
    currency: string | null;
    override: boolean;
  }[];
};

type CatalogObject = {
  id: string;
  type: string;
  version: number;
  is_deleted?: boolean;
  present_at_all_locations?: boolean;
  present_at_location_ids?: string[];
  absent_at_location_ids?: string[];
  item_data?: {
    name: string;
    product_type: string;
    is_archived?: boolean;
    variations?: CatalogObject[];
  };
  item_variation_data?: {
    name?: string;
    pricing_type?: string;
    price_money?: { amount: number; currency: string };
    service_duration?: number;
    location_overrides?: { location_id: string; price_money?: unknown; pricing_type?: string }[];
  };
};

function present(item: CatalogObject, location: string) {
  return !item.is_deleted && (item.present_at_all_locations === false
    ? item.present_at_location_ids?.includes(location)
    : !item.absent_at_location_ids?.includes(location));
}

export function serviceView(raw: unknown, location: string): Service | null {
  const item = raw as CatalogObject;
  const data = item?.item_data;
  if (item?.type !== "ITEM" || data?.product_type !== "APPOINTMENTS_SERVICE" ||
      data.is_archived || !present(item, location) || !Array.isArray(data.variations)) return null;
  const variations = data.variations.flatMap(v => {
    const info = v.item_variation_data;
    if (v.type !== "ITEM_VARIATION" || !info || !present(v, location)) return [];
    const money = info.pricing_type === "FIXED_PRICING" ? info.price_money : null;
    return [{
      id: v.id, version: v.version, name: info.name ?? "",
      minutes: info.service_duration ? info.service_duration / 60000 : null,
      amount: money?.amount ?? null, currency: money?.currency ?? null,
      override: !!info.location_overrides?.some(o => o.location_id === location && (o.price_money || o.pricing_type)),
    }];
  });
  return variations.length ? { id: item.id, version: item.version, name: data.name, variations } : null;
}

export const staleService = "This service changed in Square. Reload services before editing again.";

// Square replaces the entire item. Start from a fresh, versioned copy, including all
// sibling variations, location overrides, custom attributes and booking settings.
export function updateService(raw: unknown, location: string, input: Record<string, unknown>) {
  const service = serviceView(raw, location);
  const option = service?.variations.find(v => v.id === input.variationId);
  if (!service || service.id !== input.id || !option) throw new Error("Service not found at this location.");
  if (!Number.isSafeInteger(input.version) || service.version !== input.version ||
      !Number.isSafeInteger(input.variationVersion) || option.version !== input.variationVersion)
    throw new Error(staleService);
  // Avoid sending rounded values back to Square in unrelated catalog fields.
  JSON.stringify(raw, (_, value) => {
    if (typeof value === "number" && Number.isInteger(value) && !Number.isSafeInteger(value))
      throw new Error("Edit this service directly in Square to preserve its catalog data.");
    return value;
  });
  const item = structuredClone(raw) as CatalogObject;
  const info = item.item_data!.variations!.find(v => v.id === option.id)!.item_variation_data!;
  if (input.name !== undefined) {
    if (typeof input.name !== "string" || !input.name.trim() || input.name.trim().length > 255)
      throw new Error("Enter a service name of up to 255 characters.");
    item.item_data!.name = input.name.trim();
  }
  if (input.minutes !== undefined) {
    if (typeof input.minutes !== "number" || !Number.isInteger(input.minutes) || input.minutes < 1 || input.minutes > 1440)
      throw new Error("Enter a duration between 1 and 1,440 minutes.");
    info.service_duration = input.minutes * 60000;
  }
  if (input.amount !== undefined) {
    if (option.amount === null || !option.currency || option.override || !info.price_money)
      throw new Error("Manage variable and location-specific prices in Square.");
    if (typeof input.amount !== "number" || !Number.isSafeInteger(input.amount) || input.amount < 0)
      throw new Error("Enter a valid service price.");
    info.price_money.amount = input.amount;
  }
  if (input.minutes === undefined && input.amount === undefined && input.name === undefined)
    throw new Error("Choose a field to edit.");
  return item;
}
