import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import { z } from "zod";

const IndexEntrySchema = z.object({
  filename: z.string().min(1),
  chat_id: z.union([z.string(), z.number()]).optional(),
  raw_url: z.string().optional(),
  message_count: z.number().int().nonnegative().optional()
});

const IndexSchema = z.object({
  last_updated: z.string().optional(),
  statistics: z.object({
    total_groups: z.number().int().nonnegative(),
    total_chats: z.number().int().nonnegative(),
    total_messages: z.number().int().nonnegative()
  }),
  groups: z.record(
    z.string(),
    z.object({ chats: z.array(IndexEntrySchema) })
  )
});

const ConversationSchema = z.object({
  chat_id: z.union([z.string(), z.number()]).transform(String),
  messages: z.array(z.unknown())
});

const MessageSchema = z.object({
  party: z.string().min(1),
  content: z.string(),
  timestamp: z.string().nullish()
});

export interface ArchiveMessage {
  sequence: number;
  party: string;
  content: string;
  timestamp: string;
}

export interface Conversation {
  actorName: string;
  actorSlug: string;
  slug: string;
  chatId: string;
  filename: string;
  sourceUrl: string | null;
  indexedMessageCount: number | null;
  messages: ArchiveMessage[];
  parties: string[];
  date: Date | null;
  dateIso: string | null;
  year: string;
  path: string;
}

export interface Actor {
  name: string;
  slug: string;
  conversations: Conversation[];
  messageCount: number;
  firstDate: Date | null;
  latestDate: Date | null;
  parties: string[];
  path: string;
}

export interface DatasetIssue {
  source: string;
  reason: string;
}

export interface ArchiveDataset {
  actors: Actor[];
  conversations: Conversation[];
  issues: DatasetIssue[];
  sourceRoot: string;
  sourceUpdatedAt: Date | null;
  sourceStatistics: z.infer<typeof IndexSchema>["statistics"];
  statistics: {
    actors: number;
    conversations: number;
    messages: number;
    datedConversations: number;
  };
  years: string[];
}

function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "record";
}

function shortHash(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 8);
}

function uniqueSlug(preferred: string, identity: string, used: Set<string>): string {
  let slug = slugify(preferred);
  if (used.has(slug)) slug = `${slug}-${shortHash(identity)}`;
  used.add(slug);
  return slug;
}

function dateFromRecord(filename: string, chatId: string): Date | null {
  const match = `${filename} ${chatId}`.match(/(?:19|20)\d{6}/);
  if (!match) return null;
  const raw = match[0];
  const year = Number(raw.slice(0, 4));
  const month = Number(raw.slice(4, 6));
  const day = Number(raw.slice(6, 8));
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) return null;
  return date;
}

function safeDate(value: string | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value.endsWith("Z") ? value : `${value}Z`);
  return Number.isNaN(date.valueOf()) ? null : date;
}

function findDatasetRoot(): string {
  const candidates = [resolve(process.cwd(), "data/ransomchats"), process.cwd()];
  const found = candidates.find((candidate) => existsSync(resolve(candidate, "chat_index.json")));
  if (!found) {
    throw new Error("Ransomchats dataset not found. Expected data/ransomchats/chat_index.json or ./chat_index.json.");
  }
  return found;
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8")) as unknown;
}

function loadDataset(): ArchiveDataset {
  const sourceRoot = findDatasetRoot();
  const parsedIndex = IndexSchema.safeParse(readJson(resolve(sourceRoot, "chat_index.json")));
  if (!parsedIndex.success) {
    throw new Error(`Invalid Ransomchats index: ${parsedIndex.error.message}`);
  }

  const issues: DatasetIssue[] = [];
  const actors: Actor[] = [];
  const conversations: Conversation[] = [];
  const actorSlugs = new Set<string>();

  for (const [actorName, group] of Object.entries(parsedIndex.data.groups)) {
    const actorSlug = uniqueSlug(actorName, actorName, actorSlugs);
    const conversationSlugs = new Set<string>();
    const actorConversations: Conversation[] = [];

    for (const entry of group.chats) {
      const sourcePath = resolve(sourceRoot, actorName, entry.filename);
      const allowedPrefix = `${sourceRoot}${sep}`;
      if (!sourcePath.startsWith(allowedPrefix)) {
        issues.push({ source: `${actorName}/${entry.filename}`, reason: "Unsafe source path rejected" });
        continue;
      }

      let raw: unknown;
      try {
        raw = readJson(sourcePath);
      } catch (error) {
        issues.push({
          source: `${actorName}/${entry.filename}`,
          reason: error instanceof Error ? error.message : "Unreadable JSON"
        });
        continue;
      }

      const parsedConversation = ConversationSchema.safeParse(raw);
      if (!parsedConversation.success) {
        issues.push({ source: `${actorName}/${entry.filename}`, reason: "Conversation schema rejected" });
        continue;
      }

      const messages: ArchiveMessage[] = [];
      parsedConversation.data.messages.forEach((candidate, position) => {
        const parsedMessage = MessageSchema.safeParse(candidate);
        if (!parsedMessage.success || parsedMessage.data.content.trim().length === 0) {
          issues.push({
            source: `${actorName}/${entry.filename}#message-${position + 1}`,
            reason: "Malformed or empty message skipped"
          });
          return;
        }
        messages.push({
          sequence: position + 1,
          party: parsedMessage.data.party.trim() || "Unknown party",
          content: parsedMessage.data.content,
          timestamp: parsedMessage.data.timestamp?.trim() ?? ""
        });
      });

      if (messages.length === 0) {
        issues.push({ source: `${actorName}/${entry.filename}`, reason: "Conversation has no valid messages" });
        continue;
      }

      const chatId = parsedConversation.data.chat_id.trim() || entry.chat_id?.toString() || entry.filename.replace(/\.json$/i, "");
      const filenameId = entry.filename.replace(/\.json$/i, "");
      const slug = uniqueSlug(filenameId, `${actorName}/${entry.filename}/${chatId}`, conversationSlugs);
      const date = dateFromRecord(entry.filename, chatId);
      const parties = [...new Set(messages.map((message) => message.party))].sort((a, b) => a.localeCompare(b));
      const sourceUrl = entry.raw_url && /^https:\/\/raw\.githubusercontent\.com\/Casualtek\/Ransomchats\//.test(entry.raw_url)
        ? entry.raw_url
        : null;
      const conversation: Conversation = {
        actorName,
        actorSlug,
        slug,
        chatId,
        filename: entry.filename,
        sourceUrl,
        indexedMessageCount: entry.message_count ?? null,
        messages,
        parties,
        date,
        dateIso: date ? date.toISOString().slice(0, 10) : null,
        year: date ? String(date.getUTCFullYear()) : "Unknown",
        path: `/negotiations/${actorSlug}/${slug}/`
      };
      actorConversations.push(conversation);
      conversations.push(conversation);
    }

    actorConversations.sort((a, b) => (b.date?.valueOf() ?? -1) - (a.date?.valueOf() ?? -1) || a.filename.localeCompare(b.filename));
    const dated = actorConversations.filter((conversation) => conversation.date !== null);
    actors.push({
      name: actorName,
      slug: actorSlug,
      conversations: actorConversations,
      messageCount: actorConversations.reduce((sum, conversation) => sum + conversation.messages.length, 0),
      firstDate: dated.at(-1)?.date ?? null,
      latestDate: dated[0]?.date ?? null,
      parties: [...new Set(actorConversations.flatMap((conversation) => conversation.parties))].sort((a, b) => a.localeCompare(b)),
      path: `/actors/${actorSlug}/`
    });
  }

  actors.sort((a, b) => a.name.localeCompare(b.name));
  conversations.sort((a, b) => (b.date?.valueOf() ?? -1) - (a.date?.valueOf() ?? -1) || a.actorName.localeCompare(b.actorName));
  const years = [...new Set(conversations.map((conversation) => conversation.year))]
    .sort((a, b) => a === "Unknown" ? 1 : b === "Unknown" ? -1 : Number(b) - Number(a));

  return {
    actors,
    conversations,
    issues,
    sourceRoot,
    sourceUpdatedAt: safeDate(parsedIndex.data.last_updated),
    sourceStatistics: parsedIndex.data.statistics,
    statistics: {
      actors: actors.length,
      conversations: conversations.length,
      messages: conversations.reduce((sum, conversation) => sum + conversation.messages.length, 0),
      datedConversations: conversations.filter((conversation) => conversation.date !== null).length
    },
    years
  };
}

let cachedDataset: ArchiveDataset | undefined;

export function getDataset(): ArchiveDataset {
  cachedDataset ??= loadDataset();
  return cachedDataset;
}
