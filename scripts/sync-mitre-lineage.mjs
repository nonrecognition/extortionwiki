import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const projectRoot = process.cwd();
const mappingPath = resolve(projectRoot, "data/mappings/mitre-actors.json");
const outputPath = resolve(projectRoot, "data/generated/mitre-lineage.json");
const mapping = JSON.parse(await (await import("node:fs/promises")).readFile(mappingPath, "utf8"));
const releaseTag = mapping.releaseTag;
const attackVersion = mapping.attackVersion;
const sourceUrl = `https://raw.githubusercontent.com/mitre-attack/attack-stix-data/${releaseTag}/enterprise-attack/enterprise-attack.json`;

const response = await fetch(sourceUrl, {
  headers: { "user-agent": "extortion.wiki-mitre-lineage-sync/1.0" },
  redirect: "follow"
});
if (!response.ok) {
  throw new Error(`MITRE ATT&CK synchronization failed: ${response.status} ${response.statusText}`);
}

const bundle = await response.json();
if (!bundle || !Array.isArray(bundle.objects)) {
  throw new Error("MITRE ATT&CK synchronization failed: malformed STIX bundle.");
}

const objectsById = new Map(bundle.objects.map((object) => [object.id, object]));

function externalId(object) {
  return object?.external_references?.find((reference) =>
    typeof reference?.external_id === "string" && /^(?:G|S|T|C)\d{4}(?:\.\d{3})?$/.test(reference.external_id)
  )?.external_id ?? null;
}

function attackUrl(id, type) {
  const pathId = id.startsWith("T") && id.includes(".") ? id.replace(".", "/") : id;
  const directory = type === "intrusion-set"
    ? "groups"
    : type === "campaign"
      ? "campaigns"
      : type === "attack-pattern"
        ? "techniques"
        : "software";
  return `https://attack.mitre.org/${directory}/${pathId}/`;
}

function cleanDescription(value) {
  return String(value ?? "")
    .replace(/\[(?:[^\]]+)\]\([^)]+\)/g, "")
    .replace(/\^\[[^\]]+\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function relatedObjects(group) {
  return bundle.objects
    .filter((object) =>
      object.type === "relationship" &&
      object.relationship_type === "uses" &&
      object.source_ref === group.id &&
      object.revoked !== true &&
      object.x_mitre_deprecated !== true
    )
    .map((relationship) => objectsById.get(relationship.target_ref))
    .filter((object) => object && object.revoked !== true && object.x_mitre_deprecated !== true);
}

function summaryObject(object) {
  const id = externalId(object);
  if (!id) return null;
  return { id, name: object.name, url: attackUrl(id, object.type) };
}

const requestedGroupIds = mapping.mappings
  .filter((entry) => entry.mappingStatus !== "not-mapped")
  .map((entry) => entry.mitreGroupId);

const groups = requestedGroupIds.map((mitreGroupId) => {
  const group = bundle.objects.find((object) =>
    object.type === "intrusion-set" &&
    object.revoked !== true &&
    object.x_mitre_deprecated !== true &&
    externalId(object) === mitreGroupId
  );
  if (!group) throw new Error(`MITRE group ${mitreGroupId} is missing from ${releaseTag}.`);

  const related = relatedObjects(group);
  const software = related
    .filter((object) => object.type === "malware" || object.type === "tool")
    .map(summaryObject)
    .filter(Boolean)
    .sort((left, right) => left.id.localeCompare(right.id));
  const campaigns = related
    .filter((object) => object.type === "campaign")
    .map(summaryObject)
    .filter(Boolean)
    .sort((left, right) => left.id.localeCompare(right.id));
  const techniques = related
    .filter((object) => object.type === "attack-pattern")
    .map(summaryObject)
    .filter(Boolean)
    .sort((left, right) => left.id.localeCompare(right.id));
  const groupId = externalId(group);

  return {
    mitreGroupId: groupId,
    name: group.name,
    aliases: (group.aliases ?? []).filter((alias) => alias !== group.name).sort((a, b) => a.localeCompare(b)),
    description: cleanDescription(group.description),
    url: attackUrl(groupId, group.type),
    version: group.x_mitre_version ?? null,
    modifiedAt: group.modified ?? null,
    software,
    campaigns,
    techniques
  };
});

const synchronizedAt = new Date().toISOString();
const output = {
  schemaVersion: 1,
  source: {
    repository: mapping.sourceRepository,
    releaseTag,
    attackVersion,
    synchronizedAt
  },
  groups
};

await writeFile(outputPath, `${JSON.stringify(output, null, 2)}\n`, "utf8");
console.log(`MITRE lineage synchronized: ATT&CK ${attackVersion}, ${groups.length} group(s), ${groups.reduce((sum, group) => sum + group.software.length, 0)} software link(s), ${groups.reduce((sum, group) => sum + group.campaigns.length, 0)} campaign link(s), ${groups.reduce((sum, group) => sum + group.techniques.length, 0)} technique link(s).`);
