import type {
  PostLifecycleStatus,
  ScheduledCampaignItem,
  SocialPlatform,
} from "./types";

export type PublishWebhookAdapter = (
  item: ScheduledCampaignItem
) => Promise<{ ok: true } | { ok: false; error: string }>;

/**
 * Deterministic social campaign queue managing draft -> scheduled -> published / failed
 * transitions, due-item batch dispatching, and retry state recovery.
 */
export class SocialQueueEngine {
  private items: ScheduledCampaignItem[] = [];
  private seq = 1;

  constructor(initial: ReadonlyArray<ScheduledCampaignItem> = []) {
    this.items = structuredClone(initial) as ScheduledCampaignItem[];
  }

  public enqueue(
    input: {
      title?: string;
      rawContent: string;
      platforms: ReadonlyArray<SocialPlatform>;
      scheduledAtMs?: number | null;
    },
    nowMs = Date.now()
  ): ScheduledCampaignItem {
    const content = input.rawContent.trim();
    if (!content) {
      throw new Error("Campaign post content must not be empty");
    }
    if (input.platforms.length === 0) {
      throw new Error("Select at least one target social platform");
    }

    const isScheduled =
      input.scheduledAtMs !== undefined && input.scheduledAtMs !== null;
    const status: PostLifecycleStatus = isScheduled ? "scheduled" : "draft";

    const item: ScheduledCampaignItem = {
      id: `post_${nowMs.toString(36)}_${this.seq++}`,
      title: (input.title ?? "").trim() || content.slice(0, 42),
      rawContent: content,
      platforms: Array.from(new Set(input.platforms)),
      scheduledAtMs: isScheduled ? input.scheduledAtMs! : nowMs,
      status,
      attempts: 0,
      lastError: null,
      createdAtMs: nowMs,
      publishedAtMs: null,
    };

    this.items.push(item);
    return structuredClone(item);
  }

  public reschedule(id: string, newTimeMs: number): ScheduledCampaignItem {
    const item = this.requireItem(id);
    item.scheduledAtMs = newTimeMs;
    item.status = "scheduled";
    item.lastError = null;
    return structuredClone(item);
  }

  public remove(id: string): boolean {
    const before = this.items.length;
    this.items = this.items.filter((i) => i.id !== id);
    return this.items.length < before;
  }

  /**
   * Dispatches all `scheduled` posts whose `scheduledAtMs <= nowMs` through `adapter`.
   */
  public async dispatchDue(
    nowMs = Date.now(),
    adapter: PublishWebhookAdapter = async () => ({ ok: true })
  ): Promise<{ published: string[]; failed: string[] }> {
    const due = this.items
      .filter((i) => i.status === "scheduled" && i.scheduledAtMs <= nowMs)
      .sort((a, b) => a.scheduledAtMs - b.scheduledAtMs);

    const published: string[] = [];
    const failed: string[] = [];

    for (const item of due) {
      item.attempts += 1;
      const outcome = await adapter(structuredClone(item));
      if (outcome.ok) {
        item.status = "published";
        item.publishedAtMs = nowMs;
        item.lastError = null;
        published.push(item.id);
      } else {
        item.status = "failed";
        item.lastError = outcome.error;
        failed.push(item.id);
      }
    }

    return { published, failed };
  }

  public retryFailed(id: string, nextAttemptMs = Date.now()): ScheduledCampaignItem {
    const item = this.requireItem(id);
    if (item.status !== "failed") {
      throw new Error(`Item '${id}' is not in failed state`);
    }
    item.status = "scheduled";
    item.scheduledAtMs = nextAttemptMs;
    return structuredClone(item);
  }

  public list(statusFilter?: PostLifecycleStatus): ScheduledCampaignItem[] {
    const base = statusFilter
      ? this.items.filter((i) => i.status === statusFilter)
      : this.items;
    return [...base]
      .sort((a, b) => a.scheduledAtMs - b.scheduledAtMs)
      .map((i) => structuredClone(i));
  }

  public exportJson(): string {
    return JSON.stringify(this.items, null, 2);
  }

  private requireItem(id: string): ScheduledCampaignItem {
    const item = this.items.find((i) => i.id === id);
    if (!item) throw new Error(`Queue item '${id}' not found`);
    return item;
  }
}
