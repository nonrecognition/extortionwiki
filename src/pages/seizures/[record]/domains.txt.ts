import { getPublishedSeizureRecords } from "../../../lib/seizures/load";

export function getStaticPaths() {
  return getPublishedSeizureRecords().map((record) => ({ params: { record: record.slug }, props: { record } }));
}

export function GET({ props }: { props: { record: ReturnType<typeof getPublishedSeizureRecords>[number] } }) {
  const body = props.record.affectedDomains.map((domain) => domain.raw).join("\n") + "\n";
  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="${props.record.slug}-domains.txt"`
    }
  });
}
