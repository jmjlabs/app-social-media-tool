import { describe, expect, test } from "bun:test";
import { SocialQueueEngine } from "../src/scheduler-queue";
import {
  measurePlatformText,
  rewriteContentUrlsWithUtm,
  splitIntoPlatformThread,
} from "../src/text-budget";

describe("Platform Weighted Character Accounting & UTM Attribution", () => {
  test("normalizes URLs to 23 chars on X and double-weights CJK/Emoji glyphs accurately", () => {
    const longUrl = "https://jmjlabs.github.io/architecture/extremely-long-url-path-segment/2026?foo=bar";
    // On X: "Check " (6) + URL (23) + " 🚀" (space 1 + rocket emoji 2) = 32 weighted chars!
    const xMeasure = measurePlatformText(`Check ${longUrl} 🚀 #Systems`, "x");
    expect(xMeasure.detectedUrls).toEqual([longUrl]);
    expect(xMeasure.hashtags).toEqual(["systems"]);
    // "Check " (6) + 23 + " " (1) + "🚀" (2) + " #Systems" (9) = 41
    expect(xMeasure.weightedLength).toBe(41);

    // On LinkedIn: raw URL length is counted without 23-char shortener normalization
    const liMeasure = measurePlatformText(`Check ${longUrl}`, "linkedin");
    expect(liMeasure.weightedLength).toBe(6 + longUrl.length);
  });

  test("injects UTM query parameters while preserving existing params and hash anchors", () => {
    const input = "Read https://jmjlabs.io/post?id=7#benchmarks for details.";
    const tagged = rewriteContentUrlsWithUtm(input, {
      source: "x",
      medium: "thread",
      campaign: "q4_arch",
    });
    expect(tagged).toContain("id=7");
    expect(tagged).toContain("utm_source=x");
    expect(tagged).toContain("utm_medium=thread");
    expect(tagged).toContain("utm_campaign=q4_arch");
    expect(tagged).toContain("#benchmarks");
  });
});

describe("Budget-Safe Thread Splitter & Campaign Dispatch Queue", () => {
  test("splits multi-paragraph prose into numbered (i/N) posts that strictly never exceed maxWeight", () => {
    const longEssay = Array.from(
      { length: 18 },
      (_, i) => `Sentence ${i + 1} explains how append-only logs simplify crash recovery.`
    ).join(" ");

    const xThread = splitIntoPlatformThread(longEssay, "x", true);
    expect(xThread.length).toBeGreaterThanOrEqual(4);

    for (const part of xThread) {
      expect(part.weightedLength).toBeLessThanOrEqual(280);
      expect(part.text.endsWith(`(${part.index}/${xThread.length})`)).toBe(true);
    }
  });

  test("transitions scheduled posts through published and failed/retry states deterministically", async () => {
    const q = new SocialQueueEngine();
    const p1 = q.enqueue(
      { rawContent: "First scheduled release note", platforms: ["x", "bluesky"], scheduledAtMs: 5000 },
      1000
    );
    const p2 = q.enqueue(
      { rawContent: "Future post", platforms: ["linkedin"], scheduledAtMs: 20_000 },
      1000
    );

    // At t = 6000, only p1 is due; simulate transient upstream failure first
    const run1 = await q.dispatchDue(6000, async () => ({
      ok: false,
      error: "Upstream 503",
    }));
    expect(run1.failed).toEqual([p1.id]);
    expect(q.list("failed")[0]?.lastError).toBe("Upstream 503");

    // Re-arm failed item for retry at t = 7000 and succeed
    q.retryFailed(p1.id, 7000);
    const run2 = await q.dispatchDue(7500, async () => ({ ok: true }));
    expect(run2.published).toEqual([p1.id]);
    expect(q.list("published")).toHaveLength(1);
    expect(q.list("scheduled").map((x) => x.id)).toEqual([p2.id]);
  });
});
