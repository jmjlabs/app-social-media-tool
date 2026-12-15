# app-social-media-tool

Multi-network social publishing workbench, weighted character budgeter, budget-safe thread splitter, UTM attribution linker, and scheduled campaign queue built with strict TypeScript and Bun.

Live Demo: `https://jmjlabs.github.io/app-social-media-tool/`

---

## System Intention & Functional Specification

The engineering goal of `app-social-media-tool` is to model platform-exact character weighting and automated thread partitioning across **X (`280` weighted)**, **Bluesky (`300` graphemes)**, **Mastodon (`500` chars)**, and **LinkedIn (`3,000` chars)** inside a zero-dependency scheduling workbench:

1. **Platform-Exact Weighted Character Accounting (`src/text-budget.ts`):** Implements X/Twitter's weighted character specification (fixed `23`-weight URL wrapping regardless of raw URL length, weight `1` for Latin/ASCII `U+0000..U+10FF`, and weight `2` for wide CJK/Emoji code points after NFC Unicode normalization) alongside Bluesky, Mastodon, and LinkedIn limits.
2. **Suffix-Aware Thread Partitioner (`splitIntoPlatformThread`):** Reserves exact character budget for `(i/N)` thread numbering suffixes *prior* to greedy word/sentence packing (plus explicit `
---
` manual break directives) so no generated thread card ever overflows `280` or `300` limits after numbering is appended.
3. **Non-Destructive UTM Campaign Link Rewriter:** Parses all inline `http(s)://` URLs via `new URL()`, appending `utm_source`, `utm_medium`, `utm_campaign`, and `utm_content` parameters while preserving existing query keys and `#hash` anchors.
4. **Transactional Dispatch Queue (`src/scheduler-queue.ts`):** Manages `draft` $	o$ `scheduled` $	o$ `published` / `failed` lifecycles with due-timestamp batch dispatching, error capture, failed-item retry re-arming, and portable `.json` campaign export.

---

## Architecture & Data Flow

```text
+-------------------------------------------------------------------------+
|       Multi-Network Composer + UTM Tagging + Manual '---' Breaks        |
+------------------------------------+------------------------------------+
                                     |
                                     v
+-------------------------------------------------------------------------+
|            Weighted Text & Thread Engine (src/text-budget.ts)           |
|  - NFC normalization + 23-char URL shortener weight + 2x Emoji/CJK      |
|  - Suffix-reserved greedy splitter -> ThreadPostPart[] (1/N .. N/N)     |
+-------------------+---------------------------------+-------------------+
                    |                                 |
                    v                                 v
     +------------------------------+   +------------------------------+
     |   Live Multi-Network UI      |   |  SocialQueueEngine (FSM)     |
     | - Per-network weight meters  |   | - draft/scheduled/published  |
     | - Instant thread card stack  |   | - Due-clock batch dispatcher |
     +------------------------------+   +------------------------------+
```

---

## Module Responsibilities

| Module | Path | Responsibility |
| :--- | :--- | :--- |
| **Types & Specs** | `src/types.ts` | `SocialPlatform`, `PlatformSpec`, `WeightMeasurement`, `ThreadPostPart`, and `ScheduledCampaignItem`. |
| **Budget & Thread Splitter** | `src/text-budget.ts` | Weighted code-point & fixed-URL length analyzer, UTM URL rewriter, and suffix-reserved thread splitter. |
| **Campaign Queue Engine** | `src/scheduler-queue.ts` | `draft` / `scheduled` / `published` / `failed` lifecycle manager, due-post dispatcher, and retry state recovery. |
| **Workbench UI** | `src/main.ts`, `public/*` | Live 4-network weight meters, UTM injector, platform-specific thread card previewer, and persistent `localStorage` queue. |

---

## Design Decisions & Trade-offs

1. **Pre-Reserving Numbering Suffix Budget (`maxWeight - 9`) Before Packing**
   - *Decision:* Subtract the maximum `(99/99)` suffix weight from `maxWeight` *during* token packing rather than appending `(1/5)` after packing to `280` characters.
   - *Trade-off:* Naive post-append thread splitters routinely produce `285/280` invalid tweets whenever a paragraph packs tightly to `279` chars; pre-reserving suffix budget guarantees `part.weightedLength <= spec.maxWeight` across 100% of generated thread posts.
2. **URL Shortener Invariance With UTM Tagging on X & Mastodon**
   - *Decision:* Evaluate `fixedUrlWeight: 23` per detected URL on X and Mastodon while measuring full expanded URL strings on Bluesky and LinkedIn.
   - *Trade-off:* Accurately reflects that adding 80 characters of `?utm_source=...` parameters costs **0 extra characters** on X (wrapped by `t.co`), whereas on Bluesky/LinkedIn it consumes real character budget unless shortened.

---

## Time & Space Complexity

| Operation | Time Complexity | Space Complexity | Notes |
| :--- | :---: | :---: | :--- |
| Platform Weight Measure | $O(N)$ | $O(U + H)$ | Single NFC code-point + URL regex pass over $N$ chars. |
| Thread Partitioning | $O(N)$ | $O(N)$ | Linear greedy word/token packing with fallback long-token slicer. |
| Due Queue Dispatch | $O(Q \log Q)$ | $O(D)$ | Filters and chronologically orders $D \le Q$ due items. |

---

## Edge Cases Handled

- **Unbroken 400-Character Tokens / Stack Traces:** When a single whitespace-free token exceeds `effectiveBudget`, `splitLongTokenToFit` slices at code-point boundaries (never splitting UTF-16 surrogate pairs in half!) so the splitter never loops infinitely.
- **NFC vs. NFD Decomposed Accented Characters:** Normalizes input spans with `.normalize("NFC")` before counting code points so composed vs. decomposed macOS clipboard text never diverges in character weight.
- **Existing Query Parameters & `#fragments` During UTM Injection:** Uses the standard WHATWG `URL` parser (`parsed.searchParams.set(...)`) rather than naive string concatenation (`+ "?utm_..."`), preserving `?id=7` and `#benchmarks` cleanly.

---

## Usage & Verification Commands

```bash
# Install dependencies
bun install

# Typecheck & lint strict TypeScript
make lint

# Run weighted character, UTM rewrite, thread budget, and queue lifecycle tests
make test

# Build production static bundle into ./dist
make build

# Preview social publishing studio locally
make serve
```

---

## Key Engineering Learnings

- **Iterating `for (const ch of str)` Respects Astral Code Points:** Unlike `for (let i = 0; i < str.length; i++)` which splits UTF-16 surrogate pairs (counting a single `🚀` emoji as two broken surrogates), ES iterable string iteration yields whole Unicode code points cleanly for both weight calculation and mid-token slicing.

---

## License

MIT License © 2026 Jinto Josan / jmjlabs
