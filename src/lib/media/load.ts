import mediaSource from "../../../data/media/actor-media.json";
import rejectedSource from "../../../data/media/rejected-media.json";
import { ActorMediaDatasetSchema, RejectedMediaDatasetSchema } from "./schema.mjs";
import type {
  ActorMediaRecord,
  FallbackMediaRecord,
  RejectedMediaCandidate
} from "./schema";

export interface ActorMediaDataset {
  schemaVersion: number;
  reviewedAt: string;
  policy: {
    hotlinking: false;
    aiGeneratedMedia: false;
    governmentHostingAutomaticallyApproved: false;
    editorialReviewIsRightsClaim: false;
  };
  media: ActorMediaRecord[];
  fallbacks: FallbackMediaRecord[];
  rejected: RejectedMediaCandidate[];
}

let cachedMedia: ActorMediaDataset | undefined;

export function getActorMediaDataset(): ActorMediaDataset {
  if (!cachedMedia) {
    const published = ActorMediaDatasetSchema.safeParse(mediaSource);
    const rejected = RejectedMediaDatasetSchema.safeParse(rejectedSource);
    if (!published.success) {
      throw new Error(`Invalid actor-media dataset: ${published.error.message}`);
    }
    if (!rejected.success) {
      throw new Error(`Invalid rejected-media dataset: ${rejected.error.message}`);
    }
    cachedMedia = {
      ...(published.data as Omit<ActorMediaDataset, "rejected">),
      rejected: rejected.data.candidates as RejectedMediaCandidate[]
    };
  }
  return cachedMedia;
}

export function getMediaForActor(actorId: string): ActorMediaRecord[] {
  return getActorMediaDataset().media.filter((media) => media.actorIds.includes(actorId));
}

export function getMediaForEvent(eventId: string): ActorMediaRecord[] {
  return getActorMediaDataset().media.filter((media) => media.eventIds.includes(eventId));
}

export function getUniversalFallbackMedia(): FallbackMediaRecord {
  const fallback = getActorMediaDataset().fallbacks[0];
  if (!fallback) throw new Error("Missing universal fallback media.");
  return fallback;
}

export type MediaSelection =
  | { kind: "documentary"; media: ActorMediaRecord }
  | { kind: "fallback"; media: FallbackMediaRecord };

export function selectPreferredMedia(media: ActorMediaRecord[]): MediaSelection {
  const documentary = media.find((record) =>
    record.reviewStatus === "approved" &&
    record.aiGenerated === false
  );
  return documentary
    ? { kind: "documentary", media: documentary }
    : { kind: "fallback", media: getUniversalFallbackMedia() };
}
