import type { APIRoute } from "astro";
import { getDataset } from "../lib/dataset";
import { getLineageDataset } from "../lib/lineage/load";
import { getRansomwareNotesDataset } from "../lib/ransomware-notes";

export const GET: APIRoute = ({ site }) => {
  const dataset = getDataset();
  const notesDataset = getRansomwareNotesDataset();
  const lineageDataset = getLineageDataset();
  const paths = [
    "/",
    "/actors/",
    "/lineage/",
    "/records/",
    "/search/",
    "/notes/",
    "/notes/search/",
    "/about/",
    "/methodology/",
    "/attribution/",
    "/legal/",
    "/contact/",
    "/updates/",
    ...dataset.actors.map((actor) => actor.path),
    ...lineageDataset.actors
      .filter((actor) => !actor.archiveActorSlug)
      .map((actor) => `/lineage/${actor.actorSlug}/`),
    ...dataset.conversations.map((conversation) => conversation.path),
    ...notesDataset.families.map((family) => family.path),
    ...notesDataset.notes.map((note) => note.path)
  ];
  const origin = site ?? new URL("https://extortion.wiki");
  const items = paths.map((path) => `<url><loc>${new URL(path, origin).href}</loc></url>`).join("");
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${items}</urlset>`, {
    headers: { "Content-Type": "application/xml; charset=utf-8" }
  });
};
