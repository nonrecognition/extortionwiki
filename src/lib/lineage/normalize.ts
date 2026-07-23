import type {
  LineageAlias,
  LineageConfidence,
  LineageEvent,
  LineageRelationship,
  RelationshipType
} from "./schema";

const RELATIONSHIP_LABELS: Record<RelationshipType, string> = {
  predecessor: "Predecessor",
  successor: "Successor",
  rebrand: "Rebrand",
  "split-from": "Split from",
  "split-into": "Split into",
  "merged-with": "Merged with",
  "affiliate-of": "Affiliate of",
  "shared-affiliates": "Shared affiliates",
  "shared-operators": "Shared operators",
  "suspected-overlap": "Suspected overlap",
  "infrastructure-overlap": "Infrastructure overlap",
  "code-overlap": "Code overlap",
  "operation-associated-with": "Operation associated with",
  "law-enforcement-attributed-link": "Law-enforcement attributed link"
};

const ALIAS_LABELS: Record<string, string> = {
  "alternate-name": "Alternate name",
  "former-name": "Former name",
  rebrand: "Rebrand",
  "malware-name": "Malware name",
  "operation-name": "Operation name",
  "vendor-name": "Vendor name",
  "suspected-alias": "Suspected alias"
};

export function relationshipTypeLabel(type: RelationshipType): string {
  return RELATIONSHIP_LABELS[type];
}

export function relatedActorRoleLabel(
  type: RelationshipType,
  perspective: "source" | "target"
): string {
  if (type === "predecessor") return perspective === "source" ? "Successor" : "Predecessor";
  if (type === "successor") return perspective === "source" ? "Predecessor" : "Successor";
  if (type === "rebrand") return perspective === "source" ? "Rebranded as" : "Reported former identity";
  if (type === "split-from") return perspective === "source" ? "Split from" : "Split into";
  if (type === "split-into") return perspective === "source" ? "Split into" : "Split from";
  if (type === "affiliate-of") return perspective === "source" ? "Affiliate parent" : "Affiliate";
  return relationshipTypeLabel(type);
}

export function aliasTypeLabel(type: string): string {
  return ALIAS_LABELS[type] ?? type;
}

export function confidenceSlug(confidence: LineageConfidence): string {
  return confidence.toLowerCase().replace(/\s+/g, "-");
}

export function formatPartialDate(
  value: string | null,
  precision: LineageEvent["datePrecision"] = "exact-date",
  quarter: LineageEvent["quarter"] = null
): string {
  if (!value || precision === "unknown") return "Date not established";
  const [year, month, day] = value.split("-").map(Number);
  if (!year) return value;
  if (precision === "quarter" && quarter) return `${quarter} ${year}`;
  if (precision === "year") return String(year);
  if (precision === "approximate") {
    if (month) {
      const date = new Date(Date.UTC(year, month - 1, 1));
      return `Approximately ${new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(date)}`;
    }
    return `Approximately ${year}`;
  }
  if (precision === "month" || !day) {
    const date = new Date(Date.UTC(year, (month ?? 1) - 1, 1));
    return new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(date);
  }
  return new Intl.DateTimeFormat("en", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC"
  }).format(new Date(Date.UTC(year, (month ?? 1) - 1, day)));
}

export function eventSortKey(event: LineageEvent): string {
  const quarterMonth = event.quarter ? String((Number(event.quarter.slice(1)) - 1) * 3 + 1).padStart(2, "0") : "01";
  return `${event.date ?? "9999"}-${quarterMonth}-${event.eventType}-${event.id}`;
}

export function sortEvents(events: LineageEvent[]): LineageEvent[] {
  return [...events].sort((left, right) => eventSortKey(left).localeCompare(eventSortKey(right)));
}

export function aliasActiveOnDate(alias: LineageAlias, date: string | null): boolean {
  if (!date) return false;
  const point = date.length === 4 ? `${date}-01-01` : date.length === 7 ? `${date}-01` : date;
  const start = alias.firstObserved
    ? alias.firstObserved.length === 4
      ? `${alias.firstObserved}-01-01`
      : alias.firstObserved.length === 7
        ? `${alias.firstObserved}-01`
        : alias.firstObserved
    : null;
  const end = alias.lastObserved
    ? alias.lastObserved.length === 4
      ? `${alias.lastObserved}-12-31`
      : alias.lastObserved.length === 7
        ? `${alias.lastObserved}-31`
        : alias.lastObserved
    : null;
  return (!start || start <= point) && (!end || end >= point);
}

export function relationshipPeriod(relationship: LineageRelationship): string {
  if (!relationship.startDate && !relationship.endDate) return "Period not established";
  if (relationship.startDate && relationship.endDate) {
    return `${formatPartialDate(relationship.startDate)}–${formatPartialDate(relationship.endDate)}`;
  }
  if (relationship.startDate) return `From ${formatPartialDate(relationship.startDate)}`;
  return `Until ${formatPartialDate(relationship.endDate)}`;
}
