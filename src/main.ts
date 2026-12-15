import { SocialQueueEngine } from "./scheduler-queue";
import {
  measurePlatformText,
  rewriteContentUrlsWithUtm,
  splitIntoPlatformThread,
} from "./text-budget";
import type { ScheduledCampaignItem, SocialPlatform } from "./types";

const STORAGE_KEY = "jmjlabs.app-social-media-tool.queue.v1";

const STARTER_COPY = `Shipping deterministic single-binary services in 2026: decoupling pure domain state engines from network & storage adapters cuts integration test runtimes from minutes to milliseconds. https://jmjlabs.github.io/field-notes/determinism #systems #architecture

---

When every state transition accepts an explicit logical clock timestamp (nowMs), TTL expirations, token-bucket refills, and retry schedules become 100% reproducible without flaky sleep() calls.`;

function loadSavedQueue(): ScheduledCampaignItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as ScheduledCampaignItem[]) : [];
  } catch {
    return [];
  }
}

function persistQueue(engine: SocialQueueEngine): void {
  try {
    localStorage.setItem(STORAGE_KEY, engine.exportJson());
  } catch {
    // Ignore sandbox storage errors
  }
}

function bootstrap(): void {
  const initial = loadSavedQueue();
  const queue = new SocialQueueEngine(initial);
  if (queue.list().length === 0) {
    queue.enqueue({
      title: "SQLite WAL Throughput Thread",
      rawContent: STARTER_COPY,
      platforms: ["x", "bluesky", "linkedin"],
      scheduledAtMs: Date.now() - 60_000, // Ready to dispatch immediately on demo click!
    });
    persistQueue(queue);
  }

  const composer = document.getElementById("composer-input") as HTMLTextAreaElement | null;
  const budgetsRow = document.getElementById("budgets-row");
  const previewSelect = document.getElementById("preview-platform") as HTMLSelectElement | null;
  const threadPreview = document.getElementById("thread-preview");

  const utmSource = document.getElementById("utm-source") as HTMLInputElement | null;
  const utmMedium = document.getElementById("utm-medium") as HTMLInputElement | null;
  const utmCampaign = document.getElementById("utm-campaign") as HTMLInputElement | null;
  const applyUtmBtn = document.getElementById("apply-utm-btn");

  const scheduleDt = document.getElementById("schedule-dt") as HTMLInputElement | null;
  const saveDraftBtn = document.getElementById("save-draft-btn");
  const enqueueBtn = document.getElementById("enqueue-btn");
  const dispatchNowBtn = document.getElementById("dispatch-now-btn");
  const exportQueueBtn = document.getElementById("export-queue-btn");
  const queueTbody = document.getElementById("queue-tbody");

  if (!composer) throw new Error("Missing #composer-input");
  composer.value = STARTER_COPY;

  if (scheduleDt) {
    const d = new Date(Date.now() + 3600_000);
    scheduleDt.value = new Date(d.getTime() - d.getTimezoneOffset() * 60_000)
      .toISOString()
      .slice(0, 16);
  }

  const getCheckedPlatforms = (): SocialPlatform[] => {
    const boxes = document.querySelectorAll<HTMLInputElement>(
      '#platform-checks input[type="checkbox"]:checked'
    );
    return Array.from(boxes).map((b) => b.value as SocialPlatform);
  };

  const renderComposerAndThread = (): void => {
    const text = composer.value;
    const allPlatforms: SocialPlatform[] = ["x", "bluesky", "mastodon", "linkedin"];

    if (budgetsRow) {
      budgetsRow.innerHTML = allPlatforms
        .map((p) => {
          const m = measurePlatformText(text, p);
          const parts = splitIntoPlatformThread(text, p);
          const label = p.toUpperCase();
          const threadNote = parts.length > 1 ? ` · ${parts.length}-post thread` : "";
          return `<div class="budget-chip ${!m.withinLimit && parts.length === 1 ? "over" : ""}">
            <strong>${label}</strong>: ${m.weightedLength}/${m.maxWeight}${threadNote}
          </div>`;
        })
        .join("");
    }

    if (threadPreview) {
      const targetPlatform = (previewSelect?.value ?? "x") as SocialPlatform;
      const parts = splitIntoPlatformThread(text, targetPlatform, true);
      threadPreview.innerHTML = parts
        .map(
          (pt) => `<article class="thread-card">
            <div class="thread-card-meta">
              <span>POST ${pt.index} OF ${pt.total} (${targetPlatform.toUpperCase()})</span>
              <span>${pt.weightedLength} / ${pt.maxWeight} weight</span>
            </div>
            <div class="thread-card-body">${pt.text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</div>
          </article>`
        )
        .join("");
    }
  };

  const renderQueueTable = (): void => {
    if (!queueTbody) return;
    const items = queue.list();
    queueTbody.innerHTML =
      items.length === 0
        ? `<tr><td colspan="5" style="color:var(--muted)">Campaign queue is empty.</td></tr>`
        : items
            .map((item) => {
              const dtStr = new Date(item.scheduledAtMs).toISOString().slice(0, 16).replace("T", " ");
              const excerpt =
                item.rawContent.length > 56
                  ? `${item.rawContent.slice(0, 56)}…`
                  : item.rawContent;
              return `<tr>
                <td><strong>${item.status.toUpperCase()}</strong></td>
                <td>${item.platforms.join(", ").toUpperCase()}</td>
                <td>${dtStr} UTC</td>
                <td>${excerpt.replace(/</g, "&lt;")}</td>
                <td><button type="button" class="btn-outline" data-del="${item.id}" style="padding:0.2rem 0.45rem">Remove</button></td>
              </tr>`;
            })
            .join("");
  };

  composer.addEventListener("input", renderComposerAndThread);
  previewSelect?.addEventListener("change", renderComposerAndThread);

  applyUtmBtn?.addEventListener("click", () => {
    composer.value = rewriteContentUrlsWithUtm(composer.value, {
      source: utmSource?.value ?? "social",
      medium: utmMedium?.value ?? "organic",
      campaign: utmCampaign?.value ?? "field-notes",
    });
    renderComposerAndThread();
  });

  saveDraftBtn?.addEventListener("click", () => {
    const platforms = getCheckedPlatforms();
    if (!composer.value.trim() || platforms.length === 0) return;
    queue.enqueue({
      rawContent: composer.value,
      platforms,
      scheduledAtMs: null,
    });
    persistQueue(queue);
    renderQueueTable();
  });

  enqueueBtn?.addEventListener("click", () => {
    const platforms = getCheckedPlatforms();
    if (!composer.value.trim() || platforms.length === 0) return;
    const parsedTime = scheduleDt?.value ? Date.parse(scheduleDt.value) : Date.now();
    queue.enqueue({
      rawContent: composer.value,
      platforms,
      scheduledAtMs: Number.isFinite(parsedTime) ? parsedTime : Date.now(),
    });
    persistQueue(queue);
    renderQueueTable();
  });

  dispatchNowBtn?.addEventListener("click", async () => {
    await queue.dispatchDue(Date.now() + 86_400_000 * 365); // Flush all scheduled items in demo
    persistQueue(queue);
    renderQueueTable();
  });

  queueTbody?.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-del]");
    if (!btn || !btn.dataset.del) return;
    queue.remove(btn.dataset.del);
    persistQueue(queue);
    renderQueueTable();
  });

  exportQueueBtn?.addEventListener("click", () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([queue.exportJson()], { type: "application/json" })
    );
    a.download = `social-campaign-queue-${Date.now()}.json`;
    a.click();
  });

  renderComposerAndThread();
  renderQueueTable();
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  bootstrap();
}
