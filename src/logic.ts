// Logika murni admin: tanpa Firebase/React, supaya bisa diuji unit (tests/logic.test.mjs).
import type {
  Banner, DashboardSummary, FridayOfficer, MosqueConfig, MosqueEvent, PendingInfaq, Transaction,
} from './types';

/* ---------- tanggal Firestore -> string formulir admin ---------- */

/**
 * Seed/live lama menyimpan startsAt/endsAt sebagai Firestore Timestamp,
 * sedangkan formulir admin (dan kontrak simpan yang berjalan) memakai string
 * `YYYY-MM-DD` untuk poster/petugas dan `YYYY-MM-DDTHH:mm` untuk agenda.
 * Normalisasi hanya di sisi baca: Timestamp/toDate/seconds/string/null semua
 * menjadi string aman, jadi sort/format/form tidak crash. Nilai string lokal
 * yang sudah benar tidak digeser zona waktu; Timestamp/ISO berzona diformat
 * di zona masjid (default Asia/Makassar).
 */
export const DEFAULT_ADMIN_TIME_ZONE = 'Asia/Makassar';

const pad2 = (n: number) => String(n).padStart(2, '0');
const validYmd = (y: number, m: number, d: number) => {
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
};

function zonedParts(date: Date, timeZone: string) {
  const format = (zone: string) => new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  let parts: Intl.DateTimeFormatPart[];
  try { parts = format(timeZone || DEFAULT_ADMIN_TIME_ZONE); }
  catch { parts = format(DEFAULT_ADMIN_TIME_ZONE); }
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
  return {
    year: get('year'), month: get('month'), day: get('day'),
    hour: get('hour') % 24, minute: get('minute'), second: get('second'),
  };
}

/** Firestore Timestamp/Date/seconds/ISO -> Date valid, atau null. Tidak pernah melempar. */
export function firestoreDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return null;
    // String tanggal/datetime lokal ditangani pemanggil tanpa geser zona;
    // di sini hanya ISO berzona yang aman diparse sebagai instant.
    if (!/(?:z|[+-]\d{2}:?\d{2})$/i.test(text)) return null;
    const parsed = new Date(text);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (typeof value === 'object') {
    const v = value as {
      toDate?: unknown; toMillis?: unknown;
      seconds?: unknown; nanoseconds?: unknown;
      _seconds?: unknown; _nanoseconds?: unknown;
    };
    try {
      if (typeof v.toDate === 'function') {
        const date = (v.toDate as () => unknown).call(value);
        if (date instanceof Date && !Number.isNaN(date.getTime())) return date;
      }
    } catch { /* lanjut ke seconds */ }
    try {
      if (typeof v.toMillis === 'function') {
        const millis = Number((v.toMillis as () => unknown).call(value));
        if (Number.isFinite(millis)) return new Date(millis);
      }
    } catch { /* lanjut ke seconds */ }
    const seconds = typeof v.seconds === 'number' ? v.seconds
      : typeof v._seconds === 'number' ? v._seconds : NaN;
    if (Number.isFinite(seconds)) {
      const nanos = typeof v.nanoseconds === 'number' ? v.nanoseconds
        : typeof v._nanoseconds === 'number' ? v._nanoseconds : 0;
      const date = new Date(seconds * 1000 + Math.floor((Number.isFinite(nanos) ? nanos : 0) / 1e6));
      return Number.isNaN(date.getTime()) ? null : date;
    }
  }
  return null;
}

const localDateMatch = (value: unknown) => {
  if (typeof value !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/.exec(value.trim());
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const hour = m[4] === undefined ? 0 : Number(m[4]);
  const minute = m[5] === undefined ? 0 : Number(m[5]);
  const second = m[6] === undefined ? 0 : Number(m[6]);
  if (!validYmd(year, month, day) || hour > 23 || minute > 59 || second > 59) return null;
  return { year, month, day, hour, minute, second, hasTime: m[4] !== undefined };
};

/** Nilai apa pun -> `YYYY-MM-DD` untuk input date, atau '' bila kosong/tidak valid. */
export function dateInputValue(value: unknown, timeZone = DEFAULT_ADMIN_TIME_ZONE): string {
  const local = localDateMatch(value);
  if (local) return `${local.year}-${pad2(local.month)}-${pad2(local.day)}`;
  const date = firestoreDate(value);
  if (!date) return '';
  const p = zonedParts(date, timeZone);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** Nilai apa pun -> `YYYY-MM-DDTHH:mm` untuk input datetime-local, atau ''. */
export function dateTimeLocalValue(value: unknown, timeZone = DEFAULT_ADMIN_TIME_ZONE): string {
  const local = localDateMatch(value);
  if (local) {
    const base = `${local.year}-${pad2(local.month)}-${pad2(local.day)}T${pad2(local.hour)}:${pad2(local.minute)}`;
    return local.second ? `${base}:${pad2(local.second)}` : base;
  }
  const date = firestoreDate(value);
  if (!date) return '';
  const p = zonedParts(date, timeZone);
  const base = `${p.year}-${pad2(p.month)}-${pad2(p.day)}T${pad2(p.hour)}:${pad2(p.minute)}`;
  return p.second ? `${base}:${pad2(p.second)}` : base;
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? value as Record<string, unknown> : {};
const asString = (value: unknown) => typeof value === 'string' ? value : '';
const asNumber = (value: unknown) => {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
};

export function normalizeBanner(value: unknown, timeZone = DEFAULT_ADMIN_TIME_ZONE): Banner {
  const v = asRecord(value);
  return {
    id: asString(v.id), mosqueId: asString(v.mosqueId),
    title: asString(v.title), subtitle: asString(v.subtitle),
    imageUrl: asString(v.imageUrl), linkUrl: asString(v.linkUrl),
    startsAt: dateInputValue(v.startsAt, timeZone),
    endsAt: dateInputValue(v.endsAt, timeZone),
    sortOrder: asNumber(v.sortOrder), isActive: v.isActive === true,
    createdAt: v.createdAt, updatedAt: v.updatedAt,
    createdBy: typeof v.createdBy === 'string' ? v.createdBy : undefined,
  };
}

export function normalizeEvent(value: unknown, timeZone = DEFAULT_ADMIN_TIME_ZONE): MosqueEvent {
  const v = asRecord(value);
  const recurrence = ['none', 'weekly', 'monthly'].includes(asString(v.recurrence))
    ? asString(v.recurrence) as MosqueEvent['recurrence'] : 'none';
  const category = ['kajian', 'agenda', 'ramadan', 'lainnya'].includes(asString(v.category))
    ? asString(v.category) as MosqueEvent['category'] : 'agenda';
  return {
    id: asString(v.id), mosqueId: asString(v.mosqueId),
    title: asString(v.title), speaker: asString(v.speaker),
    description: asString(v.description), location: asString(v.location),
    startsAt: dateTimeLocalValue(v.startsAt, timeZone),
    endsAt: dateTimeLocalValue(v.endsAt, timeZone),
    recurrence, category, isActive: v.isActive === true,
    createdAt: v.createdAt, updatedAt: v.updatedAt,
    createdBy: typeof v.createdBy === 'string' ? v.createdBy : undefined,
  };
}

export function normalizeFridayOfficer(value: unknown, timeZone = DEFAULT_ADMIN_TIME_ZONE): FridayOfficer {
  const v = asRecord(value);
  return {
    id: asString(v.id), mosqueId: asString(v.mosqueId),
    date: dateInputValue(v.date, timeZone),
    khatib: asString(v.khatib), imam: asString(v.imam),
    muadzin: asString(v.muadzin), bilal: asString(v.bilal), notes: asString(v.notes),
    createdAt: v.createdAt, updatedAt: v.updatedAt,
    createdBy: typeof v.createdBy === 'string' ? v.createdBy : undefined,
  };
}

/* ---------- URL tersimpan: wajib https (gambar boleh data URI hasil upload) ---------- */

export const HTTPS_MESSAGE = 'Link harus diawali https://';

export const isHttpsUrl = (s: string) => /^https:\/\/[^\s]+$/i.test(s.trim());
/** Kosong boleh; terisi wajib https. */
export const validStoredUrl = (s: string) => !s.trim() || isHttpsUrl(s);
export const isUploadedImage = (s: string) => s.startsWith('data:image/');
export const validImageSource = (s: string, maxLength: number) => {
  const value = s.trim();
  return !value || (value.length <= maxLength && (
    isHttpsUrl(value)
    || /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value)
  ));
};

const IMAGE_KEYS = new Set(['photoUrl', 'logoUrl', 'qrisImageUrl', 'imageUrl', 'proofUrl']);
/** Periksa rekursif field *url pada nilai yang akan ditulis. Kembalikan pesan error atau ''. */
export function storedUrlError(value: unknown, key = ''): string {
  if (typeof value === 'string') {
    if (!value.trim()) return '';
    if (IMAGE_KEYS.has(key)) {
      return isHttpsUrl(value) || /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value.trim())
        ? '' : HTTPS_MESSAGE;
    }
    if (/url$/i.test(key)) return isHttpsUrl(value) ? '' : HTTPS_MESSAGE;
    return '';
  }
  if (Array.isArray(value)) {
    for (const item of value) { const e = storedUrlError(item, key); if (e) return e; }
    return '';
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const e = storedUrlError(v, k);
      if (e) return e;
    }
  }
  return '';
}

/* ---------- YouTube: terima semua varian link + kode semat iframe ---------- */

/** Ambil src dari kode semat <iframe ...>, atau kembalikan teks apa adanya. */
export function extractEmbedSrc(input: string): string {
  const text = input.trim();
  const m = /<iframe\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i.exec(text);
  return (m ? (m[1] || m[2] || m[3] || '') : text).trim();
}

export function youtubeId(input: string): string {
  const url = extractEmbedSrc(input);
  const m = /(?:youtube(?:-nocookie)?\.com\/(?:watch\?[^#]*v=|shorts\/|live\/|embed\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/i.exec(url);
  return m ? m[1] : '';
}
export const isShortsUrl = (input: string) => /youtube\.com\/shorts\//i.test(extractEmbedSrc(input));
export const videoKindOf = (input: string): 'full' | 'shorts' => (isShortsUrl(input) ? 'shorts' : 'full');
/** Bentuk simpan yang seragam; '' bila bukan link YouTube. */
export function canonicalYoutubeUrl(input: string): string {
  const id = youtubeId(input);
  if (!id) return '';
  return isShortsUrl(input) ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`;
}
export const youtubeThumb = (url: string) => {
  const id = youtubeId(url);
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '';
};

/* ---------- mergeConfig dalam + diff dot-path (save parsial) ---------- */

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v)
  && Object.prototype.toString.call(v) === '[object Object]';

/** Gabung dalam: objek bersarang digabung, array/skalar dari override menggantikan. */
export function mergeDeep<T>(base: T, override: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(override)) {
    return (override === undefined ? base : override) as T;
  }
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(override)) {
    if (v === undefined) continue;
    out[k] = isPlainObject(out[k]) && isPlainObject(v) ? mergeDeep(out[k], v) : v;
  }
  return out as T;
}
export const mergeConfig = (base: MosqueConfig, override: unknown): MosqueConfig =>
  mergeDeep(structuredClone(base), override);

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Dot-path yang berubah dari `before` ke `after`. Objek bersarang ditelusuri,
 * array dianggap satu nilai. `only` = awalan path yang boleh ditulis;
 * `exclude` = awalan path yang tidak boleh ditulis.
 */
export function diffPaths(
  before: unknown, after: unknown,
  opts: { only?: string[]; exclude?: string[] } = {},
  prefix = '',
): Record<string, unknown> {
  const allowed = (path: string) => {
    if (opts.exclude?.some((p) => path === p || path.startsWith(`${p}.`))) return false;
    if (!opts.only?.length) return true;
    return opts.only.some((p) => path === p || path.startsWith(`${p}.`) || p.startsWith(`${path}.`));
  };
  if (isPlainObject(before) && isPlainObject(after)) {
    const out: Record<string, unknown> = {};
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (!allowed(path)) continue;
      Object.assign(out, diffPaths(before[key], after[key], opts, path));
    }
    return out;
  }
  if (!prefix || sameValue(before, after) || !allowed(prefix)) return {};
  // Field yang dihapus tidak ditulis sebagai undefined; config tidak menghapus field.
  if (after === undefined) return {};
  return { [prefix]: after };
}

/** Terapkan dot-path ke salinan objek (untuk estimasi ukuran + state lokal). */
export function applyPaths<T>(base: T, paths: Record<string, unknown>): T {
  const out = structuredClone(base) as Record<string, unknown>;
  for (const [path, value] of Object.entries(paths)) {
    const parts = path.split('.');
    let cur = out;
    for (const part of parts.slice(0, -1)) {
      if (!isPlainObject(cur[part])) cur[part] = {};
      cur = cur[part] as Record<string, unknown>;
    }
    cur[parts[parts.length - 1]] = structuredClone(value);
  }
  return out as T;
}

/** Estimasi ukuran dokumen Firestore (UTF-8). Batas dokumen 1 MiB. */
export const CONFIG_SIZE_LIMIT = 1000000;
export const estimateBytes = (value: unknown) =>
  new TextEncoder().encode(JSON.stringify(value) ?? '').length;

/* ---------- dashboard_summary: delta transaksional, bukan hitung ulang dari daftar lokal ---------- */

export const monthKeyOf = (isoDate: string) => (isoDate || '').slice(0, 7);
export const currentMonthKey = (now = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

export interface SummaryDelta {
  /** Perubahan saldo per pos. */
  fundDeltas?: Record<string, number>;
  /** Bulan transaksi ini; total bulan hanya berubah bila sama dengan bulan berjalan. */
  txMonth?: string;
  monthIncomeDelta?: number;
  monthExpenseDelta?: number;
  pendingDelta?: number;
  /** Saldo awal terbaru per pos (dicatat agar perubahan saldo awal bisa diaudit/dihitung). */
  openingBalances?: Record<string, number>;
}

export const openingBalancesOf = (config: MosqueConfig): Record<string, number> =>
  Object.fromEntries(config.finance.funds.map((f) => [f.id, Number(f.openingBalance) || 0]));

/** Hitung penuh: hanya untuk benih awal/rekonsiliasi saat daftar transaksi utuh. */
export function computeSummary(
  config: MosqueConfig, txs: Transaction[], pending: PendingInfaq[],
  mosqueId: string, month = currentMonthKey(),
): DashboardSummary {
  const openingBalances = openingBalancesOf(config);
  const balances: Record<string, number> = { ...openingBalances };
  let monthIncome = 0; let monthExpense = 0;
  for (const t of txs) {
    if (t.status !== 'posted') continue;
    balances[t.fundId] = (balances[t.fundId] || 0) + (t.type === 'income' ? t.amount : -t.amount);
    if (monthKeyOf(t.date) === month) {
      if (t.type === 'income') monthIncome += t.amount; else monthExpense += t.amount;
    }
  }
  return {
    mosqueId, balances,
    totalBalance: Object.values(balances).reduce((a, b) => a + b, 0),
    monthIncome, monthExpense, monthKey: month,
    pendingInfaqCount: pending.filter((p) => p.status === 'pending').length,
    openingBalances, version: 2,
  };
}

/**
 * Terapkan delta ke summary TERBARU (dibaca di dalam runTransaction).
 * - Dua bendahara: delta tidak menimpa tulisan bendahara lain.
 * - Bulan berganti: total bulan direset dulu; transaksi bulan lama hanya mengubah saldo.
 * - monthKey belum ada (data lama): total bulan dianggap bulan berjalan, lalu distempel.
 */
export function applySummaryDelta(
  current: DashboardSummary, delta: SummaryDelta, month = currentMonthKey(),
): DashboardSummary {
  const balances: Record<string, number> = { ...(current.balances || {}) };
  for (const [fund, d] of Object.entries(delta.fundDeltas || {})) {
    balances[fund] = (balances[fund] || 0) + d;
  }
  const rolled = Boolean(current.monthKey) && current.monthKey !== month;
  // updatedAt/updatedBy penulis lama tidak boleh ikut terbawa: penulis baru
  // selalu menimpa keduanya (serverTimestamp + UID sendiri). Rules menolak
  // updatedBy yang bukan UID penulis.
  const { updatedAt: _staleAt, updatedBy: _staleBy, ...rest } = current;
  let monthIncome = rolled ? 0 : Number(current.monthIncome) || 0;
  let monthExpense = rolled ? 0 : Number(current.monthExpense) || 0;
  if (!delta.txMonth || delta.txMonth === month) {
    monthIncome += delta.monthIncomeDelta || 0;
    monthExpense += delta.monthExpenseDelta || 0;
  }
  return {
    ...rest,
    balances,
    totalBalance: Object.values(balances).reduce((a, b) => a + b, 0),
    monthIncome, monthExpense, monthKey: month,
    pendingInfaqCount: Math.max(0, (Number(current.pendingInfaqCount) || 0) + (delta.pendingDelta || 0)),
    openingBalances: delta.openingBalances || current.openingBalances,
    version: 2,
  };
}

/** Delta satu transaksi; sign -1 untuk pembatalan (void), termasuk transaksi bulan lama. */
export function txDelta(t: Pick<Transaction, 'type' | 'fundId' | 'amount' | 'date'>, sign: 1 | -1): SummaryDelta {
  const signed = (t.type === 'income' ? t.amount : -t.amount) * sign;
  return {
    fundDeltas: { [t.fundId]: signed },
    txMonth: monthKeyOf(t.date),
    monthIncomeDelta: t.type === 'income' ? t.amount * sign : 0,
    monthExpenseDelta: t.type === 'expense' ? t.amount * sign : 0,
  };
}

/** Delta perubahan saldo awal: selisih per pos terhadap saldo awal yang tercatat di config terbaru. */
export function openingDelta(
  liveConfig: MosqueConfig, nextFunds: MosqueConfig['finance']['funds'],
): SummaryDelta | null {
  const before = openingBalancesOf(liveConfig);
  const after = Object.fromEntries(nextFunds.map((f) => [f.id, Number(f.openingBalance) || 0]));
  const fundDeltas: Record<string, number> = {};
  for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const d = (after[id] || 0) - (before[id] || 0);
    if (d !== 0) fundDeltas[id] = d;
  }
  if (Object.keys(fundDeltas).length === 0) return null;
  return { fundDeltas, openingBalances: after };
}

/** Tampilan: total bulan lama tidak ditampilkan sebagai bulan ini. */
export function displaySummary(summary: DashboardSummary, month = currentMonthKey()): DashboardSummary {
  if (summary.monthKey && summary.monthKey !== month) {
    return { ...summary, monthIncome: 0, monthExpense: 0, monthKey: month };
  }
  return summary;
}

/** Keterangan publik infaq: catatan donatur tidak pernah ikut. */
export const publicInfaqDescription = (input?: string) => {
  const clean = (input || '').trim().slice(0, 180);
  return clean || 'Infaq jamaah';
};
/** Keterangan publik maks 500 (rules public_transactions + publicDescription). */
export const publicTxDescription = (t: Transaction) =>
  (t.publicDescription?.trim()
  || (t.source === 'infaq' ? 'Infaq jamaah' : t.description)).slice(0, 500);

/* ---------- featuresVersion: false lama contoh vs false pilihan admin ---------- */

export const FEATURE_KEYS = [
  'poster', 'cashReport', 'fridayOfficers', 'studySchedule', 'infaq', 'tvMode',
  'youtube', 'dailyHadith', 'services', 'lostAndFound', 'feedback',
] as const;

/**
 * Config lama (featuresVersion belum 1): false bisa sisa data contoh, jadi
 * semua fitur dianggap tampil — sama seperti portal. Sesudah migrasi
 * (featuresVersion 1), false adalah pilihan admin dan dihormati.
 */
export function effectiveFeatures(config: Pick<MosqueConfig, 'features' | 'featuresVersion'>): Record<string, boolean> {
  const migrated = (config.featuresVersion || 0) >= 1;
  return Object.fromEntries(FEATURE_KEYS.map((k) => [k, migrated ? Boolean(config.features?.[k]) : true]));
}

/**
 * Path eksplisit yang wajib ditulis saat simpan pengaturan: versi + semua flag.
 * Pemanggil yang membawa pilihan admin (formulir) menandai config-nya
 * featuresVersion 1 dulu, agar false pilihan admin ikut tertulis. Config lama
 * yang belum ditandai menulis semua true (nilai efektif portal), bukan false contoh.
 */
export function explicitFeaturePaths(config: Pick<MosqueConfig, 'features' | 'featuresVersion'>): Record<string, unknown> {
  const features = effectiveFeatures(config);
  return {
    featuresVersion: 1,
    ...Object.fromEntries(FEATURE_KEYS.map((k) => [`features.${k}`, features[k]])),
  };
}

/* ---------- menu per jabatan ---------- */

export type MenuId = 'dashboard' | 'foto' | 'jadwal' | 'poster' | 'kas' | 'video' | 'layanan' | 'pengurus' | 'akun' | 'cadangan';
export type MenuRole = 'admin' | 'bendahara' | 'humas' | 'remaja';

/** Urutan menu tetap; bendahara hanya Beranda+Kas, humas tanpa Kas/Akun/Cadangan. */
export const MENU_ORDER: MenuId[] = [
  'dashboard', 'foto', 'jadwal', 'poster', 'kas', 'video', 'layanan', 'pengurus', 'akun', 'cadangan',
];
export const MENU_ROLES: Record<MenuId, MenuRole[]> = {
  dashboard: ['admin', 'bendahara', 'humas', 'remaja'],
  foto: ['admin', 'humas'],
  jadwal: ['admin', 'humas', 'remaja'],
  poster: ['admin', 'humas', 'remaja'],
  kas: ['admin', 'bendahara'],
  video: ['admin', 'humas'],
  layanan: ['admin', 'humas'],
  pengurus: ['admin', 'humas'],
  akun: ['admin'],
  cadangan: ['admin'],
};
export const menusForRole = (role: MenuRole): MenuId[] =>
  MENU_ORDER.filter((id) => MENU_ROLES[id].includes(role));

/**
 * Draft remaja (poster/agenda): remaja hanya mengubah draft miliknya sendiri
 * yang belum tayang; mengaktifkan/menghapus hanya admin/humas. Sama dengan
 * firestore.rules — tidak ada antrean approval khusus, isActive adalah kuncinya.
 */
export const canEditContentItem = (
  role: MenuRole, item: { isActive: boolean; createdBy?: string }, actorUid: string,
): boolean => role === 'admin' || role === 'humas'
  || (role === 'remaja' && !item.isActive && Boolean(actorUid) && item.createdBy === actorUid);
export const canDeleteContentItem = (role: MenuRole): boolean =>
  role === 'admin' || role === 'humas';
export const canPublishContentItem = canDeleteContentItem;

/* ---------- tema portal: 5 pilihan jadi, bukan warna bebas ---------- */

export interface ThemePreset {
  id: string;
  label: string;
  /** Warna utama (teks putih di atasnya tetap terbaca). */
  primary: string;
  /** Warna aksen pendamping. */
  accent: string;
  /** Latar lembut untuk pratinjau. */
  soft: string;
}
export const THEME_PRESETS: ThemePreset[] = [
  { id: 'zamrud', label: 'Zamrud', primary: '#0d5c46', accent: '#c9972c', soft: '#e6f3ec' },
  { id: 'navy-emas', label: 'Navy Emas', primary: '#1b2a4a', accent: '#c9a227', soft: '#e8ecf4' },
  { id: 'teal', label: 'Teal', primary: '#0f5e63', accent: '#d97706', soft: '#e2f1f1' },
  { id: 'coklat-hangat', label: 'Coklat Hangat', primary: '#5d3a1a', accent: '#b7791f', soft: '#f4ead9' },
  { id: 'ungu-lembut', label: 'Ungu Lembut', primary: '#4c3575', accent: '#b98a1c', soft: '#efe9f7' },
];
/** Config lama 'emerald-gold' (dan nilai asing) tampil sebagai zamrud. */
export const normalizeThemePreset = (preset?: string): string =>
  THEME_PRESETS.some((p) => p.id === preset) ? (preset as string) : 'zamrud';
