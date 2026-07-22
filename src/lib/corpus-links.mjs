export const NOTE_FAMILY_TO_NEGOTIATION_ACTOR = Object.freeze({
  akira: "akira",
  avaddon: "avaddon",
  avoslocker: "avos",
  blackbasta: "blackbasta",
  blackmatter: "blackmatter",
  cloak: "cloak",
  conti: "conti",
  darkside: "darkside",
  dragonforce: "dragonforce",
  fog: "fog",
  hive: "hive",
  hunters: "hunters-international",
  kairos: "kairos",
  lockbit: "lockbit3-0",
  mallox: "mallox",
  nightspire: "nightspire",
  noescape: "noescape",
  qilin: "qilin",
  ransomhub: "ransomhub",
  ranzy: "ranzy",
  revil: "revil",
  trinity: "trinity"
});

export function negotiationActorSlugForNoteFamily(familySlug) {
  return NOTE_FAMILY_TO_NEGOTIATION_ACTOR[familySlug] ?? null;
}

export function noteFamilySlugForNegotiationActor(actorSlug) {
  for (const [familySlug, mappedActorSlug] of Object.entries(NOTE_FAMILY_TO_NEGOTIATION_ACTOR)) {
    if (mappedActorSlug === actorSlug) return familySlug;
  }
  return null;
}
