import { getPublishedSeizureRecords } from "../../../lib/seizures/load";

export function getStaticPaths() {
  return getPublishedSeizureRecords().map((record) => ({ params: { record: record.slug }, props: { record } }));
}

export function GET({ props }: { props: { record: ReturnType<typeof getPublishedSeizureRecords>[number] } }) {
  const body = JSON.stringify({
    archiveId: props.record.id,
    title: props.record.title,
    upstreamRecordUrl: props.record.upstreamRecordUrl,
    domains: props.record.affectedDomains
  }, null, 2) + "\n";
  return new Response(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${props.record.slug}-domains.json"`
    }
  });
}
