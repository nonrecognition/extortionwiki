import { getPublishedSeizureRecords } from "../../../lib/seizures/load";

function csv(value: string): string {
  const spreadsheetSafe = /^[=+\-@]/u.test(value) ? `'${value}` : value;
  return `"${spreadsheetSafe.replaceAll('"', '""')}"`;
}

export function getStaticPaths() {
  return getPublishedSeizureRecords().map((record) => ({ params: { record: record.slug }, props: { record } }));
}

export function GET({ props }: { props: { record: ReturnType<typeof getPublishedSeizureRecords>[number] } }) {
  const rows = [
    "raw,normalized,is_onion",
    ...props.record.affectedDomains.map((domain) => [
      csv(domain.raw),
      csv(domain.normalized),
      domain.isOnion ? "true" : "false"
    ].join(","))
  ];
  return new Response(rows.join("\n") + "\n", {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${props.record.slug}-domains.csv"`
    }
  });
}
