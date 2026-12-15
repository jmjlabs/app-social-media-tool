import type {
  PlatformSpec,
  SocialPlatform,
  ThreadPostPart,
  UtmParams,
  WeightMeasurement,
} from "./types";

export const PLATFORM_SPECS: Record<SocialPlatform, PlatformSpec> = {
  x: {
    id: "x",
    label: "X (280 Weighted)",
    maxWeight: 280,
    fixedUrlWeight: 23,
    doubleWeightWideGlyphs: true,
  },
  bluesky: {
    id: "bluesky",
    label: "Bluesky (300 Graphemes)",
    maxWeight: 300,
    fixedUrlWeight: null,
    doubleWeightWideGlyphs: false,
  },
  mastodon: {
    id: "mastodon",
    label: "Mastodon (500 Chars)",
    maxWeight: 500,
    fixedUrlWeight: 23,
    doubleWeightWideGlyphs: false,
  },
  linkedin: {
    id: "linkedin",
    label: "LinkedIn (3,000 Chars)",
    maxWeight: 3000,
    fixedUrlWeight: null,
    doubleWeightWideGlyphs: false,
  },
};

const URL_REGEX = /https?:\/\/[^\s)]+/gi;
const HASHTAG_REGEX = /(?:^|\s)#([a-zA-Z0-9_]{1,50})/g;

function codePointWeight(cp: number, doubleWide: boolean): number {
  if (!doubleWide) return 1;
  // Twitter/X v3 weighted ranges: Latin-1 / general punctuation <= U+10FF = 1, wider scripts & emojis = 2
  if (
    (cp >= 0x0000 && cp <= 0x10ff) ||
    (cp >= 0x2000 && cp <= 0x200d) ||
    (cp >= 0x2010 && cp <= 0x201f) ||
    (cp >= 0x2032 && cp <= 0x2037)
  ) {
    return 1;
  }
  return 2;
}

function measurePlainSpanWeight(span: string, doubleWide: boolean): number {
  const normalized = span.normalize("NFC");
  let weight = 0;
  for (const ch of normalized) {
    const cp = ch.codePointAt(0) ?? 0;
    weight += codePointWeight(cp, doubleWide);
  }
  return weight;
}

/**
 * Measures exact platform-specific character weight, normalizing HTTP(S) URLs
 * to fixed 23-char t.co/Mastodon weights where applicable and double-weighting
 * CJK/Emoji glyphs on X.
 */
export function measurePlatformText(
  text: string,
  platform: SocialPlatform
): WeightMeasurement {
  const spec = PLATFORM_SPECS[platform];
  const detectedUrls: string[] = [];
  let totalWeight = 0;
  let cursor = 0;

  URL_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = URL_REGEX.exec(text)) !== null) {
    if (match.index > cursor) {
      totalWeight += measurePlainSpanWeight(
        text.slice(cursor, match.index),
        spec.doubleWeightWideGlyphs
      );
    }
    const urlStr = match[0];
    detectedUrls.push(urlStr);
    totalWeight +=
      spec.fixedUrlWeight !== null
        ? spec.fixedUrlWeight
        : measurePlainSpanWeight(urlStr, spec.doubleWeightWideGlyphs);
    cursor = match.index + urlStr.length;
  }

  if (cursor < text.length) {
    totalWeight += measurePlainSpanWeight(
      text.slice(cursor),
      spec.doubleWeightWideGlyphs
    );
  }

  const hashtags: string[] = [];
  HASHTAG_REGEX.lastIndex = 0;
  let hm: RegExpExecArray | null;
  while ((hm = HASHTAG_REGEX.exec(text)) !== null) {
    if (hm[1]) hashtags.push(hm[1].toLowerCase());
  }

  return {
    platform,
    weightedLength: totalWeight,
    maxWeight: spec.maxWeight,
    remaining: spec.maxWeight - totalWeight,
    withinLimit: totalWeight <= spec.maxWeight,
    detectedUrls,
    hashtags: Array.from(new Set(hashtags)),
  };
}

/**
 * Injects normalized `utm_*` attribution query parameters into every `http(s)://` link
 * inside `content`, preserving existing query params and URL hash fragments.
 */
export function rewriteContentUrlsWithUtm(content: string, utm: UtmParams): string {
  const source = utm.source.trim();
  const medium = utm.medium.trim();
  const campaign = utm.campaign.trim();
  if (!source && !medium && !campaign) return content;

  return content.replace(URL_REGEX, (rawUrl) => {
    try {
      const parsed = new URL(rawUrl);
      if (source) parsed.searchParams.set("utm_source", source);
      if (medium) parsed.searchParams.set("utm_medium", medium);
      if (campaign) parsed.searchParams.set("utm_campaign", campaign);
      if (utm.content?.trim()) parsed.searchParams.set("utm_content", utm.content.trim());
      return parsed.toString();
    } catch {
      return rawUrl;
    }
  });
}

function splitLongTokenToFit(
  token: string,
  budget: number,
  platform: SocialPlatform
): string[] {
  const pieces: string[] = [];
  let acc = "";
  for (const ch of token) {
    const candidate = acc + ch;
    if (
      acc.length > 0 &&
      measurePlatformText(candidate, platform).weightedLength > budget
    ) {
      pieces.push(acc);
      acc = ch;
    } else {
      acc = candidate;
    }
  }
  if (acc) pieces.push(acc);
  return pieces;
}

/**
 * Splits long-form copy into numbered thread posts (` (1/N)`), accounting for the exact
 * character weight of the numbering suffix itself so NO post ever overflows `maxWeight`.
 * Explicit `
---
` markers force intentional thread breaks.
 */
export function splitIntoPlatformThread(
  rawText: string,
  platform: SocialPlatform,
  includeNumbering = true
): ThreadPostPart[] {
  const spec = PLATFORM_SPECS[platform];
  const normalized = rawText.replace(/\r\n/g, "\n").trim();
  if (!normalized) {
    return [
      {
        index: 1,
        total: 1,
        text: "",
        weightedLength: 0,
        maxWeight: spec.maxWeight,
      },
    ];
  }

  // Fast path: single post fits without splitting (and has no manual `---` break)
  const manualSections = normalized
    .split(/\n---\n/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  if (manualSections.length === 1) {
    const singleMeasure = measurePlatformText(manualSections[0]!, platform);
    if (singleMeasure.withinLimit) {
      return [
        {
          index: 1,
          total: 1,
          text: manualSections[0]!,
          weightedLength: singleMeasure.weightedLength,
          maxWeight: spec.maxWeight,
        },
      ];
    }
  }

  // Reserve conservative suffix margin ` (99/99)` = 8 chars during greedy packing
  const suffixReserve = includeNumbering ? 9 : 0;
  const effectiveBudget = Math.max(20, spec.maxWeight - suffixReserve);

  const rawDraftParts: string[] = [];

  for (const section of manualSections) {
    // Tokenize into sentence-preferring chunks, falling back to words
    const tokens = section.split(/(\s+)/).filter((t) => t.length > 0);
    let current = "";

    for (const tok of tokens) {
      if (!current && /^\s+$/.test(tok)) continue;

      const candidate = current + tok;
      if (measurePlatformText(candidate, platform).weightedLength <= effectiveBudget) {
        current = candidate;
        continue;
      }

      if (current.trim().length > 0) {
        rawDraftParts.push(current.trim());
        current = "";
      }

      const trimmedTok = tok.trim();
      if (!trimmedTok) continue;

      if (measurePlatformText(trimmedTok, platform).weightedLength <= effectiveBudget) {
        current = trimmedTok;
      } else {
        const subChunks = splitLongTokenToFit(trimmedTok, effectiveBudget, platform);
        for (let i = 0; i < subChunks.length - 1; i++) {
          rawDraftParts.push(subChunks[i]!);
        }
        current = subChunks[subChunks.length - 1] ?? "";
      }
    }

    if (current.trim().length > 0) {
      rawDraftParts.push(current.trim());
    }
  }

  const total = rawDraftParts.length;
  return rawDraftParts.map((body, idx) => {
    const text =
      includeNumbering && total > 1 ? `${body} (${idx + 1}/${total})` : body;
    const m = measurePlatformText(text, platform);
    return {
      index: idx + 1,
      total,
      text,
      weightedLength: m.weightedLength,
      maxWeight: spec.maxWeight,
    };
  });
}
