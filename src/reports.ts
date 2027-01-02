import { normalize } from "./core/translate";
import type { LanguageId } from "./languages";
import { FLAGGED_SIGNS, type InaccuracyReason } from "./languages/flagged";

export type { InaccuracyReason } from "./languages/flagged";

export const INACCURACY_REASONS: readonly { id: InaccuracyReason; label: string }[] = [
  { id: "wrong-sign", label: "Seña incorrecta" },
  { id: "handshape", label: "Forma de mano" },
  { id: "movement", label: "Movimiento" },
  { id: "location", label: "Ubicación" },
  { id: "other", label: "Otro" },
];

const VALID_REASONS = new Set<string>(INACCURACY_REASONS.map((r) => r.id));

export type ReportInput = {
  lang: LanguageId;
  gloss: string;
  word?: string;
  text?: string;
  reason: InaccuracyReason;
  note?: string;
  angle?: string;
  platform?: string;
};

export type InaccuracyReport = {
  id: string;
  lang: LanguageId;
  key: string;
  gloss: string;
  word: string;
  text: string;
  reason: InaccuracyReason;
  note: string;
  angle: string;
  platform: string;
  createdAt: string;
  synced: boolean;
};

export type InternalFlag = {
  lang: LanguageId;
  key: string;
  gloss: string;
  reason: InaccuracyReason;
  note: string;
  count: number;
  lastReportedAt?: string;
  source: "static" | "reported" | "both";
};

export type StoredReportRecord = {
  lang: LanguageId;
  key: string;
  gloss: string;
  reason: InaccuracyReason;
  note?: string;
  createdAt: string;
};

export type ReportSummary = {
  lang: LanguageId;
  key: string;
  gloss: string;
  count: number;
  reasons: Partial<Record<InaccuracyReason, number>>;
  lastReason: InaccuracyReason;
  lastNote?: string;
  lastReportedAt?: string;
  source: "static" | "reported" | "both";
};

const STORAGE_KEY = "ensenas-reports";
const MAX_LOCAL_REPORTS = 200;
const REPORT_TIMEOUT_MS = 10_000;
const MAX_REPORTS_PER_FLUSH = 10;
const FLUSH_BATCH_DELAY_MS = 35_000;
const MAX_RETRY_AFTER_MS = 120_000;

let memoryReports: InaccuracyReport[] | undefined;

const clean = (value: unknown, max: number) =>
  typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "";

export function parseReportPayload(raw: unknown):
  | {
      ok: true;
      data: {
        lang: LanguageId;
        key: string;
        gloss: string;
        word: string;
        text: string;
        reason: InaccuracyReason;
        note: string;
        angle: string;
        platform: string;
      };
    }
  | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Invalid JSON body" };
  const body = raw as Record<string, unknown>;
  const lang = body.lang;
  if (lang !== "lsm" && lang !== "asl") return { ok: false, error: "Invalid language" };
  const reason = body.reason;
  if (typeof reason !== "string" || !VALID_REASONS.has(reason)) return { ok: false, error: "Invalid reason" };
  const gloss = clean(body.gloss, 80);
  const word = clean(body.word, 80);
  const text = clean(body.text, 300);
  const key = normalize(word || gloss || text);
  if (!key) return { ok: false, error: "Missing sign identifier" };
  return {
    ok: true,
    data: {
      lang,
      key,
      gloss: gloss || word.toUpperCase() || key.toUpperCase(),
      word: word || key,
      text: text || word || gloss,
      reason: reason as InaccuracyReason,
      note: clean(body.note, 500),
      angle: clean(body.angle, 24),
      platform: clean(body.platform, 24),
    },
  };
}

function readStorage(): InaccuracyReport[] {
  if (memoryReports) return memoryReports;
  try {
    if (typeof localStorage !== "undefined") {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      if (Array.isArray(parsed)) {
        memoryReports = parsed;
        return memoryReports;
      }
    }
  } catch {
    // Ignore storage read errors in restricted webviews.
  }
  memoryReports = [];
  return memoryReports;
}

function writeStorage(reports: InaccuracyReport[]) {
  memoryReports = reports.slice(-MAX_LOCAL_REPORTS);
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryReports));
    }
  } catch {
    // Ignore quota/storage errors; memory store still preserves the internal flag for this session.
  }
}

export function clearLocalReports() {
  memoryReports = [];
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage removal errors in restricted webviews.
  }
}

export function getLocalReports(): readonly InaccuracyReport[] {
  return readStorage();
}

export function recordLocalReport(input: ReportInput): InaccuracyReport {
  const parsed = parseReportPayload(input);
  if (!parsed.ok) throw new Error(parsed.error);
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const report: InaccuracyReport = {
    id,
    ...parsed.data,
    createdAt: new Date().toISOString(),
    synced: false,
  };
  writeStorage([...readStorage(), report]);
  return report;
}

export async function submitInaccuracyReport(
  input: ReportInput,
  endpoint = "/api/report",
  fetcher: typeof fetch = fetch,
  timeoutMs = REPORT_TIMEOUT_MS,
): Promise<InaccuracyReport> {
  const report = recordLocalReport(input);
  const result = await postReport(report, endpoint, fetcher, timeoutMs);
  if (result.ok) {
    report.synced = true;
    writeStorage(readStorage().map((item) => (item.id === report.id ? { ...item, synced: true } : item)));
  }
  return report;
}

type PostReportResult = { ok: boolean; rateLimited?: boolean; retryAfterMs?: number };

function parseRetryAfterMs(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header.trim());
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(Math.ceil(seconds * 1000), MAX_RETRY_AFTER_MS);
  }
  return undefined;
}

async function postReport(
  report: InaccuracyReport,
  endpoint: string,
  fetcher: typeof fetch,
  timeoutMs = REPORT_TIMEOUT_MS,
): Promise<PostReportResult> {
  const controller = typeof AbortController !== "undefined" ? new AbortController() : undefined;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
  try {
    const res = await fetcher(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lang: report.lang,
        gloss: report.gloss,
        word: report.word,
        text: report.text,
        reason: report.reason,
        note: report.note,
        angle: report.angle,
        platform: report.platform,
      }),
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (res.status === 429) {
      return { ok: false, rateLimited: true, retryAfterMs: parseRetryAfterMs(res.headers.get("Retry-After")) };
    }
    return { ok: res.ok };
  } catch {
    return { ok: false };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export function hasPendingReports(): boolean {
  return readStorage().some((r) => !r.synced);
}

type FlushBatchResult = { synced: number; remaining: boolean; rateLimited: boolean; retryAfterMs?: number };

async function flushPendingBatch(
  endpoint: string,
  fetcher: typeof fetch,
  timeoutMs: number,
): Promise<FlushBatchResult> {
  const allPending = readStorage().filter((r) => !r.synced);
  const batch = allPending.slice(0, MAX_REPORTS_PER_FLUSH);
  if (!batch.length) return { synced: 0, remaining: false, rateLimited: false };
  const syncedIds = new Set<string>();
  let rateLimited = false;
  let retryAfterMs: number | undefined;
  for (const report of batch) {
    const result = await postReport(report, endpoint, fetcher, timeoutMs);
    if (result.ok) {
      syncedIds.add(report.id);
    } else if (result.rateLimited) {
      rateLimited = true;
      retryAfterMs = result.retryAfterMs;
      break;
    }
  }
  if (syncedIds.size) {
    writeStorage(readStorage().map((item) => (syncedIds.has(item.id) ? { ...item, synced: true } : item)));
  }
  return {
    synced: syncedIds.size,
    remaining: hasPendingReports(),
    rateLimited,
    ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
  };
}

export async function flushPendingReports(
  endpoint = "/api/report",
  fetcher: typeof fetch = fetch,
  timeoutMs = REPORT_TIMEOUT_MS,
): Promise<number> {
  const result = await flushPendingBatch(endpoint, fetcher, timeoutMs);
  return result.synced;
}

export function schedulePendingReportFlush(
  endpoint = "/api/report",
  options?: { fetcher?: typeof fetch; timeoutMs?: number; batchDelayMs?: number },
): () => void {
  const fetcher = options?.fetcher ?? fetch;
  const timeoutMs = options?.timeoutMs ?? REPORT_TIMEOUT_MS;
  const batchDelayMs = options?.batchDelayMs ?? FLUSH_BATCH_DELAY_MS;
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const run = async () => {
    if (cancelled) return;
    const result = await flushPendingBatch(endpoint, fetcher, timeoutMs);
    if (cancelled || !result.remaining) return;
    if (result.rateLimited) {
      const delay = Math.max(batchDelayMs, result.retryAfterMs ?? batchDelayMs);
      timer = setTimeout(() => {
        void run();
      }, delay);
      return;
    }
    if (result.synced > 0) {
      timer = setTimeout(() => {
        void run();
      }, batchDelayMs);
    }
  };

  void run();
  return () => {
    cancelled = true;
    if (timer !== undefined) clearTimeout(timer);
  };
}

export function aggregateReportSummaries(
  reports: readonly StoredReportRecord[],
  lang?: LanguageId,
  includeStatic = true,
): ReportSummary[] {
  const summaries = new Map<string, ReportSummary>();
  const langs: LanguageId[] = lang ? [lang] : ["lsm", "asl"];

  if (includeStatic) {
    for (const l of langs) {
      for (const [key, entry] of Object.entries(FLAGGED_SIGNS[l])) {
        const k = normalize(key);
        summaries.set(`${l}:${k}`, {
          lang: l,
          key: k,
          gloss: k.toUpperCase(),
          count: 1,
          reasons: { [entry.reason]: 1 },
          lastReason: entry.reason,
          lastNote: entry.note || undefined,
          source: "static",
        });
      }
    }
  }

  for (const r of reports) {
    if (lang && r.lang !== lang) continue;
    const k = normalize(r.key);
    if (!k) continue;
    const id = `${r.lang}:${k}`;
    const prev = summaries.get(id);
    if (!prev) {
      summaries.set(id, {
        lang: r.lang,
        key: k,
        gloss: r.gloss || k.toUpperCase(),
        count: 1,
        reasons: { [r.reason]: 1 },
        lastReason: r.reason,
        lastNote: r.note || undefined,
        lastReportedAt: r.createdAt,
        source: "reported",
      });
    } else {
      prev.count += 1;
      prev.reasons[r.reason] = (prev.reasons[r.reason] ?? 0) + 1;
      if (prev.source === "static") prev.source = "both";
      if (!prev.lastReportedAt || r.createdAt >= prev.lastReportedAt) {
        prev.gloss = r.gloss || prev.gloss;
        prev.lastReason = r.reason;
        prev.lastNote = r.note || prev.lastNote;
        prev.lastReportedAt = r.createdAt;
      }
    }
  }

  return [...summaries.values()];
}

export function listInternalFlags(lang?: LanguageId): InternalFlag[] {
  return aggregateReportSummaries(readStorage(), lang).map((s) => ({
    lang: s.lang,
    key: s.key,
    gloss: s.gloss,
    reason: s.lastReason,
    note: s.lastNote ?? "",
    count: s.count,
    ...(s.lastReportedAt ? { lastReportedAt: s.lastReportedAt } : {}),
    source: s.source,
  }));
}

export function isInternallyFlagged(lang: LanguageId, keyOrGloss: string): InternalFlag | undefined {
  const k = normalize(keyOrGloss);
  if (!k) return undefined;
  return listInternalFlags(lang).find((f) => f.key === k || normalize(f.gloss) === k);
}
