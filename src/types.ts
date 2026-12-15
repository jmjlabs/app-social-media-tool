export type SocialPlatform = "x" | "bluesky" | "mastodon" | "linkedin";
export type PostLifecycleStatus = "draft" | "scheduled" | "published" | "failed";

export interface PlatformSpec {
  id: SocialPlatform;
  label: string;
  maxWeight: number;
  /** Fixed URL weight if platform wraps links (e.g., 23 on X), or null for raw URL length */
  fixedUrlWeight: number | null;
  /** Whether wide CJK/Emoji code points count as weight 2 (X/Twitter weighted tweet spec) */
  doubleWeightWideGlyphs: boolean;
}

export interface WeightMeasurement {
  platform: SocialPlatform;
  weightedLength: number;
  maxWeight: number;
  remaining: number;
  withinLimit: boolean;
  detectedUrls: string[];
  hashtags: string[];
}

export interface ThreadPostPart {
  index: number;
  total: number;
  text: string;
  weightedLength: number;
  maxWeight: number;
}

export interface UtmParams {
  source: string;
  medium: string;
  campaign: string;
  content?: string;
}

export interface ScheduledCampaignItem {
  id: string;
  title: string;
  rawContent: string;
  platforms: SocialPlatform[];
  scheduledAtMs: number;
  status: PostLifecycleStatus;
  attempts: number;
  lastError: string | null;
  createdAtMs: number;
  publishedAtMs: number | null;
}
