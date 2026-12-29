import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  onAuthStateChanged, signInWithEmailAndPassword, signOut, getAuth,
  createUserWithEmailAndPassword, sendPasswordResetEmail, setPersistence, inMemoryPersistence, type User,
} from 'firebase/auth';
import {
  collection, doc, getDoc, getDocs, limit, orderBy, query, runTransaction, startAfter, where,
  serverTimestamp, writeBatch, type DocumentSnapshot,
} from 'firebase/firestore';
import QRCode from 'qrcode';
import {
  LayoutDashboard, Palette, Image as ImageIcon, CalendarDays, Wallet, Users,
  QrCode, LogOut, Menu, X, Plus, Pencil, Trash2, Check, Ban, Download, Upload,
  HeartHandshake, KeyRound, ArchiveRestore, Tv,
  RefreshCw, Moon, Sun, ShieldAlert, Eye, Save, Printer, AlertTriangle, Info,
  PlayCircle, ArrowUp, ArrowDown, MoreHorizontal, ChevronRight,
  EyeOff, Copy, Mail, UserPlus, FileText, Package, Images, Undo2, Library, BellRing, Send,
} from 'lucide-react';
import { auth, db, firebaseConfig, firebaseReady, MOSQUE_ID } from './firebase';
import { demoData, exampleConfig } from './demo';
import type {
  AdminData, AuditLog, Banner, CollectionLoadStatus, DashboardSummary, FridayOfficer,
  GalleryItem, InventoryItem, Letter, LetterSettings, LetterTemplate, LibraryItem, Membership,
  MosqueConfig, MosqueEvent, PendingInfaq, PortalContent, Role, Transaction,
} from './types';
import {
  applyLoan, applyPaths, applyReturn, applySummaryDelta, BUILTIN_LETTER_TEMPLATES,
  canDeleteContentItem, canEditContentItem, canPublishContentItem,
  canonicalYoutubeUrl, computeSummary, CONFIG_SIZE_LIMIT,
  defaultLetterCounter, defaultLetterSettings, DEFAULT_LETTER_NUMBER_FORMAT,
  diffPaths, displaySummary, effectiveFeatures, estimateBytes, explicitFeaturePaths, extractEmbedSrc,
  FEATURE_KEYS, formatIndonesianDate, formatLetterNumber,
  GALLERY_PHOTO_LIMIT, GALLERY_THUMB_LIMIT, GALLERY_VISIBLE_LIMIT,
  galleryOverLimit, galleryVisibleCount, HTTPS_MESSAGE,
  INVENTORY_CONDITIONS, INVENTORY_PHOTO_LIMIT, inventoryAvailable,
  inventoryConditionLabel, inventoryStatus, isUploadedImage,
  letterKindCode, letterKindLabel,
  MENU_ORDER, MENU_ROLES, mergeConfig, nextLetterSeq,
  normalizeBanner, normalizeEvent, normalizeFridayOfficer, normalizeGalleryItem,
  normalizeInventoryItem, normalizeLetter, normalizeLetterCounter,
  normalizeLetterSettings, normalizeLetterTemplate,
  normalizeThemePreset, openingDelta, publicInfaqDescription,
  publicTxDescription, remainingPlaceholders, renderLetterTemplate,
  storedUrlError, THEME_PRESETS, txDelta, validateLoan, validImageSource,
  validStoredUrl, videoKindOf, visibleGalleryFor, youtubeId, youtubeThumb,
  type MenuId, type SummaryDelta,
} from './logic';

const DEMO = new URLSearchParams(window.location.search).get('demo') === '1';
const rupiah = (n: number) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(n || 0);
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const todayIso = () => new Date().toISOString().slice(0, 10);
const fmtDate = (s?: string) => {
  if (!s) return '-';
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: s.includes('T') ? '2-digit' : undefined, minute: s.includes('T') ? '2-digit' : undefined });
};
const safeGet = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const safeSet = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* penyimpanan penuh/diblokir: abaikan */ } };
const safeSessionGet = (key: string) => { try { return sessionStorage.getItem(key); } catch { return null; } };
const safeSessionSet = (key: string, value: string) => { try { sessionStorage.setItem(key, value); } catch { /* abaikan */ } };
const safeSessionRemove = (key: string) => { try { sessionStorage.removeItem(key); } catch { /* abaikan */ } };
const ROLE_LABELS: Record<Role, string> = { admin: 'Admin', bendahara: 'Bendahara', humas: 'Humas', remaja: 'Remaja' };
const errMsg = (e: unknown) => {
  const code = (e as { code?: string })?.code || '';
  if (code.includes('permission-denied')) return 'Tidak bisa menyimpan. Periksa internet atau hak akses.';
  if (code.includes('auth/invalid-credential') || code.includes('auth/wrong-password') || code.includes('auth/user-not-found')) return 'Email atau password salah.';
  if (code.includes('auth/too-many-requests')) return 'Terlalu banyak percobaan. Tunggu sebentar.';
  if (code.includes('unavailable') || code.includes('network')) return 'Tidak ada internet. Coba lagi.';
  if (code) return 'Tidak bisa menyimpan. Periksa internet atau hak akses.';
  return e instanceof Error ? e.message : 'Ada yang salah. Coba lagi.';
};
const authErrMsg = (e: unknown, fallback = 'Akun belum bisa dibuat. Coba lagi.') => {
  const code = (e as { code?: string })?.code || '';
  if (code.includes('auth/email-already-in-use')) return 'Email sudah terdaftar. Pakai email lain, atau buka “Akun sudah ada?” bila kode akunnya diketahui.';
  if (code.includes('auth/weak-password')) return 'Password kurang kuat, minimal 8 huruf/angka.';
  if (code.includes('auth/invalid-email')) return 'Email tidak benar.';
  if (code.includes('auth/network-request-failed') || code.includes('unavailable') || code.includes('network')) return 'Tidak bisa terhubung. Periksa internet.';
  if (code.includes('auth/too-many-requests')) return 'Terlalu banyak percobaan. Tunggu sebentar.';
  if (code.includes('auth/operation-not-allowed')) return 'Pendaftaran email belum aktif. Hubungi koordinator.';
  if (code.includes('permission-denied')) return 'Tidak bisa menyimpan. Periksa hak akses.';
  return fallback;
};
// Password awal acak kuat: 14 huruf+angka dari crypto.getRandomValues.
const generatePassword = () => {
  const pick = (set: string) => {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    return set[a[0] % set.length];
  };
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const chars = [
    ...Array.from({ length: 6 }, () => pick(upper)),
    ...Array.from({ length: 6 }, () => pick(lower)),
    ...Array.from({ length: 2 }, () => pick(digits)),
  ];
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const a = new Uint32Array(1);
    crypto.getRandomValues(a);
    const j = a[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
};
const IMAGE_LIMITS = { hero: 360000, logo: 120000, qris: 220000, poster: 420000 } as const;

type ImageUploadOptions = {
  maxWidth: number;
  maxHeight: number;
  maxLength: number;
  preserveAlpha?: boolean;
};

async function imageFileToDataUrl(file: File, options: ImageUploadOptions): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('File bukan gambar. Pilih foto lain.');
  if (file.size > 20 * 1024 * 1024) throw new Error('Foto terlalu besar. Pilih di bawah 20 MB.');

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Foto tidak bisa dibaca. Coba foto lain.'));
      img.src = objectUrl;
    });
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('Foto tidak bisa dibaca. Coba foto lain.');

    let scale = Math.min(1, options.maxWidth / image.naturalWidth, options.maxHeight / image.naturalHeight);
    const usePng = Boolean(options.preserveAlpha && /png|webp/i.test(file.type));
    let quality = 0.86;
    let result = '';

    for (let attempt = 0; attempt < 14; attempt += 1) {
      const width = Math.max(1, Math.round(image.naturalWidth * scale));
      const height = Math.max(1, Math.round(image.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Foto tidak bisa diproses. Coba foto lain.');
      if (!usePng) {
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, width, height);
      }
      context.drawImage(image, 0, 0, width, height);
      result = usePng ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', quality);
      if (result.length <= options.maxLength) return result;
      if (!usePng && quality > 0.52) quality -= 0.08;
      else scale *= 0.82;
    }
    throw new Error('Foto masih terlalu besar. Coba foto lain.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function ImageUploadButton({ label, options, onChange, onError }: {
  label: string;
  options: ImageUploadOptions;
  onChange: (dataUrl: string) => void;
  onError: (error: unknown) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <button type="button" className="btn primary small" disabled={busy} onClick={() => inputRef.current?.click()}>
        <Upload size={15} /> {busy ? 'Memproses…' : label}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file) return;
          setBusy(true);
          void imageFileToDataUrl(file, options)
            .then(onChange)
            .catch(onError)
            .finally(() => setBusy(false));
        }}
      />
    </>
  );
}

/** Satu kolom gambar untuk Foto Masjid, Logo, QRIS, Poster, dan Bukti.
 *  Upload dari HP cara utama; kolom link tersembunyi di balik "Pakai link saja". */
function ImageField({ label, value, onChange, onError, options, variant = 'square', hint }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onError: (error: unknown) => void;
  options: ImageUploadOptions;
  variant?: 'wide' | 'square';
  hint?: string;
}) {
  const [showLink, setShowLink] = useState(false);
  const [previewError, setPreviewError] = useState(false);
  useEffect(() => { setPreviewError(false); }, [value]);
  const showPreview = Boolean(value) && validImageSource(value, options.maxLength) && !previewError;
  return (
    <div className={`image-field ${variant}`}>
      <div className="row-between">
        <strong>{label}</strong>
        {value && <span className="pill on">Terpasang</span>}
      </div>
      <div className="image-preview">
        {showPreview
          ? <img src={value} alt={label} onError={() => setPreviewError(true)} />
          : <div className="image-preview-empty"><ImageIcon size={30} /><span>{value ? 'Gambar tidak terbaca' : 'Belum ada gambar'}</span></div>}
      </div>
      <div className="row-actions">
        <ImageUploadButton
          label={value ? 'Ganti Foto' : 'Upload dari HP'}
          options={options}
          onChange={onChange}
          onError={onError}
        />
        {value && (
          <button type="button" className="btn ghost small danger-text" onClick={() => onChange('')}>
            <Trash2 size={15} /> Hapus
          </button>
        )}
      </div>
      <button type="button" className="link-toggle" aria-expanded={showLink} onClick={() => setShowLink(!showLink)}>
        Pakai link saja
      </button>
      {showLink && (
        <input
          type="url" inputMode="url" aria-label={`Link ${label}`}
          value={isUploadedImage(value) ? '' : value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Tempel link gambar"
        />
      )}
      {hint && <p className="muted small">{hint}</p>}
    </div>
  );
}

/** Bukti kas/infaq: rahasia, hanya tampil di admin. */
function ProofLink({ src }: { src?: string }) {
  if (!src) return null;
  if (!isUploadedImage(src) && !validStoredUrl(src)) return null;
  const open = () => {
    if (!isUploadedImage(src)) { window.open(src, '_blank', 'noreferrer'); return; }
    try {
      const [head, body] = src.split(',');
      const mime = /data:([^;]+)/.exec(head)?.[1] || 'image/jpeg';
      const bytes = atob(body);
      const arr = new Uint8Array(bytes.length);
      for (let i = 0; i < bytes.length; i += 1) arr[i] = bytes.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([arr], { type: mime }));
      window.open(url, '_blank', 'noreferrer');
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch { /* bukti tidak terbaca */ }
  };
  return (
    <button type="button" className="proof-link" onClick={open}>
      {isUploadedImage(src) && <img src={src} alt="" className="proof-thumb" />}
      Lihat bukti
    </button>
  );
}

const emptyPortalContent = (): Required<PortalContent> => ({
  announcement: '',
  hadith: { arabic: '', text: '', source: '' },
  youtubeVideos: [], services: [], lostItems: [], donationItems: [],
  renovation: { title: '', current: 0, target: 0 },
  ambulancePhone: '',
});

function normalizePortalContent(raw: unknown): Required<PortalContent> {
  const base = emptyPortalContent();
  if (!raw || typeof raw !== 'object') return base;
  const c = raw as PortalContent;
  return {
    announcement: typeof c.announcement === 'string' ? c.announcement : '',
    hadith: {
      arabic: typeof c.hadith?.arabic === 'string' ? c.hadith.arabic : '',
      text: typeof c.hadith?.text === 'string' ? c.hadith.text : '',
      source: typeof c.hadith?.source === 'string' ? c.hadith.source : '',
    },
    youtubeVideos: Array.isArray(c.youtubeVideos) ? c.youtubeVideos : [],
    services: Array.isArray(c.services) ? c.services : [],
    lostItems: Array.isArray(c.lostItems) ? c.lostItems : [],
    donationItems: Array.isArray(c.donationItems) ? c.donationItems : [],
    renovation: {
      title: typeof c.renovation?.title === 'string' ? c.renovation.title : '',
      current: Number.isFinite(c.renovation?.current) ? Number(c.renovation?.current) : 0,
      target: Number.isFinite(c.renovation?.target) ? Number(c.renovation?.target) : 0,
    },
    ambulancePhone: typeof c.ambulancePhone === 'string' ? c.ambulancePhone : '',
  };
}

const withPortalContent = (config: MosqueConfig): MosqueConfig => ({
  ...config,
  content: normalizePortalContent(config.content),
});

const checkLength = (label: string, value: string, max: number) => {
  if (value.length > max) throw new Error(`${label} terlalu panjang.`);
};
const checkCount = (label: string, count: number, max: number) => {
  if (count > max) throw new Error(`${label} maksimal ${max}.`);
};
const cleanPhone = (value: string) => {
  const trimmed = value.trim();
  if (!trimmed) return '';
  let cleaned = trimmed.replace(/[\s().-]/g, '');
  if (cleaned.startsWith('08')) cleaned = `62${cleaned.slice(1)}`;
  else if (cleaned.startsWith('+')) cleaned = cleaned.slice(1);
  if (!/^\d{3,15}$/.test(cleaned)) throw new Error('Nomor ambulans tidak benar.');
  return cleaned;
};

type VideoItem = NonNullable<PortalContent['youtubeVideos']>[number];
type ServiceItem = NonNullable<PortalContent['services']>[number];
type LostItem = NonNullable<PortalContent['lostItems']>[number];
type DonationItem = NonNullable<PortalContent['donationItems']>[number];

const videoKind = videoKindOf;

function cleanVideos(items: VideoItem[]): VideoItem[] {
  const rows = items.filter((v) => v.title.trim() || v.url.trim());
  checkCount('Video', rows.length, 20);
  const used = new Set<string>();
  return rows.map((v, i) => {
    const title = v.title.trim(); const url = v.url.trim();
    if (!title) throw new Error(`Video ${i + 1}: judul wajib diisi.`);
    const canonical = canonicalYoutubeUrl(url);
    if (!canonical) throw new Error(`Video ${i + 1}: link YouTube tidak terbaca.`);
    checkLength('Judul video', title, 180);
    checkLength('Pemateri', v.speaker.trim(), 120);
    checkLength('Durasi', v.duration.trim(), 40);
    checkLength('Link video', url, 1000);
    let id = v.id || `video-${uid()}`;
    if (used.has(id)) id = `${id}-${i + 1}`;
    used.add(id);
    return { id, title, speaker: v.speaker.trim(), duration: v.duration.trim(), url: canonical, kind: videoKind(canonical) };
  });
}

function cleanServices(items: ServiceItem[]): ServiceItem[] {
  const rows = items.filter((v) => v.title.trim() || v.description.trim() || v.url.trim());
  checkCount('Layanan', rows.length, 30);
  const used = new Set<string>();
  return rows.map((v, i) => {
    const title = v.title.trim(); const url = v.url.trim();
    if (!title) throw new Error(`Layanan ${i + 1}: nama wajib diisi.`);
    if (url && !validStoredUrl(url)) throw new Error(`Layanan ${i + 1}: ${HTTPS_MESSAGE}`);
    checkLength('Ikon', v.icon.trim(), 16);
    checkLength('Nama layanan', title, 120);
    checkLength('Keterangan', v.description.trim(), 300);
    checkLength('Link layanan', url, 1000);
    let id = v.id || `layanan-${uid()}`;
    if (used.has(id)) id = `${id}-${i + 1}`;
    used.add(id);
    return { id, icon: v.icon.trim() || '🕌', title, description: v.description.trim(), url };
  });
}

function cleanLostItems(items: LostItem[]): LostItem[] {
  const rows = items.filter((v) => v.title.trim() || v.detail.trim() || v.date.trim());
  checkCount('Barang tertinggal', rows.length, 30);
  const used = new Set<string>();
  return rows.map((v, i) => {
    const title = v.title.trim();
    if (!title) throw new Error(`Barang ${i + 1}: nama wajib diisi.`);
    if (v.date && !/^\d{4}-\d{2}-\d{2}$/.test(v.date)) throw new Error(`Barang ${i + 1}: tanggal tidak benar.`);
    checkLength('Nama barang', title, 160);
    checkLength('Detail barang', v.detail.trim(), 400);
    let id = v.id || `barang-${uid()}`;
    if (used.has(id)) id = `${id}-${i + 1}`;
    used.add(id);
    return { id, title, detail: v.detail.trim(), date: v.date };
  });
}

function cleanDonationItems(items: DonationItem[]): DonationItem[] {
  const rows = items.filter((v) => v.name.trim() || v.qty.trim());
  checkCount('Donasi barang', rows.length, 30);
  const used = new Set<string>();
  return rows.map((v, i) => {
    const name = v.name.trim();
    if (!name) throw new Error(`Donasi ${i + 1}: nama wajib diisi.`);
    checkLength('Nama donasi', name, 160);
    checkLength('Jumlah donasi', v.qty.trim(), 80);
    let id = v.id || `donasi-${uid()}`;
    if (used.has(id)) id = `${id}-${i + 1}`;
    used.add(id);
    return { id, name, qty: v.qty.trim() };
  });
}

type Page = MenuId;

const MENU_LABELS: Record<Page, string> = {
  dashboard: 'Beranda', foto: 'Foto & Tema', jadwal: 'Jadwal', poster: 'Poster & TV',
  sekretariat: 'Sekretariat', inventaris: 'Inventaris', galeri: 'Galeri',
  kas: 'Kas', video: 'Video', layanan: 'Layanan', perpustakaan: 'Perpustakaan',
  notifikasi: 'Notifikasi', pengurus: 'Pengurus',
  akun: 'Akun', cadangan: 'Cadangan',
};
const MENU_ICONS: Record<Page, typeof LayoutDashboard> = {
  dashboard: LayoutDashboard, foto: Palette, jadwal: CalendarDays, poster: Tv,
  sekretariat: FileText, inventaris: Package, galeri: Images,
  kas: Wallet, video: PlayCircle, layanan: HeartHandshake, perpustakaan: Library,
  notifikasi: BellRing, pengurus: Users,
  akun: KeyRound, cadangan: ArchiveRestore,
};
const MENUS: { id: Page; label: string; icon: typeof LayoutDashboard; roles: Role[] }[] =
  MENU_ORDER.map((id) => ({ id, label: MENU_LABELS[id], icon: MENU_ICONS[id], roles: MENU_ROLES[id] }));

const publicTx = (t: Transaction) => ({
  mosqueId: MOSQUE_ID, type: t.type, fundId: t.fundId, amount: t.amount,
  category: t.category, description: publicTxDescription(t), date: t.date, status: t.status,
});

const LOAD_LABELS: Record<string, string> = {
  config: 'Data Masjid', dashboard_summary: 'Ringkasan kas', banners: 'Poster', events: 'Agenda',
  friday_officers: 'Petugas Jumat', transactions: 'Kas', pending_infaq: 'Infaq masuk',
  audit_logs: 'Riwayat', memberships: 'Pengurus',
  letters: 'Arsip Surat', letter_templates: 'Template Surat',
  letter_settings: 'Pengaturan Surat', letter_counter: 'Nomor Surat',
  inventory: 'Inventaris', gallery: 'Galeri',
  library_items: 'Perpustakaan', push_subscriptions: 'Penerima Notifikasi',
};

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(!DEMO);
  const [membership, setMembership] = useState<Membership | null>(
    DEMO ? { id: 'demo_masjid-pilot', uid: 'demo', mosqueId: MOSQUE_ID, email: 'demo@contoh.id', displayName: 'Pengurus Demo', role: 'admin', isActive: true } : null,
  );
  const [memberLoading, setMemberLoading] = useState(false);
  const [data, setData] = useState<AdminData | null>(DEMO ? demoData() : null);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState<Page>('dashboard');
  const [pageSection, setPageSection] = useState('');
  const [sidebar, setSidebar] = useState(false);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [dark, setDark] = useState(() => safeGet('admin-theme') === 'dark');
  const toastTimer = useRef<number>();

  const role: Role = membership?.role || 'remaja';
  const actorUid = DEMO ? 'demo' : user?.uid || '';
  const actorEmail = DEMO ? 'demo@contoh.id' : user?.email || '';
  // loadData membaca role/uid terbaru tanpa memicu muat ulang tiap render:
  // koleksi yang dimuat mengikuti jabatan (bendahara tidak memuat menu baru,
  // remaja hanya draft galeri miliknya).
  const roleRef = useRef(role); roleRef.current = role;
  const actorUidRef = useRef(actorUid); actorUidRef.current = actorUid;

  const notify = useCallback((msg: string) => {
    setToast(msg); setError('');
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 4200);
  }, []);
  const fail = useCallback((e: unknown) => setError(errMsg(e)), []);

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    safeSet('admin-theme', dark ? 'dark' : 'light');
  }, [dark]);

  useEffect(() => {
    if (DEMO || !auth) { setAuthLoading(false); return; }
    return onAuthStateChanged(auth, (u) => { setUser(u); setAuthLoading(false); });
  }, []);

  // Kursor halaman berikutnya; summary tidak bergantung halaman (delta transaksional).
  const cursors = useRef<Record<string, DocumentSnapshot | null>>({});
  const PAGE_SIZE = 100;

  const loadData = useCallback(async () => {
    if (DEMO || !db) return;
    setLoading(true);
    try {
      const base = `mosques/${MOSQUE_ID}`;
      const loadStatus: Record<string, CollectionLoadStatus> = {};
      type ColResult<T> = { items: T[]; hasMore: boolean };
      // Error TIDAK ditelan: dicatat per koleksi, banner tampil, simpan kas diblokir.
      const readCol = async <T,>(name: string, orderField?: string): Promise<ColResult<T>> => {
        try {
          // Koleksi besar: urut + batas. Tanpa where mosqueId (sudah di bawah dokumen
          // masjid) agar tidak butuh index gabungan baru.
          const q = orderField
            ? query(collection(db!, `${base}/${name}`), orderBy(orderField, 'desc'), limit(PAGE_SIZE + 1))
            : query(collection(db!, `${base}/${name}`), where('mosqueId', '==', MOSQUE_ID));
          const snap = await getDocs(q);
          const hasMore = Boolean(orderField) && snap.docs.length > PAGE_SIZE;
          const docs = hasMore ? snap.docs.slice(0, PAGE_SIZE) : snap.docs;
          cursors.current[name] = docs[docs.length - 1] || null;
          loadStatus[name] = { state: hasMore ? 'truncated' : 'ok', count: docs.length };
          return { items: docs.map((d) => ({ id: d.id, ...(d.data() as object) }) as T), hasMore };
        } catch {
          loadStatus[name] = { state: 'error', count: 0 };
          return { items: [], hasMore: false };
        }
      };
      const readDoc = async (name: string, path: string) => {
        try {
          const snap = await getDoc(doc(db!, path));
          loadStatus[name] = { state: 'ok', count: snap.exists() ? 1 : 0 };
          return snap;
        } catch {
          loadStatus[name] = { state: 'error', count: 0 };
          return null;
        }
      };
      // Koleksi Paket 1 mengikuti jabatan: sekretariat/inventaris admin+humas,
      // galeri admin+humas+remaja (remaja hanya draft miliknya, query per uid).
      const currentRole = roleRef.current;
      const canOffice = currentRole === 'admin' || currentRole === 'humas';
      const emptyCol = <T,>(): Promise<{ items: T[]; hasMore: boolean }> =>
        Promise.resolve({ items: [], hasMore: false });
      const readGallery = async (): Promise<{ items: GalleryItem[]; hasMore: boolean }> => {
        if (currentRole !== 'remaja') return readCol<GalleryItem>('gallery');
        try {
          const snap = await getDocs(query(
            collection(db!, `${base}/gallery`),
            where('mosqueId', '==', MOSQUE_ID),
            where('createdBy', '==', actorUidRef.current),
            where('status', '==', 'draft'),
          ));
          loadStatus.gallery = { state: 'ok', count: snap.docs.length };
          return { items: snap.docs.map((d) => ({ id: d.id, ...(d.data() as object) }) as GalleryItem), hasMore: false };
        } catch {
          loadStatus.gallery = { state: 'error', count: 0 };
          return { items: [], hasMore: false };
        }
      };
      const [
        configSnap, summarySnap, banners, events, officers, transactions, pending, auditLogs,
        letterSettingsSnap, letterCounterSnap, letterTemplates, letters, inventory, gallery,
        libraryItems, pushSubscriptions,
      ] = await Promise.all([
        readDoc('config', `${base}/meta/config`),
        readDoc('dashboard_summary', `${base}/meta/dashboard_summary`),
        readCol<Banner>('banners'), readCol<MosqueEvent>('events'), readCol<FridayOfficer>('friday_officers'),
        readCol<Transaction>('transactions', 'date'),
        readCol<PendingInfaq>('pending_infaq', 'transferDate'),
        readCol<AuditLog>('audit_logs', 'createdAt'),
        canOffice ? readDoc('letter_settings', `${base}/meta/letter_settings`) : Promise.resolve(null),
        canOffice ? readDoc('letter_counter', `${base}/meta/letter_counter`) : Promise.resolve(null),
        canOffice ? readCol<LetterTemplate>('letter_templates') : emptyCol<LetterTemplate>(),
        canOffice ? readCol<Letter>('letters') : emptyCol<Letter>(),
        canOffice ? readCol<InventoryItem>('inventory') : emptyCol<InventoryItem>(),
        canOffice || currentRole === 'remaja' ? readGallery() : emptyCol<GalleryItem>(),
        canOffice ? readCol<LibraryItem>('library_items') : emptyCol<LibraryItem>(),
        canOffice ? readCol<AdminData['pushSubscriptions'][number]>('push_subscriptions') : emptyCol<AdminData['pushSubscriptions'][number]>(),
      ]);
      let memberships: Membership[] = [];
      try {
        const snap = await getDocs(query(collection(db, 'memberships'), where('mosqueId', '==', MOSQUE_ID)));
        memberships = snap.docs.map((d) => ({ id: d.id, ...(d.data() as object) }) as Membership).filter((m) => m.mosqueId === MOSQUE_ID);
        loadStatus.memberships = { state: 'ok', count: memberships.length };
      } catch { loadStatus.memberships = { state: 'error', count: 0 }; }
      const config = withPortalContent(configSnap?.exists()
        ? mergeConfig(exampleConfig, configSnap.data())
        : structuredClone(exampleConfig));
      const summaryFromServer = Boolean(summarySnap?.exists());
      const summary = summaryFromServer
        ? (summarySnap!.data() as DashboardSummary)
        : computeSummary(config, transactions.items, pending.items, MOSQUE_ID);
      // Seed/live lama bisa Timestamp; formulir admin memakai string.
      // Normalisasi di pintu masuk agar Jadwal/Poster tidak crash saat sort.
      const timeZone = config.location.timezone || 'Asia/Makassar';
      setData({
        config, summary, summaryFromServer, loadStatus,
        hasMore: { transactions: transactions.hasMore, pending: pending.hasMore, auditLogs: auditLogs.hasMore },
        banners: banners.items.map((item) => normalizeBanner(item, timeZone)),
        events: events.items.map((item) => normalizeEvent(item, timeZone)),
        officers: officers.items.map((item) => normalizeFridayOfficer(item, timeZone)),
        transactions: transactions.items, pending: pending.items, memberships, auditLogs: auditLogs.items,
        letterSettings: letterSettingsSnap?.exists()
          ? normalizeLetterSettings(letterSettingsSnap.data(), MOSQUE_ID)
          : defaultLetterSettings(MOSQUE_ID),
        letterCounter: letterCounterSnap?.exists()
          ? normalizeLetterCounter(letterCounterSnap.data(), MOSQUE_ID)
          : defaultLetterCounter(MOSQUE_ID),
        letterTemplates: letterTemplates.items.map((item) => normalizeLetterTemplate(item)),
        letters: letters.items.map((item) => normalizeLetter(item, timeZone)),
        inventory: inventory.items.map((item) => normalizeInventoryItem(item, timeZone)),
        gallery: gallery.items.map((item) => normalizeGalleryItem(item, timeZone)),
        libraryItems: libraryItems.items,
        pushSubscriptions: pushSubscriptions.items,
      });
    } catch (e) { fail(e); } finally { setLoading(false); }
  }, [fail]);

  const loadMore = useCallback(async (kind: 'transactions' | 'pending' | 'auditLogs') => {
    if (DEMO || !db) return;
    const map = {
      transactions: ['transactions', 'date'],
      pending: ['pending_infaq', 'transferDate'],
      auditLogs: ['audit_logs', 'createdAt'],
    } as const;
    const [name, orderField] = map[kind];
    const cursor = cursors.current[name];
    if (!cursor) return;
    try {
      const snap = await getDocs(query(
        collection(db, `mosques/${MOSQUE_ID}/${name}`),
        orderBy(orderField, 'desc'), startAfter(cursor), limit(PAGE_SIZE + 1),
      ));
      const hasMore = snap.docs.length > PAGE_SIZE;
      const docs = hasMore ? snap.docs.slice(0, PAGE_SIZE) : snap.docs;
      cursors.current[name] = docs[docs.length - 1] || cursor;
      const items = docs.map((d) => ({ id: d.id, ...(d.data() as object) }));
      setData((prev) => {
        if (!prev) return prev;
        const existing = prev[kind] as { id: string }[];
        const seen = new Set(existing.map((x) => x.id));
        const merged = [...existing, ...items.filter((x) => !seen.has(x.id))];
        return {
          ...prev, [kind]: merged,
          hasMore: { ...prev.hasMore, [kind]: hasMore },
          loadStatus: { ...prev.loadStatus, [name]: { state: hasMore ? 'truncated' : 'ok', count: merged.length } },
        } as AdminData;
      });
    } catch (e) { fail(e); }
  }, [fail]);

  useEffect(() => {
    if (DEMO || !user || !db) return;
    setMemberLoading(true);
    getDoc(doc(db, 'memberships', `${user.uid}_${MOSQUE_ID}`))
      .then((snap) => setMembership(snap.exists() ? ({ id: snap.id, ...(snap.data() as object) } as Membership) : null))
      .catch((e) => { fail(e); setMembership(null); })
      .finally(() => setMemberLoading(false));
  }, [user, fail]);

  useEffect(() => { if (membership?.isActive && !DEMO) void loadData(); }, [membership, loadData]);

  // Rules: detail audit maks 500, entityId maks 200 — potong di satu tempat ini
  // agar label panjang (judul poster/agenda) tidak menggagalkan seluruh batch.
  const auditPayload = (action: string, entity: string, entityId: string, detail: string) => ({
    mosqueId: MOSQUE_ID, action, entity, entityId: entityId.slice(0, 200),
    detail: detail.slice(0, 500), actorUid, actorEmail,
  });

  const pushAuditLocal = (action: string, entity: string, entityId: string, detail: string) => {
    setData((d) => d ? { ...d, auditLogs: [{ id: uid(), ...auditPayload(action, entity, entityId, detail) }, ...d.auditLogs] } : d);
  };

  const saveItem = async (col: string, item: { id: string }, isNew: boolean, label: string) => {
    if (!data) return;
    const urlError = storedUrlError(item);
    if (urlError) throw new Error(urlError);
    if (DEMO) { pushAuditLocal(isNew ? 'create' : 'update', col, item.id, label); notify(`${label} tersimpan (demo).`); return; }
    if (!db) throw new Error('Tidak bisa menyimpan. Coba lagi.');
    const batch = writeBatch(db);
    const ref = doc(db, `mosques/${MOSQUE_ID}/${col}`, item.id);
    // Rules Paket 1: koleksi baru wajib updatedBy=UID penulis di create DAN
    // update (update parsial tanpa updatedBy ditolak bila penulis lain).
    const withUpdatedBy = ['letters', 'letter_templates', 'inventory', 'gallery', 'library_items'].includes(col);
    if (isNew) {
      const payload: Record<string, unknown> = { ...item, mosqueId: MOSQUE_ID, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: actorUid };
      if (withUpdatedBy) payload.updatedBy = actorUid;
      delete payload.id;
      batch.set(ref, payload);
    } else {
      // Parsial: hanya field berubah; createdAt/createdBy lama tidak dikirim ulang.
      const lists: Record<string, { id: string }[]> = {
        banners: data.banners, events: data.events, friday_officers: data.officers,
        letters: data.letters, letter_templates: data.letterTemplates,
        inventory: data.inventory, gallery: data.gallery, library_items: data.libraryItems,
      };
      const old = lists[col]?.find((x) => x.id === item.id) as Record<string, unknown> | undefined;
      const changes = old
        ? diffPaths(old, item, { exclude: ['id', 'mosqueId', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy'] })
        : { ...(item as Record<string, unknown>) };
      delete changes.id; delete changes.createdAt; delete changes.createdBy; delete changes.updatedAt; delete changes.updatedBy;
      if (Object.keys(changes).length === 0) { notify(`${label} tidak berubah.`); return; }
      batch.update(ref, {
        ...changes, mosqueId: MOSQUE_ID, updatedAt: serverTimestamp(),
        ...(withUpdatedBy ? { updatedBy: actorUid } : {}),
      });
    }
    batch.set(doc(collection(db, `mosques/${MOSQUE_ID}/audit_logs`)), { ...auditPayload(isNew ? 'create' : 'update', col, item.id, label), createdAt: serverTimestamp() });
    await batch.commit();
    notify(`${label} tersimpan.`);
  };

  const deleteItem = async (col: string, id: string, label: string) => {
    if (!window.confirm(`Hapus ${label}?`)) return false;
    if (DEMO) { pushAuditLocal('delete', col, id, label); notify(`${label} dihapus (demo).`); return true; }
    if (!db) throw new Error('Tidak bisa menyimpan. Coba lagi.');
    const batch = writeBatch(db);
    batch.delete(doc(db, `mosques/${MOSQUE_ID}/${col}`, id));
    batch.set(doc(collection(db, `mosques/${MOSQUE_ID}/audit_logs`)), { ...auditPayload('delete', col, id, label), createdAt: serverTimestamp() });
    await batch.commit();
    notify(`${label} dihapus.`);
    return true;
  };

  type SaveConfigOptions = { only?: string[]; exclude?: string[]; detail?: string; migrateFeatures?: boolean };
  /**
   * Simpan pengaturan PARSIAL: hanya dot-path berubah yang ditulis, di dalam
   * runTransaction membaca config + summary terbaru. Field lain (termasuk foto
   * data URI dan video dari pengurus lain) tidak dikirim ulang / tidak tertimpa.
   * Perubahan saldo awal ikut menggeser dashboard_summary sebesar selisihnya.
   */
  const saveConfig = async (config: MosqueConfig, opts: SaveConfigOptions = {}) => {
    if (!data) return;
    // Config hanya diubah admin/humas; bendahara/remaja tidak menulis config.
    if (role !== 'admin' && role !== 'humas') {
      throw new Error('Bagian ini hanya bisa diubah admin atau humas.');
    }
    const exclude = ['mosqueId', 'updatedAt', 'updatedBy', ...(opts.exclude || [])];
    // Humas tidak mengubah bagian infaq, apa pun isi formulirnya.
    if (role === 'humas') exclude.push('finance');
    const changedPaths = diffPaths(data.config, config, { only: opts.only, exclude });
    // Kontrak portal: simpan pengaturan fitur/config menulis featuresVersion 1 +
    // semua flag eksplisit, agar false lama contoh tidak menyembunyikan Video/sections.
    // Sesudah migrasi, simpan tak terkait fitur tidak menulis ulang flag (anti tertimpa);
    // flag di dokumen live sudah eksplisit dari simpan migrasi.
    const featureTouched = Object.keys(changedPaths).some((k) => k === 'featuresVersion' || k.startsWith('features.'));
    const forcedPaths = opts.migrateFeatures && ((data.config.featuresVersion || 0) < 1 || featureTouched)
      ? explicitFeaturePaths(config) : {};
    const paths = { ...changedPaths, ...forcedPaths };
    if (Object.keys(paths).length === 0) { notify('Tidak ada perubahan.'); return; }
    for (const value of Object.values(paths)) {
      const urlError = storedUrlError(value);
      if (urlError) throw new Error(urlError);
    }
    if (DEMO) {
      setData((d) => {
        if (!d) return d;
        const nextConfig = applyPaths(d.config, paths);
        const delta = paths['finance.funds'] ? openingDelta(d.config, nextConfig.finance.funds) : null;
        return { ...d, config: nextConfig, summary: delta ? applySummaryDelta(d.summary, delta) : d.summary };
      });
      pushAuditLocal('update', 'config', 'config', opts.detail || 'Data Masjid');
      notify('Tersimpan (demo).');
      return;
    }
    if (!db) throw new Error('Tidak bisa menyimpan. Coba lagi.');
    if (data.loadStatus?.config?.state === 'error') {
      throw new Error('Data belum termuat. Muat ulang dulu.');
    }
    const configRef = doc(db, `mosques/${MOSQUE_ID}/meta/config`);
    const summaryRef = doc(db, `mosques/${MOSQUE_ID}/meta/dashboard_summary`);
    let mergedConfig: MosqueConfig | null = null;
    let nextSummary: DashboardSummary | null = null;
    await runTransaction(db, async (trx) => {
      const [configSnap, summarySnap] = await Promise.all([trx.get(configRef), trx.get(summaryRef)]);
      const live = configSnap.exists()
        ? withPortalContent(mergeConfig(exampleConfig, configSnap.data()))
        : structuredClone(exampleConfig);
      // Pengurus lain sudah migrasi duluan: flag live sudah eksplisit, jangan
      // timpa dengan formulir lama; hanya flag yang benar-benar diubah di sini.
      const writePaths = opts.migrateFeatures && (live.featuresVersion || 0) >= 1
        ? { ...changedPaths, featuresVersion: 1 }
        : paths;
      mergedConfig = applyPaths(live, writePaths);
      if (estimateBytes(mergedConfig) >= CONFIG_SIZE_LIMIT) {
        throw new Error('Foto/gambar terlalu besar. Ganti foto yang lebih kecil.');
      }
      if (configSnap.exists()) {
        trx.update(configRef, { ...writePaths, mosqueId: MOSQUE_ID, updatedAt: serverTimestamp(), updatedBy: actorUid });
      } else {
        trx.set(configRef, { ...mergedConfig, mosqueId: MOSQUE_ID, updatedAt: serverTimestamp(), updatedBy: actorUid });
      }
      // Saldo awal berubah: geser summary dari config TERBARU, bukan dari layar lama.
      const delta = writePaths['finance.funds'] ? openingDelta(live, mergedConfig.finance.funds) : null;
      if (delta && summarySnap.exists()) {
        nextSummary = applySummaryDelta(summarySnap.data() as DashboardSummary, delta);
        trx.set(summaryRef, { ...nextSummary, mosqueId: MOSQUE_ID, updatedAt: serverTimestamp(), updatedBy: actorUid });
      } else if (delta && !data.hasMore?.transactions && !data.hasMore?.pending) {
        nextSummary = computeSummary(mergedConfig, data.transactions, data.pending, MOSQUE_ID);
        trx.set(summaryRef, { ...nextSummary, mosqueId: MOSQUE_ID, updatedAt: serverTimestamp(), updatedBy: actorUid });
      }
      trx.set(doc(collection(db!, `mosques/${MOSQUE_ID}/audit_logs`)), {
        ...auditPayload('update', 'config', 'config', opts.detail || 'Data Masjid'), createdAt: serverTimestamp(),
      });
    });
    setData((d) => d ? {
      ...d,
      config: mergedConfig || applyPaths(d.config, paths),
      summary: nextSummary || d.summary,
      summaryFromServer: nextSummary ? true : d.summaryFromServer,
    } : d);
    notify('Tersimpan.');
  };

  const ctx = {
    data, setData, role, demo: DEMO, notify, fail, saveItem, deleteItem, saveConfig, loadMore, reload: loadData,
    actorUid, actorEmail, auditPayload, pushAuditLocal,
    displayName: membership?.displayName || '',
    go: (p: Page, section = '') => { setPage(p); setPageSection(section); setSidebar(false); if (!section) window.scrollTo({ top: 0 }); },
  };

  if (!DEMO && !firebaseReady) return <ConfigMissing />;
  if (authLoading || memberLoading) return <div className="center-screen"><RefreshCw className="spin" /><p>Memuat…</p></div>;
  if (!DEMO && !user) return <Login onError={setError} error={error} />;
  if (!DEMO && user && (!membership || !membership.isActive)) {
    return (
      <div className="center-screen card-screen">
        <ShieldAlert size={44} className="gold" />
        <h1>Akun Belum Terhubung</h1>
        <p>Akun <strong>{user.email}</strong> belum terhubung ke masjid ini{membership && !membership.isActive ? ' (akun nonaktif)' : ''}. Hubungi admin masjid.</p>
        <details className="notice">
          <summary>Untuk koordinator</summary>
          <p>Buat dokumen <code>memberships/{user.uid}_{MOSQUE_ID}</code> berisi uid, mosqueId, email, displayName, role <code>admin</code>, isActive <code>true</code>, lalu muat ulang.</p>
        </details>
        <p className="muted">Kode akun Anda: <code>{user.uid}</code></p>
        <button className="btn ghost" onClick={() => auth && signOut(auth)}><LogOut size={16} /> Keluar</button>
      </div>
    );
  }

  const menus = MENUS.filter((m) => m.roles.includes(role));
  const activePage = menus.some((m) => m.id === page) ? page : 'dashboard';
  const pendingCount = data?.hasMore?.pending ? (data.summary.pendingInfaqCount || 0) : (data?.pending.filter((p) => p.status === 'pending').length || 0);

  // Navigasi bawah mengikuti jabatan; menu terlarang tidak pernah tampil.
  const bottomPreference: Record<Role, Page[]> = {
    admin: ['dashboard', 'kas', 'jadwal'],
    bendahara: ['dashboard', 'kas'],
    humas: ['dashboard', 'jadwal', 'poster'],
    remaja: ['dashboard', 'poster', 'jadwal'],
  };
  const bottomMenus = bottomPreference[role]
    .map((id) => menus.find((m) => m.id === id))
    .filter((m): m is (typeof menus)[number] => Boolean(m));
  const showMore = menus.length > bottomMenus.length;

  return (
    <div className="shell">
      <aside className={`sidebar ${sidebar ? 'open' : ''}`}>
        <div className="brand">
          <img src={data?.config.profile.logoUrl || '/icon.svg'} alt="" onError={(e) => { e.currentTarget.src = '/icon.svg'; }} />
          <div><strong>{data?.config.profile.name || 'Masjid'}</strong><span>Panel Pengurus</span></div>
          <button className="icon-btn only-mobile" onClick={() => setSidebar(false)} aria-label="Tutup menu"><X /></button>
        </div>
        <nav>
          {menus.map((m) => (
            <button key={m.id} className={activePage === m.id ? 'active' : ''} onClick={() => ctx.go(m.id)}>
              <m.icon size={19} /> {m.label}
              {m.id === 'kas' && pendingCount > 0 && <span className="badge">{pendingCount}</span>}
            </button>
          ))}
        </nav>
        <div className="side-foot">
          <div className="user-chip">
            <strong>{membership?.displayName || actorEmail}</strong>
            <span>{actorEmail} · {ROLE_LABELS[role]}</span>
          </div>
          {DEMO && (
            <label className="demo-role">Lihat sebagai
              <select value={role} onChange={(e) => setMembership((m) => m ? { ...m, role: e.target.value as Role } : m)}>
                {(Object.keys(ROLE_LABELS) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
              </select>
            </label>
          )}
          {!DEMO && <button className="btn ghost block" onClick={() => auth && signOut(auth)}><LogOut size={16} /> Keluar</button>}
        </div>
      </aside>
      {sidebar && <div className="scrim" onClick={() => setSidebar(false)} />}

      <main className="main" data-page={activePage}>
        <header className="topbar">
          <button className="icon-btn only-mobile" onClick={() => setSidebar(true)} aria-label="Buka menu"><Menu /></button>
          <h1>{menus.find((m) => m.id === activePage)?.label}</h1>
          <div className="top-actions">
            {!DEMO && <button className="icon-btn" onClick={() => void loadData()} aria-label="Muat ulang"><RefreshCw className={loading ? 'spin' : ''} size={19} /></button>}
            <button className="icon-btn" onClick={() => setDark(!dark)} aria-label="Mode gelap">{dark ? <Sun size={19} /> : <Moon size={19} />}</button>
          </div>
        </header>

        {DEMO && <div className="demo-banner"><Eye size={17} /> Mode demo — perubahan tidak tersimpan.</div>}
        {data?.config.isExampleData && !DEMO && <div className="warn-banner"><AlertTriangle size={17} /> Masih data contoh. Isi data asli lewat menu Pengurus.</div>}
        {!DEMO && data?.loadStatus && Object.values(data.loadStatus).some((v) => v.state === 'error') && (
          <div className="warn-banner"><AlertTriangle size={17} />
            <span>Sebagian data belum termuat ({Object.entries(data.loadStatus).filter(([, v]) => v.state === 'error').map(([k]) => LOAD_LABELS[k] || k).join(', ')}). Muat ulang dulu sebelum menyimpan.</span>
            <button type="button" className="btn ghost small" onClick={() => void loadData()}>Muat Ulang</button>
          </div>
        )}
        {error && <div className="error-banner"><AlertTriangle size={17} /> {error}<button onClick={() => setError('')} aria-label="Tutup"><X size={16} /></button></div>}
        {toast && <div className="toast"><Check size={17} /> {toast}</div>}

        {!data ? <div className="center-screen"><RefreshCw className="spin" /><p>Memuat…</p></div> : (
          <>
            {activePage === 'dashboard' && <Dashboard ctx={ctx} />}
            {activePage === 'foto' && <FotoPage ctx={ctx} />}
            {activePage === 'jadwal' && <JadwalPage ctx={ctx} />}
            {activePage === 'poster' && <PosterPage ctx={ctx} />}
            {activePage === 'sekretariat' && <SekretariatPage ctx={ctx} />}
            {activePage === 'inventaris' && <InventarisPage ctx={ctx} />}
            {activePage === 'galeri' && <GaleriPage ctx={ctx} />}
            {activePage === 'kas' && <KasPage ctx={ctx} focusSection={pageSection} />}
            {activePage === 'video' && <VideoPage ctx={ctx} />}
            {activePage === 'layanan' && <LayananPage ctx={ctx} />}
            {activePage === 'perpustakaan' && <PerpustakaanPage ctx={ctx} />}
            {activePage === 'notifikasi' && <NotifikasiPage ctx={ctx} />}
            {activePage === 'pengurus' && <PengurusPage ctx={ctx} />}
            {activePage === 'akun' && <AkunPage ctx={ctx} />}
            {activePage === 'cadangan' && <CadanganPage ctx={ctx} />}
          </>
        )}
      </main>

      <nav className="bottom-nav" aria-label="Menu bawah">
        {bottomMenus.map((m) => (
          <button key={m.id} className={activePage === m.id ? 'active' : ''} onClick={() => ctx.go(m.id)}>
            <m.icon size={20} /><span>{m.label}</span>
            {m.id === 'kas' && pendingCount > 0 && <span className="badge">{pendingCount}</span>}
          </button>
        ))}
        {showMore && (
          <button
            className={!bottomMenus.some((m) => m.id === activePage) ? 'active' : ''}
            onClick={() => setSidebar(true)}
          >
            <MoreHorizontal size={20} /><span>Lainnya</span>
          </button>
        )}
      </nav>
    </div>
  );
}

type Ctx = {
  data: AdminData | null;
  setData: React.Dispatch<React.SetStateAction<AdminData | null>>;
  role: Role; demo: boolean; displayName: string;
  notify: (m: string) => void; fail: (e: unknown) => void;
  saveItem: (col: string, item: { id: string }, isNew: boolean, label: string) => Promise<void>;
  deleteItem: (col: string, id: string, label: string) => Promise<boolean>;
  saveConfig: (c: MosqueConfig, opts?: { only?: string[]; exclude?: string[]; detail?: string; migrateFeatures?: boolean }) => Promise<void>;
  loadMore: (kind: 'transactions' | 'pending' | 'auditLogs') => Promise<void>;
  reload: () => Promise<void>;
  actorUid: string; actorEmail: string;
  auditPayload: (a: string, e: string, id: string, d: string) => Record<string, string>;
  pushAuditLocal: (a: string, e: string, id: string, d: string) => void;
  go: (p: Page, section?: string) => void;
};

function ConfigMissing() {
  return (
    <div className="center-screen card-screen">
      <ShieldAlert size={44} className="gold" />
      <h1>Belum Terhubung</h1>
      <p>Sambungan belum lengkap. Hubungi koordinator.</p>
      <a className="btn primary" href="?demo=1">Lihat Demo</a>
    </div>
  );
}

function Login({ error, onError }: { error: string; onError: (s: string) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [sent, setSent] = useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); if (!auth) return;
    setBusy(true); onError(''); setSent('');
    try {
      if (forgot) {
        // Pesan sama terdaftar/tidak, agar email pengurus tidak bisa ditebak orang.
        await sendPasswordResetEmail(auth, email.trim()).catch(() => undefined);
        setSent('Bila email terdaftar, link ganti password terkirim. Periksa kotak masuk.');
      } else {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      }
    } catch (err) { onError(errMsg(err)); } finally { setBusy(false); }
  };
  return (
    <div className="login-wrap">
      <form className="login-card" onSubmit={submit}>
        <img src="/icon.svg" alt="" className="login-logo" />
        <h1>Panel Pengurus</h1>
        <p className="muted">{forgot ? 'Kirim link ganti password ke email Anda.' : 'Masuk untuk mengelola masjid.'}</p>
        {error && <div className="error-banner"><AlertTriangle size={16} /> {error}</div>}
        {sent && <div className="notice"><Check size={16} /> {sent}</div>}
        <label>Email<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="pengurus@email.id" /></label>
        {!forgot && <label>Password<input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" /></label>}
        <button className="btn primary block" disabled={busy}>{busy ? 'Memeriksa…' : forgot ? 'Kirim Link' : 'Masuk'}</button>
        <button type="button" className="link-toggle" onClick={() => { setForgot(!forgot); setSent(''); onError(''); }}>
          {forgot ? 'Kembali masuk' : 'Lupa password?'}
        </button>
        <p className="muted small">Belum punya akun? Hubungi admin masjid.</p>
        <a className="demo-link" href="?demo=1">Lihat Demo</a>
      </form>
    </div>
  );
}

function Dashboard({ ctx }: { ctx: Ctx }) {
  const d = ctx.data!;
  const summary = useMemo(() => displaySummary(d.summary), [d.summary]);
  const nextEvent = [...d.events].filter((e) => e.isActive && new Date(e.startsAt) >= new Date()).sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
  const pendingCount = d.hasMore?.pending ? (summary.pendingInfaqCount || 0) : d.pending.filter((p) => p.status === 'pending').length;
  const canKas = ctx.role === 'admin' || ctx.role === 'bendahara';
  const canVideo = ctx.role === 'admin' || ctx.role === 'humas';
  const firstName = (ctx.displayName || 'Pengurus').trim().split(/\s+/)[0] || 'Pengurus';
  const today = new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const photo = d.config.profile.photoUrl;
  const videos = normalizePortalContent(d.config.content).youtubeVideos;
  const latestVideo = videos[0];
  const posterTayang = d.banners.filter((b) => b.isActive).length;
  const posterDraft = d.banners.filter((b) => !b.isActive).length;
  const menunggu = posterDraft + d.events.filter((e) => !e.isActive).length;
  const bigMenus = MENUS.filter((m) => m.id !== 'dashboard' && m.roles.includes(ctx.role));

  // Ringkasan ukuran mockup tetap; isinya per jabatan, tiap kartu bisa diklik.
  type SummaryCard = { label: string; value: string; sub: string; page: Page; section?: string; badge?: number };
  const cardSaldo: SummaryCard = { label: 'Saldo Kas', value: rupiah(summary.totalBalance), sub: 'Semua pos', page: 'kas' };
  const cardInfaq: SummaryCard = { label: 'Infaq Masuk', value: rupiah(summary.monthIncome), sub: 'Bulan ini', page: 'kas' };
  const cardPerlu: SummaryCard = {
    label: 'Perlu Dicek', value: String(pendingCount),
    sub: pendingCount > 0 ? 'Infaq menunggu' : 'Semua beres',
    page: 'kas', section: 'perlu-dicek', badge: pendingCount,
  };
  const cardAgenda: SummaryCard = {
    label: 'Agenda Terdekat', value: nextEvent ? nextEvent.title : 'Belum ada',
    sub: nextEvent ? fmtDate(nextEvent.startsAt) : ' ', page: 'jadwal',
  };
  const cardPoster: SummaryCard = { label: 'Poster Tayang', value: String(posterTayang), sub: 'Di portal & TV', page: 'poster' };
  const cardVideo: SummaryCard = {
    label: 'Video', value: String(videos.length),
    sub: latestVideo ? latestVideo.title : 'Belum ada video', page: 'video',
  };
  const summaryCards: SummaryCard[] =
    ctx.role === 'bendahara' ? [cardSaldo, cardInfaq, cardPerlu]
    : ctx.role === 'humas' ? [cardAgenda, cardPoster, cardVideo]
    : ctx.role === 'remaja' ? [
        cardAgenda,
        { label: 'Poster Draft', value: String(posterDraft), sub: 'Belum tayang', page: 'poster' },
        { label: 'Menunggu Tampil', value: String(menunggu), sub: 'Poster & agenda', page: 'poster' },
      ]
    : [cardSaldo, cardInfaq, cardPerlu, cardAgenda, cardPoster, cardVideo];

  return (
    <div className="page dashboard">
      <section className="dash-head">
        <img src={d.config.profile.logoUrl || '/icon.svg'} alt="" onError={(e) => { e.currentTarget.src = '/icon.svg'; }} />
        <div>
          <strong>{d.config.profile.name}</strong>
          <span>Panel Pengurus</span>
        </div>
      </section>

      <section className={`welcome-card ${photo ? 'has-photo' : ''}`}>
        {photo && <img className="welcome-photo" src={photo} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
        <div className="welcome-text">
          <h2>Assalamu’alaikum, {firstName}</h2>
          <p>{today}</p>
          {d.config.isExampleData
            ? <p className="welcome-note">Masih data contoh.</p>
            : d.config.profile.tagline && <p className="welcome-note">{d.config.profile.tagline}</p>}
        </div>
      </section>

      <section>
        <h3 className="section-title">Ringkasan</h3>
        <div className="summary-grid">
          {summaryCards.map((c) => (
            <button
              key={c.label}
              type="button"
              className="card summary-card summary-button"
              onClick={() => ctx.go(c.page, c.section)}
            >
              <span>{c.label}</span>
              <strong className="summary-title">{c.value}{(c.badge || 0) > 0 && <span className="badge">{c.badge}</span>}</strong>
              <small>{c.sub}</small>
            </button>
          ))}
        </div>
      </section>

      <section>
        <h3 className="section-title">Menu</h3>
        <div className="big-menu">
          {bigMenus.map((m) => (
            <button key={m.id} type="button" className="big-menu-item" onClick={() => ctx.go(m.id)}>
              <span className="big-menu-icon"><m.icon size={26} /></span>
              <span>{m.label}</span>
              {m.id === 'kas' && pendingCount > 0 && <span className="badge">{pendingCount}</span>}
            </button>
          ))}
        </div>
      </section>

      {canVideo && (
        <section>
          <div className="row-between">
            <h3 className="section-title">Video Terbaru</h3>
            <button type="button" className="link-toggle" onClick={() => ctx.go('video')}>Semua Video</button>
          </div>
          {latestVideo ? (
            <button type="button" className="card video-latest" onClick={() => ctx.go('video')}>
              {youtubeThumb(latestVideo.url)
                ? <img src={youtubeThumb(latestVideo.url)} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                : <span className="video-thumb-empty"><PlayCircle size={34} /></span>}
              <span className="video-latest-text">
                <strong>{latestVideo.title}</strong>
                <small>{[latestVideo.speaker, latestVideo.duration].filter(Boolean).join(' · ') || 'Video kajian'}</small>
              </span>
              <ChevronRight size={20} />
            </button>
          ) : (
            <article className="card"><p className="muted">Belum ada video.</p></article>
          )}
        </section>
      )}

      {canKas && (
        <section>
          <h3 className="section-title">Pos Dana</h3>
          <div className="fund-row">
            {d.config.finance.funds.map((f) => (
              <article className="card fund-card" key={f.id}>
                <span>{f.name}</span>
                <strong>{rupiah(summary.balances[f.id] || 0)}</strong>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function VideoPage({ ctx }: { ctx: Ctx }) {
  const readOnly = ctx.role !== 'admin' && ctx.role !== 'humas';
  const [videos, setVideos] = useState<VideoItem[]>(() => normalizePortalContent(ctx.data!.config.content).youtubeVideos);
  const [link, setLink] = useState('');
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setVideos(normalizePortalContent(ctx.data!.config.content).youtubeVideos);
  }, [ctx.data!.config]);

  const patch = (i: number, part: Partial<VideoItem>) =>
    setVideos((v) => v.map((x, j) => (j === i ? { ...x, ...part } : x)));
  const move = (i: number, dir: -1 | 1) => setVideos((v) => {
    const next = [...v];
    const j = i + dir;
    if (j < 0 || j >= next.length) return v;
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });

  const savedVideos = normalizePortalContent(ctx.data!.config.content).youtubeVideos;
  const dirty = JSON.stringify(videos) !== JSON.stringify(savedVideos);

  const addVideo = async () => {
    // Terima link biasa, Shorts, youtu.be, dan kode semat <iframe ...>.
    const url = canonicalYoutubeUrl(extractEmbedSrc(link));
    if (!link.trim()) return;
    if (videos.length >= 20) { ctx.fail(new Error('Video maksimal 20.')); return; }
    if (!url) { ctx.fail(new Error('Link YouTube tidak terbaca.')); return; }
    setAdding(true); setNote('');
    let title = '';
    try {
      const res = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`);
      if (!res.ok) throw new Error('oembed');
      const json = (await res.json()) as { title?: string };
      title = (json.title || '').trim();
      if (!title) throw new Error('oembed');
    } catch {
      setNote('Judul tidak terbaca, isi manual.');
    } finally {
      setAdding(false);
    }
    // Video baru di paling atas.
    setVideos((v) => [{ id: `video-${uid()}`, title, speaker: '', duration: '', url, kind: videoKind(url) }, ...v]);
    setLink('');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    let cleaned: VideoItem[];
    try { cleaned = cleanVideos(videos); } catch (err) { return ctx.fail(err); }
    setBusy(true);
    try {
      // Parsial: hanya content.youtubeVideos yang ditulis (anti tertimpa pengurus lain).
      const latest = ctx.data!.config;
      await ctx.saveConfig(
        { ...latest, content: { ...(latest.content || {}), youtubeVideos: cleaned } },
        { only: ['content.youtubeVideos'], detail: 'Video' },
      );
      setVideos(cleaned);
      setNote('');
    } catch (err) { ctx.fail(err); } finally { setBusy(false); }
  };

  return (
    <div className="page">
    <form className="fieldset" onSubmit={submit}>
      <div className="notice"><Info size={16} /> 2 video teratas tampil di Beranda; semua video tampil di tab Media.{dirty && !readOnly && <span className="pill">Belum disimpan</span>}</div>
      <fieldset disabled={readOnly || busy} className="fieldset">
        <section className="card">
          <h3>Tambah Video</h3>
          <div className="add-row">
            <input
              value={link} onChange={(e) => setLink(e.target.value)}
              placeholder="Tempel link YouTube" inputMode="url" aria-label="Tempel link YouTube"
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void addVideo(); } }}
            />
            <button type="button" className="btn primary" disabled={adding || !link.trim()} onClick={() => void addVideo()}>
              <Plus size={16} /> {adding ? 'Memuat…' : 'Tambah'}
            </button>
          </div>
          {note && <p className="muted small">{note}</p>}
        </section>

        <section className="card">
          <h3>Daftar Video</h3>
          {videos.length === 0 && <p className="muted">Belum ada video.</p>}
          <div className="video-list">
            {videos.map((v, i) => (
              <article className="video-row" key={v.id || i}>
                {youtubeThumb(v.url)
                  ? <img className="video-thumb" src={youtubeThumb(v.url)} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                  : <span className="video-thumb-empty"><PlayCircle size={28} /></span>}
                <div className="video-fields">
                  <label>Judul<input value={v.title} onChange={(e) => patch(i, { title: e.target.value })} placeholder="Judul video" /></label>
                  <div className="video-fields-row">
                    <label>Pemateri<input value={v.speaker} onChange={(e) => patch(i, { speaker: e.target.value })} placeholder="Boleh kosong" /></label>
                    <label>Durasi<input value={v.duration} onChange={(e) => patch(i, { duration: e.target.value })} placeholder="Boleh kosong" /></label>
                  </div>
                  <label>Link<input value={v.url} onChange={(e) => patch(i, { url: e.target.value, kind: videoKind(e.target.value) })} inputMode="url" /></label>
                  <div className="row-actions">
                    <span className="pill on">{v.kind === 'shorts' ? 'Shorts' : 'Video'}</span>
                    <button type="button" className="btn ghost small" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Naik"><ArrowUp size={15} /> Naik</button>
                    <button type="button" className="btn ghost small" disabled={i === videos.length - 1} onClick={() => move(i, 1)} aria-label="Turun"><ArrowDown size={15} /> Turun</button>
                    <button type="button" className="btn ghost small danger-text" onClick={() => setVideos(videos.filter((_, j) => j !== i))}><Trash2 size={15} /> Hapus</button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      </fieldset>
      {!readOnly && <div className="sticky-actions">{dirty && <span className="pill">Belum disimpan</span>}<button className="btn primary" disabled={busy || !dirty}><Save size={17} /> {busy ? 'Menyimpan…' : 'Simpan'}</button></div>}
    </form>
    {!readOnly && <FeatureSection ctx={ctx} keys={['youtube']} />}
    </div>
  );
}

const FEATURE_LABELS: Record<(typeof FEATURE_KEYS)[number], string> = {
  poster: 'Poster', cashReport: 'Laporan Kas', fridayOfficers: 'Petugas Jumat',
  studySchedule: 'Jadwal Kajian', infaq: 'Infaq', tvMode: 'TV',
  youtube: 'Video', dailyHadith: 'Hadis Harian', services: 'Layanan',
  lostAndFound: 'Barang Tertinggal', feedback: 'Kotak Saran',
};
const PRAYER_LABELS: Record<string, string> = { imsak: 'Imsak', fajr: 'Subuh', sunrise: 'Syuruq', dhuhr: 'Dzuhur', asr: 'Ashar', maghrib: 'Maghrib', isha: 'Isya' };

/** Formulir config satu menu: nilai efektif fitur + tema lama dinormalkan. */
function useConfigForm(ctx: Ctx) {
  const init = useCallback((): MosqueConfig => {
    const c = withPortalContent(structuredClone(ctx.data!.config));
    return {
      ...c,
      features: { ...c.features, ...effectiveFeatures(c) },
      theme: { ...c.theme, preset: normalizeThemePreset(c.theme?.preset) },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.data!.config]);
  const [form, setForm] = useState<MosqueConfig>(init);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setForm(init()); }, [init]);
  const set = (path: string, value: unknown) => setForm((f) => {
    const next = structuredClone(f) as unknown as Record<string, unknown>;
    const parts = path.split('.');
    let cur = next;
    parts.slice(0, -1).forEach((part) => { cur = cur[part] as Record<string, unknown>; });
    cur[parts[parts.length - 1]] = value;
    return next as unknown as MosqueConfig;
  });
  const num = (v: string) => (v === '' ? 0 : Number(v));
  const submit = async (
    build: () => { next: MosqueConfig; only: string[]; detail: string; migrateFeatures?: boolean },
  ) => {
    let built: ReturnType<typeof build>;
    try { built = build(); } catch (err) { return ctx.fail(err); }
    setBusy(true);
    try {
      await ctx.saveConfig(built.next, {
        only: built.only, detail: built.detail, migrateFeatures: built.migrateFeatures,
      });
    } catch (err) { ctx.fail(err); } finally { setBusy(false); }
  };
  return { form, setForm, set, num, busy, submit };
}

const validateImageField = (src: string, max: number) => {
  if (src.trim() && !isUploadedImage(src.trim()) && !validStoredUrl(src)) {
    throw new Error(HTTPS_MESSAGE);
  }
  if (!validImageSource(src, max)) {
    throw new Error('Ada gambar tidak terbaca. Upload ulang dari HP.');
  }
};

/** Saklar tampil/sembunyi bagian portal untuk menu ini saja. */
function FeatureSection({ ctx, keys }: { ctx: Ctx; keys: (keyof typeof FEATURE_LABELS)[] }) {
  const [features, setFeatures] = useState<Record<string, boolean>>(
    () => effectiveFeatures(ctx.data!.config),
  );
  const [busy, setBusy] = useState(false);
  useEffect(() => { setFeatures(effectiveFeatures(ctx.data!.config)); }, [ctx.data!.config]);
  const saved = effectiveFeatures(ctx.data!.config);
  const dirty = keys.some((k) => Boolean(features[k]) !== Boolean(saved[k]));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const latest = ctx.data!.config;
    // Semua flag ditulis eksplisit saat migrasi; flag menu lain memakai nilai
    // efektif terbaru, bukan false sisa contoh.
    const nextFeatures = { ...effectiveFeatures(latest) };
    keys.forEach((k) => { nextFeatures[k] = Boolean(features[k]); });
    setBusy(true);
    try {
      await ctx.saveConfig(
        { ...latest, features: nextFeatures, featuresVersion: 1 },
        { only: [...keys.map((k) => `features.${k}`), 'featuresVersion'], detail: 'Tampil di Portal', migrateFeatures: true },
      );
    } catch (err) { ctx.fail(err); } finally { setBusy(false); }
  };
  return (
    <form className="card" onSubmit={submit}>
      <h3>Tampil di Portal</h3>
      <div className="feature-grid">
        {keys.map((key) => (
          <label className="check" key={key}>
            <input
              type="checkbox" checked={Boolean(features[key])}
              onChange={(e) => setFeatures({ ...features, [key]: e.target.checked })}
            /> {FEATURE_LABELS[key]}
          </label>
        ))}
      </div>
      <div className="form-actions feature-actions">
        {dirty && <span className="pill">Belum disimpan</span>}
        <button className="btn primary" disabled={busy || !dirty}>
          <Save size={16} /> {busy ? 'Menyimpan…' : 'Simpan'}
        </button>
      </div>
    </form>
  );
}

function FotoPage({ ctx }: { ctx: Ctx }) {
  const { form, set, busy, submit } = useConfigForm(ctx);
  const savedPreset = normalizeThemePreset(ctx.data!.config.theme?.preset);
  const dirty = form.profile.photoUrl !== ctx.data!.config.profile.photoUrl
    || form.profile.logoUrl !== ctx.data!.config.profile.logoUrl
    || form.theme.preset !== savedPreset;
  return (
    <form
      className="page"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(() => {
          validateImageField(form.profile.photoUrl, IMAGE_LIMITS.hero);
          validateImageField(form.profile.logoUrl, IMAGE_LIMITS.logo);
          const latest = ctx.data!.config;
          return {
            // Hanya foto, logo, dan pilihan tema; defaultMode lama dipertahankan.
            next: {
              ...latest,
              profile: { ...latest.profile, photoUrl: form.profile.photoUrl, logoUrl: form.profile.logoUrl },
              theme: { ...latest.theme, preset: normalizeThemePreset(form.theme.preset) },
            },
            only: ['profile.photoUrl', 'profile.logoUrl', 'theme.preset'],
            detail: 'Foto & Tema',
          };
        });
      }}
    >
      <fieldset disabled={busy} className="fieldset">
        <section className="card">
          <h3>Foto Masjid</h3>
          <ImageField
            label="Foto Masjid" variant="wide"
            value={form.profile.photoUrl}
            onChange={(v) => set('profile.photoUrl', v)}
            onError={ctx.fail}
            options={{ maxWidth: 1280, maxHeight: 720, maxLength: IMAGE_LIMITS.hero }}
          />
        </section>
        <section className="card">
          <h3>Logo</h3>
          <ImageField
            label="Logo"
            value={form.profile.logoUrl}
            onChange={(v) => set('profile.logoUrl', v)}
            onError={ctx.fail}
            options={{ maxWidth: 512, maxHeight: 512, maxLength: IMAGE_LIMITS.logo, preserveAlpha: true }}
          />
        </section>
        <section className="card">
          <h3>Warna Tema</h3>
          <p className="muted small">Warna portal dan TV mengikuti pilihan ini.</p>
          <div className="theme-grid" role="radiogroup" aria-label="Warna tema">
            {THEME_PRESETS.map((preset) => {
              const selected = form.theme.preset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`theme-swatch ${selected ? 'selected' : ''}`}
                  onClick={() => set('theme.preset', preset.id)}
                >
                  <span
                    className="theme-preview"
                    style={{ background: `linear-gradient(135deg, ${preset.primary} 55%, ${preset.accent})` }}
                  >
                    <span className="theme-preview-bar" style={{ background: preset.soft }} />
                    {selected && <span className="theme-check"><Check size={16} /></span>}
                  </span>
                  <span className="theme-name">{preset.label}</span>
                  {selected && <span className="pill on">Dipilih</span>}
                </button>
              );
            })}
          </div>
        </section>
      </fieldset>
      <div className="sticky-actions">
        {dirty && <span className="pill">Belum disimpan</span>}
        <button className="btn primary" disabled={busy || !dirty}>
          <Save size={17} /> {busy ? 'Menyimpan…' : 'Simpan'}
        </button>
      </div>
    </form>
  );
}

/** Jadwal shalat & iqomah — bagian menu Jadwal (admin/humas). */
function PrayerSection({ ctx }: { ctx: Ctx }) {
  const { form, set, num, busy, submit } = useConfigForm(ctx);
  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(() => {
          if (!Number.isFinite(form.location.latitude) || form.location.latitude < -90 || form.location.latitude > 90) throw new Error('Lintang tidak benar.');
          if (!Number.isFinite(form.location.longitude) || form.location.longitude < -180 || form.location.longitude > 180) throw new Error('Bujur tidak benar.');
          if (!Number.isInteger(form.prayer.hijriAdjustmentDays) || form.prayer.hijriAdjustmentDays < -3 || form.prayer.hijriAdjustmentDays > 3) throw new Error('Koreksi Hijriah antara -3 sampai 3.');
          const inRange = (v: number, min: number, max: number) => Number.isInteger(v) && v >= min && v <= max;
          if (!inRange(form.prayer.quietScreenMinutes, 0, 60)) throw new Error('Layar tenang antara 0 sampai 60 menit.');
          if (Object.values(form.prayer.offsetsMinutes).some((v) => !inRange(v, -30, 30))) throw new Error('Koreksi menit antara -30 sampai 30.');
          if (Object.values(form.prayer.iqamahMinutes).some((v) => !inRange(v, 0, 60))) throw new Error('Iqamah antara 0 sampai 60 menit.');
          checkLength('Kode kota', String(form.location.prayerCityId ?? ''), 64);
          if (!form.prayer.calculationMethod.trim()) throw new Error('Metode hitung wajib diisi.');
          checkLength('Metode hitung', form.prayer.calculationMethod, 64);
          const latest = ctx.data!.config;
          return {
            next: { ...latest, location: form.location, prayer: form.prayer },
            only: ['location', 'prayer'],
            detail: 'Jadwal Shalat',
          };
        });
      }}
    >
      <h3>Jadwal Shalat</h3>
      <fieldset disabled={busy} className="fieldset">
        <h4>Titik Lokasi</h4>
        <div className="form-grid">
          <label>Lintang<input type="number" step="any" value={form.location.latitude} onChange={(e) => set('location.latitude', num(e.target.value))} /></label>
          <label>Bujur<input type="number" step="any" value={form.location.longitude} onChange={(e) => set('location.longitude', num(e.target.value))} /></label>
          <label>Zona Waktu<select value={form.location.timezone} onChange={(e) => set('location.timezone', e.target.value)}>
            <option value="Asia/Jakarta">WIB</option><option value="Asia/Makassar">WITA</option><option value="Asia/Jayapura">WIT</option>
          </select></label>
          <label>Kode Kota<input value={form.location.prayerCityId ?? ''} onChange={(e) => set('location.prayerCityId', e.target.value || null)} placeholder="Boleh kosong" /></label>
          <label>Metode Hitung<input value={form.prayer.calculationMethod} onChange={(e) => set('prayer.calculationMethod', e.target.value)} /></label>
          <label>Koreksi Hijriah<input type="number" min={-3} max={3} step={1} value={form.prayer.hijriAdjustmentDays} onChange={(e) => set('prayer.hijriAdjustmentDays', num(e.target.value))} /></label>
          <label>Layar Tenang<input type="number" min={0} max={60} value={form.prayer.quietScreenMinutes} onChange={(e) => set('prayer.quietScreenMinutes', num(e.target.value))} placeholder="Menit" /></label>
        </div>
        <h4>Koreksi Menit</h4>
        <div className="form-grid compact">
          {Object.keys(PRAYER_LABELS).map((k) => (
            <label key={k}>{PRAYER_LABELS[k]}<input type="number" min={-30} max={30} value={form.prayer.offsetsMinutes[k] ?? 0} onChange={(e) => set(`prayer.offsetsMinutes.${k}`, num(e.target.value))} /></label>
          ))}
        </div>
        <h4>Iqamah</h4>
        <div className="form-grid compact">
          {['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'].map((k) => (
            <label key={k}>{PRAYER_LABELS[k]}<input type="number" min={0} max={60} value={form.prayer.iqamahMinutes[k] ?? 0} onChange={(e) => set(`prayer.iqamahMinutes.${k}`, num(e.target.value))} /></label>
          ))}
        </div>
        <div className="form-actions">
          <button className="btn primary" disabled={busy}><Save size={16} /> {busy ? 'Menyimpan…' : 'Simpan'}</button>
        </div>
      </fieldset>
    </form>
  );
}

/** Infaq/QRIS/rekening/target — bagian menu Kas. Ubah hanya admin (rules);
 *  bendahara melihat saja, mencatat transaksi tetap bisa. */
function FinanceSection({ ctx }: { ctx: Ctx }) {
  const { form, set, num, busy, submit } = useConfigForm(ctx);
  const content = normalizePortalContent(form.content);
  if (ctx.role !== 'admin') {
    const saved = ctx.data!.config;
    const savedContent = normalizePortalContent(saved.content);
    return (
      <section className="card">
        <h3>Infaq, QRIS &amp; Rekening</h3>
        <p className="muted small">Bagian ini diubah admin. Bendahara mencatat transaksi di atas.</p>
        <div className="list">
          {saved.finance.funds.map((f) => (
            <div className="list-item" key={f.id}><div><strong>Saldo Awal {f.name}</strong><p className="muted">{rupiah(f.openingBalance)}</p></div></div>
          ))}
          <div className="list-item"><div><strong>QRIS</strong><p className="muted">{saved.finance.qrisImageUrl ? (saved.finance.qrisMerchantName || 'Terpasang') : 'Belum terpasang'}</p></div></div>
          {saved.finance.bankAccounts.map((a) => (
            <div className="list-item" key={a.id}><div><strong>{a.bank}</strong><p className="muted">{a.accountNumber} · {a.accountName}</p></div></div>
          ))}
          {savedContent.renovation.target > 0 && (
            <div className="list-item"><div><strong>{savedContent.renovation.title || 'Target'}</strong><p className="muted">{rupiah(savedContent.renovation.current)} dari {rupiah(savedContent.renovation.target)}</p></div></div>
          )}
        </div>
      </section>
    );
  }
  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(() => {
          validateImageField(form.finance.qrisImageUrl, IMAGE_LIMITS.qris);
          if (form.finance.funds.some((f) => !Number.isInteger(f.openingBalance) || f.openingBalance < 0 || f.openingBalance > 100000000000)) throw new Error('Saldo awal tidak benar.');
          checkLength('Nama QRIS', form.finance.qrisMerchantName, 160);
          for (const f of form.finance.funds) {
            if (!f.name.trim()) throw new Error('Nama pos dana wajib diisi.');
            checkLength('Nama pos dana', f.name, 80);
          }
          checkCount('Rekening', form.finance.bankAccounts.length, 5);
          for (const a of form.finance.bankAccounts) {
            if (!a.id.trim()) throw new Error('Rekening tidak terbaca. Hapus lalu tambah lagi.');
            checkLength('Kode rekening', a.id, 80);
            checkLength('Bank', a.bank, 80);
            checkLength('Nomor rekening', a.accountNumber, 40);
            checkLength('Nama pemilik rekening', a.accountName, 120);
          }
          const c = normalizePortalContent(form.content);
          checkLength('Judul target', c.renovation.title, 180);
          if (!Number.isInteger(c.renovation.current) || !Number.isInteger(c.renovation.target)
            || c.renovation.current < 0 || c.renovation.target < 0
            || c.renovation.current > 100000000000 || c.renovation.target > 100000000000) {
            throw new Error('Angka target tidak benar.');
          }
          const latest = ctx.data!.config;
          return {
            next: {
              ...latest,
              finance: form.finance,
              content: {
                ...(latest.content || {}),
                renovation: { title: c.renovation.title.trim(), current: c.renovation.current, target: c.renovation.target },
              },
            },
            only: ['finance', 'content.renovation'],
            detail: 'Infaq & Rekening',
          };
        });
      }}
    >
      <h3>Infaq, QRIS &amp; Rekening</h3>
      <fieldset disabled={busy} className="fieldset">
        <div className="form-grid">
          {form.finance.funds.map((f, i) => (
            <label key={f.id}>Saldo Awal {f.name}<input type="number" min={0} value={f.openingBalance} onChange={(e) => {
              const funds = structuredClone(form.finance.funds); funds[i].openingBalance = num(e.target.value); set('finance.funds', funds);
            }} /></label>
          ))}
          <div className="wide">
            <ImageField
              label="QRIS"
              value={form.finance.qrisImageUrl}
              onChange={(v) => set('finance.qrisImageUrl', v)}
              onError={ctx.fail}
              options={{ maxWidth: 1000, maxHeight: 1000, maxLength: IMAGE_LIMITS.qris, preserveAlpha: true }}
              hint="Pakai gambar QRIS resmi, jangan terpotong."
            />
          </div>
          <label>Nama QRIS<input value={form.finance.qrisMerchantName} onChange={(e) => set('finance.qrisMerchantName', e.target.value)} /></label>
        </div>
        <h4>Rekening</h4>
        {form.finance.bankAccounts.map((a, i) => (
          <div className="inline-row" key={a.id}>
            <input placeholder="Bank" aria-label="Bank" value={a.bank} onChange={(e) => { const v = structuredClone(form.finance.bankAccounts); v[i].bank = e.target.value; set('finance.bankAccounts', v); }} />
            <input placeholder="Nomor" aria-label="Nomor rekening" value={a.accountNumber} onChange={(e) => { const v = structuredClone(form.finance.bankAccounts); v[i].accountNumber = e.target.value; set('finance.bankAccounts', v); }} />
            <input placeholder="Nama" aria-label="Nama pemilik" value={a.accountName} onChange={(e) => { const v = structuredClone(form.finance.bankAccounts); v[i].accountName = e.target.value; set('finance.bankAccounts', v); }} />
            <button type="button" className="icon-btn danger" aria-label="Hapus rekening" onClick={() => set('finance.bankAccounts', form.finance.bankAccounts.filter((x) => x.id !== a.id))}><Trash2 size={17} /></button>
          </div>
        ))}
        {form.finance.bankAccounts.length < 5 && <button type="button" className="btn ghost" onClick={() => set('finance.bankAccounts', [...form.finance.bankAccounts, { id: uid(), bank: '', accountNumber: '', accountName: '' }])}><Plus size={16} /> Tambah Rekening</button>}
        <p className="muted small">Pastikan rekening dan QRIS atas nama masjid.</p>
        <h4>Target</h4>
        <div className="form-grid">
          <label className="wide">Judul<input value={content.renovation.title} onChange={(e) => set('content.renovation.title', e.target.value)} placeholder="Boleh kosong" /></label>
          <label>Terkumpul<input type="number" min={0} step={1} value={content.renovation.current} onChange={(e) => set('content.renovation.current', num(e.target.value))} /></label>
          <label>Target<input type="number" min={0} step={1} value={content.renovation.target} onChange={(e) => set('content.renovation.target', num(e.target.value))} /></label>
        </div>
        <div className="form-actions">
          <button className="btn primary" disabled={busy}><Save size={16} /> {busy ? 'Menyimpan…' : 'Simpan'}</button>
        </div>
      </fieldset>
    </form>
  );
}

function LayananPage({ ctx }: { ctx: Ctx }) {
  const { form, set, busy, submit } = useConfigForm(ctx);
  const [services, setServices] = useState<ServiceItem[]>(() => normalizePortalContent(ctx.data!.config.content).services);
  const [lostItems, setLostItems] = useState<LostItem[]>(() => normalizePortalContent(ctx.data!.config.content).lostItems);
  const [donationItems, setDonationItems] = useState<DonationItem[]>(() => normalizePortalContent(ctx.data!.config.content).donationItems);
  useEffect(() => {
    const c = normalizePortalContent(ctx.data!.config.content);
    setServices(c.services);
    setLostItems(c.lostItems);
    setDonationItems(c.donationItems);
  }, [ctx.data!.config]);
  const content = normalizePortalContent(form.content);
  return (
    <div className="page">
      <form
        className="fieldset"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(() => {
            const c = normalizePortalContent(form.content);
            checkLength('Pengumuman', c.announcement, 500);
            checkLength('Teks Arab', c.hadith.arabic, 1000);
            checkLength('Terjemahan', c.hadith.text, 1000);
            checkLength('Sumber hadis', c.hadith.source, 160);
            const hadithParts = [c.hadith.arabic, c.hadith.text, c.hadith.source].filter((v) => v.trim()).length;
            if (hadithParts > 0 && hadithParts < 3) throw new Error('Hadis isi lengkap, atau kosongkan semua.');
            const latest = ctx.data!.config;
            return {
              next: {
                ...latest,
                content: {
                  ...(latest.content || {}),
                  announcement: c.announcement.trim(),
                  hadith: { arabic: c.hadith.arabic.trim(), text: c.hadith.text.trim(), source: c.hadith.source.trim() },
                  services: cleanServices(services),
                  lostItems: cleanLostItems(lostItems),
                  donationItems: cleanDonationItems(donationItems),
                  ambulancePhone: cleanPhone(c.ambulancePhone),
                },
              },
              only: ['content.announcement', 'content.hadith', 'content.services',
                'content.lostItems', 'content.donationItems', 'content.ambulancePhone'],
              detail: 'Layanan',
            };
          });
        }}
      >
        <fieldset disabled={busy} className="fieldset">
          <section className="card">
            <h3>Pengumuman &amp; Hadis</h3>
            <div className="form-grid">
              <label className="wide">Pengumuman
                <textarea rows={2} maxLength={500} value={content.announcement} onChange={(e) => set('content.announcement', e.target.value)} placeholder="Boleh kosong" />
              </label>
              <label className="wide">Hadis — Teks Arab
                <textarea rows={2} dir="rtl" lang="ar" value={content.hadith.arabic} onChange={(e) => set('content.hadith.arabic', e.target.value)} />
              </label>
              <label className="wide">Hadis — Terjemahan
                <textarea rows={2} value={content.hadith.text} onChange={(e) => set('content.hadith.text', e.target.value)} />
              </label>
              <label>Sumber Hadis<input value={content.hadith.source} onChange={(e) => set('content.hadith.source', e.target.value)} placeholder="HR. Bukhari" /></label>
              <label>Ambulans<input inputMode="tel" value={content.ambulancePhone} onChange={(e) => set('content.ambulancePhone', e.target.value)} placeholder="62812… atau 118" /></label>
            </div>
          </section>

          <section className="card">
            <h3>Layanan Jamaah</h3>
            {services.length === 0 && <p className="muted small">Belum ada layanan.</p>}
            <div className="row-forms">
              {services.map((s, i) => (
                <div className="row-form" key={s.id || i}>
                  <div className="row-form-grid service-grid">
                    <label>Ikon<input value={s.icon} onChange={(e) => setServices(services.map((x, j) => j === i ? { ...x, icon: e.target.value } : x))} /></label>
                    <label>Nama<input value={s.title} onChange={(e) => setServices(services.map((x, j) => j === i ? { ...x, title: e.target.value } : x))} /></label>
                    <label>Keterangan<input value={s.description} onChange={(e) => setServices(services.map((x, j) => j === i ? { ...x, description: e.target.value } : x))} /></label>
                    <label>Link (boleh kosong)<input value={s.url} inputMode="url" onChange={(e) => setServices(services.map((x, j) => j === i ? { ...x, url: e.target.value } : x))} placeholder="Tempel link" /></label>
                  </div>
                  <button type="button" className="icon-btn danger" aria-label="Hapus layanan" onClick={() => setServices(services.filter((_, j) => j !== i))}><Trash2 size={17} /></button>
                </div>
              ))}
            </div>
            {services.length < 30 && <button type="button" className="btn ghost" onClick={() => setServices([...services, { id: `layanan-${uid()}`, icon: '🕌', title: '', description: '', url: '' }])}><Plus size={16} /> Tambah Layanan</button>}
          </section>

          <section className="card">
            <h3>Barang Tertinggal</h3>
            {lostItems.length === 0 && <p className="muted small">Belum ada barang.</p>}
            <div className="row-forms">
              {lostItems.map((s, i) => (
                <div className="row-form" key={s.id || i}>
                  <div className="row-form-grid">
                    <label>Nama<input value={s.title} onChange={(e) => setLostItems(lostItems.map((x, j) => j === i ? { ...x, title: e.target.value } : x))} /></label>
                    <label>Detail<input value={s.detail} onChange={(e) => setLostItems(lostItems.map((x, j) => j === i ? { ...x, detail: e.target.value } : x))} /></label>
                    <label>Tanggal<input type="date" value={s.date} onChange={(e) => setLostItems(lostItems.map((x, j) => j === i ? { ...x, date: e.target.value } : x))} /></label>
                  </div>
                  <button type="button" className="icon-btn danger" aria-label="Hapus barang" onClick={() => setLostItems(lostItems.filter((_, j) => j !== i))}><Trash2 size={17} /></button>
                </div>
              ))}
            </div>
            {lostItems.length < 30 && <button type="button" className="btn ghost" onClick={() => setLostItems([...lostItems, { id: `barang-${uid()}`, title: '', detail: '', date: '' }])}><Plus size={16} /> Tambah Barang</button>}
          </section>

          <section className="card">
            <h3>Donasi Barang</h3>
            {donationItems.length === 0 && <p className="muted small">Belum ada donasi barang.</p>}
            <div className="row-forms">
              {donationItems.map((s, i) => (
                <div className="row-form" key={s.id || i}>
                  <div className="row-form-grid two-col">
                    <label>Nama<input value={s.name} onChange={(e) => setDonationItems(donationItems.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} /></label>
                    <label>Jumlah<input value={s.qty} onChange={(e) => setDonationItems(donationItems.map((x, j) => j === i ? { ...x, qty: e.target.value } : x))} placeholder="Contoh: 6 dus" /></label>
                  </div>
                  <button type="button" className="icon-btn danger" aria-label="Hapus donasi" onClick={() => setDonationItems(donationItems.filter((_, j) => j !== i))}><Trash2 size={17} /></button>
                </div>
              ))}
            </div>
            {donationItems.length < 30 && <button type="button" className="btn ghost" onClick={() => setDonationItems([...donationItems, { id: `donasi-${uid()}`, name: '', qty: '' }])}><Plus size={16} /> Tambah Donasi</button>}
          </section>
        </fieldset>
        <div className="sticky-actions">
          <button className="btn primary" disabled={busy}><Save size={17} /> {busy ? 'Menyimpan…' : 'Simpan'}</button>
        </div>
      </form>
      <FeatureSection ctx={ctx} keys={['dailyHadith', 'services', 'lostAndFound', 'feedback']} />
    </div>
  );
}

function PengurusPage({ ctx }: { ctx: Ctx }) {
  const { form, set, busy, submit } = useConfigForm(ctx);
  return (
    <form
      className="page"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(() => {
          if (!form.profile.name.trim()) throw new Error('Nama masjid wajib diisi.');
          if (!validStoredUrl(form.profile.mapsUrl)) throw new Error(`Link Maps: ${HTTPS_MESSAGE}`);
          checkLength('Nama masjid', form.profile.name, 120);
          checkLength('Slogan', form.profile.tagline, 200);
          checkLength('Alamat', form.profile.address, 300);
          checkLength('Kota', form.profile.city, 120);
          checkLength('Provinsi', form.profile.province, 120);
          checkLength('WhatsApp humas', form.profile.whatsappHumas, 24);
          checkLength('Link Maps', form.profile.mapsUrl, 1000);
          checkLength('Sejarah', form.profile.history, 2000);
          checkCount('Pengurus', form.boardMembers.length, 30);
          for (const m of form.boardMembers) {
            checkLength('Nama pengurus', m.name, 160);
            checkLength('Jabatan pengurus', m.role, 120);
          }
          checkCount('Fasilitas', form.facilities.length, 50);
          for (const f of form.facilities) checkLength('Fasilitas', f, 200);
          const latest = ctx.data!.config;
          return {
            next: {
              ...latest,
              isExampleData: form.isExampleData,
              profile: {
                ...latest.profile,
                name: form.profile.name, tagline: form.profile.tagline,
                address: form.profile.address, city: form.profile.city,
                province: form.profile.province, mapsUrl: form.profile.mapsUrl,
                whatsappHumas: form.profile.whatsappHumas, history: form.profile.history,
              },
              boardMembers: form.boardMembers,
              facilities: form.facilities,
            },
            only: ['isExampleData', 'profile.name', 'profile.tagline', 'profile.address',
              'profile.city', 'profile.province', 'profile.mapsUrl', 'profile.whatsappHumas',
              'profile.history', 'boardMembers', 'facilities'],
            detail: 'Pengurus',
          };
        });
      }}
    >
      <fieldset disabled={busy} className="fieldset">
        <section className="card">
          <h3>Masjid</h3>
          <div className="form-grid">
            <label>Nama Masjid<input value={form.profile.name} onChange={(e) => set('profile.name', e.target.value)} required /></label>
            <label>Slogan<input value={form.profile.tagline} onChange={(e) => set('profile.tagline', e.target.value)} /></label>
            <label className="wide">Alamat<input value={form.profile.address} onChange={(e) => set('profile.address', e.target.value)} /></label>
            <label>Kota<input value={form.profile.city} onChange={(e) => set('profile.city', e.target.value)} /></label>
            <label>Provinsi<input value={form.profile.province} onChange={(e) => set('profile.province', e.target.value)} /></label>
            <label>WhatsApp Humas<input value={form.profile.whatsappHumas} onChange={(e) => set('profile.whatsappHumas', e.target.value)} placeholder="62812…" /></label>
            <label>Link Maps<input value={form.profile.mapsUrl} onChange={(e) => set('profile.mapsUrl', e.target.value)} placeholder="Tempel link Maps" /></label>
            <label className="wide">Sejarah<textarea rows={3} value={form.profile.history} onChange={(e) => set('profile.history', e.target.value)} /></label>
            <label className="check wide"><input type="checkbox" checked={form.isExampleData} onChange={(e) => set('isExampleData', e.target.checked)} /> Masih data contoh</label>
          </div>
        </section>

        <section className="card">
          <h3>Struktur Pengurus</h3>
          {form.boardMembers.map((m, i) => (
            <div className="inline-row two" key={m.id}>
              <input placeholder="Nama" aria-label="Nama pengurus" value={m.name} onChange={(e) => { const v = structuredClone(form.boardMembers); v[i].name = e.target.value; set('boardMembers', v); }} />
              <input placeholder="Jabatan" aria-label="Jabatan" value={m.role} onChange={(e) => { const v = structuredClone(form.boardMembers); v[i].role = e.target.value; set('boardMembers', v); }} />
              <button type="button" className="icon-btn danger" aria-label="Hapus pengurus" onClick={() => set('boardMembers', form.boardMembers.filter((x) => x.id !== m.id))}><Trash2 size={17} /></button>
            </div>
          ))}
          {form.boardMembers.length < 30 && <button type="button" className="btn ghost" onClick={() => set('boardMembers', [...form.boardMembers, { id: uid(), name: '', role: '' }])}><Plus size={16} /> Tambah Pengurus</button>}
          <label className="block-label">Fasilitas
            <textarea rows={4} value={form.facilities.join('\n')} onChange={(e) => set('facilities', e.target.value.split('\n').map((s) => s.trim()).filter(Boolean))} placeholder="Satu per baris" />
          </label>
        </section>
      </fieldset>
      <div className="sticky-actions">
        <button className="btn primary" disabled={busy}><Save size={17} /> {busy ? 'Menyimpan…' : 'Simpan'}</button>
      </div>
    </form>
  );
}

function PosterPage({ ctx }: { ctx: Ctx }) {
  const d = ctx.data!;
  const empty: Banner = { id: '', mosqueId: MOSQUE_ID, title: '', subtitle: '', imageUrl: '', linkUrl: '', startsAt: todayIso(), endsAt: '', sortOrder: d.banners.length + 1, isActive: ctx.role !== 'remaja' };
  const [form, setForm] = useState<Banner>(empty);
  const [tv, setTv] = useState(d.config.tv);
  useEffect(() => { setTv(d.config.tv); }, [d.config.tv]);
  const editing = Boolean(form.id);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.imageUrl.trim() && !isUploadedImage(form.imageUrl.trim()) && !validStoredUrl(form.imageUrl)) return ctx.fail(new Error(HTTPS_MESSAGE));
    if (!validImageSource(form.imageUrl, IMAGE_LIMITS.poster)) return ctx.fail(new Error('Gambar poster tidak terbaca. Upload ulang dari HP.'));
    if (!validStoredUrl(form.linkUrl)) return ctx.fail(new Error(`Link tujuan: ${HTTPS_MESSAGE}`));
    if (!form.title.trim()) return ctx.fail(new Error('Judul poster wajib diisi.'));
    if (form.title.trim().length > 160 || form.subtitle.length > 300) return ctx.fail(new Error('Judul/keterangan poster terlalu panjang.'));
    if (form.linkUrl.trim().length > 1000) return ctx.fail(new Error('Link tujuan terlalu panjang.'));
    if (!Number.isInteger(form.sortOrder) || form.sortOrder < -1000 || form.sortOrder > 1000) return ctx.fail(new Error('Urutan poster antara -1000 sampai 1000.'));
    if (form.startsAt && form.endsAt && form.endsAt < form.startsAt) return ctx.fail(new Error('Tanggal selesai sebelum mulai.'));
    if (editing && !canEditContentItem(ctx.role, form, ctx.actorUid)) {
      return ctx.fail(new Error('Poster ini hanya bisa diubah humas.'));
    }
    const item = {
      ...form, id: form.id || uid(), createdBy: form.createdBy || ctx.actorUid,
      isActive: ctx.role === 'remaja' ? false : form.isActive,
    };
    try {
      await ctx.saveItem('banners', item, !editing, `Poster “${item.title}”`);
      ctx.setData((prev) => prev ? { ...prev, banners: editing ? prev.banners.map((b) => b.id === item.id ? item : b) : [...prev.banners, item] } : prev);
      setForm({ ...empty, sortOrder: d.banners.length + 2 });
    } catch (err) { ctx.fail(err); }
  };
  const remove = async (b: Banner) => {
    try { if (await ctx.deleteItem('banners', b.id, `poster “${b.title}”`)) ctx.setData((p) => p ? { ...p, banners: p.banners.filter((x) => x.id !== b.id) } : p); }
    catch (err) { ctx.fail(err); }
  };
  const toggle = async (b: Banner) => {
    const item = { ...b, isActive: !b.isActive };
    try { await ctx.saveItem('banners', item, false, `Poster “${b.title}”`); ctx.setData((p) => p ? { ...p, banners: p.banners.map((x) => x.id === b.id ? item : x) } : p); }
    catch (err) { ctx.fail(err); }
  };

  return (
    <div className="page">
      {ctx.role === 'remaja' && <div className="notice"><Info size={16} /> Poster baru tersimpan sebagai draft. Humas yang menayangkan.</div>}
      <section className="card">
        <h3>{editing ? 'Ubah Poster' : 'Poster Baru'}</h3>
        <form className="form-grid" onSubmit={submit}>
          <label>Judul<input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
          <label>Keterangan<input value={form.subtitle} onChange={(e) => setForm({ ...form, subtitle: e.target.value })} /></label>
          <div className="wide">
            <ImageField
              label="Poster" variant="wide"
              value={form.imageUrl}
              onChange={(v) => setForm((current) => ({ ...current, imageUrl: v }))}
              onError={ctx.fail}
              options={{ maxWidth: 1280, maxHeight: 720, maxLength: IMAGE_LIMITS.poster }}
            />
          </div>
          <label>Link Tujuan<input value={form.linkUrl} inputMode="url" onChange={(e) => setForm({ ...form, linkUrl: e.target.value })} placeholder="Boleh kosong" /></label>
          <label>Mulai<input type="date" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} /></label>
          <label>Selesai<input type="date" value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} /></label>
          <label>Urutan<input type="number" value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) })} /></label>
          <label className="check"><input type="checkbox" disabled={ctx.role === 'remaja'} checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} /> Tampil</label>
          <div className="form-actions">
            <button className="btn primary"><Save size={16} /> {editing ? 'Simpan' : 'Tambah Poster'}</button>
            {editing && <button type="button" className="btn ghost" onClick={() => setForm(empty)}>Batal</button>}
          </div>
        </form>
      </section>

      <section className="grid cards-2">
        {[...d.banners].sort((a, b) => a.sortOrder - b.sortOrder).map((b) => (
          <article className="card poster-card" key={b.id}>
            {b.imageUrl ? <img src={b.imageUrl} alt="" /> : <div className="poster-placeholder"><ImageIcon size={34} /><span>{b.title}</span></div>}
            <div className="row-between"><strong>{b.title}</strong><span className={`pill ${b.isActive ? 'on' : ''}`}>{b.isActive ? 'Tampil' : 'Belum Tampil'}</span></div>
            <p className="muted">{b.subtitle || '-'}<br />Urutan {b.sortOrder} · {fmtDate(b.startsAt)} – {b.endsAt ? fmtDate(b.endsAt) : 'tanpa batas'}</p>
            <div className="row-actions">
              {canEditContentItem(ctx.role, b, ctx.actorUid) && (
                <button className="btn ghost small" onClick={() => setForm(b)}><Pencil size={15} /> Ubah</button>
              )}
              {canPublishContentItem(ctx.role) && <button className="btn ghost small" onClick={() => void toggle(b)}>{b.isActive ? 'Sembunyikan' : 'Tampilkan'}</button>}
              {canDeleteContentItem(ctx.role) && (
                <button className="btn ghost small danger-text" onClick={() => void remove(b)}><Trash2 size={15} /> Hapus</button>
              )}
              {ctx.role === 'remaja' && !b.isActive && b.createdBy !== ctx.actorUid && (
                <span className="muted small">Draft pengurus lain</span>
              )}
            </div>
          </article>
        ))}
        {d.banners.length === 0 && <article className="card"><p className="muted">Belum ada poster.</p></article>}
      </section>

      <section className="card">
        <h3>Mode TV</h3>
        {ctx.role === 'remaja' && <p className="muted small">Bagian TV hanya untuk humas.</p>}
        <fieldset disabled={ctx.role === 'remaja'} className="fieldset">
        <form className="form-grid" onSubmit={async (e) => {
          e.preventDefault();
          if (tv.runningText.length > 500) return ctx.fail(new Error('Teks berjalan maksimal 500 huruf.'));
          if (!Number.isInteger(tv.posterDurationSeconds) || tv.posterDurationSeconds < 3 || tv.posterDurationSeconds > 60) return ctx.fail(new Error('Durasi poster antara 3 sampai 60 detik.'));
          try { await ctx.saveConfig({ ...ctx.data!.config, tv }, { only: ['tv'], detail: 'TV' }); } catch (err) { ctx.fail(err); }
        }}>
          <label className="wide">Teks Berjalan<textarea rows={2} value={tv.runningText} onChange={(e) => setTv({ ...tv, runningText: e.target.value })} /></label>
          <label>Durasi Poster<input type="number" min={3} max={60} value={tv.posterDurationSeconds} onChange={(e) => setTv({ ...tv, posterDurationSeconds: Number(e.target.value) })} placeholder="Detik" /></label>
          <label className="check"><input type="checkbox" checked={tv.showCashBalance} onChange={(e) => setTv({ ...tv, showCashBalance: e.target.checked })} /> Saldo di TV</label>
          <label className="check"><input type="checkbox" checked={tv.showQrPortal} onChange={(e) => setTv({ ...tv, showQrPortal: e.target.checked })} /> QR di TV</label>
          <div className="form-actions"><button className="btn primary"><Save size={16} /> Simpan</button></div>
        </form>
        </fieldset>
      </section>

      {ctx.role !== 'remaja' && <FeatureSection ctx={ctx} keys={['poster', 'tvMode']} />}

      <QrPage ctx={ctx} />
    </div>
  );
}

const RECURRENCE_LABELS: Record<MosqueEvent['recurrence'], string> = { none: 'Sekali', weekly: 'Mingguan', monthly: 'Bulanan' };

function JadwalPage({ ctx }: { ctx: Ctx }) {
  const d = ctx.data!;
  const emptyEvent: MosqueEvent = { id: '', mosqueId: MOSQUE_ID, title: '', speaker: '', description: '', location: 'Ruang utama', startsAt: `${todayIso()}T18:30`, endsAt: `${todayIso()}T20:00`, recurrence: 'none', category: 'kajian', isActive: ctx.role !== 'remaja' };
  const [ev, setEv] = useState<MosqueEvent>(emptyEvent);
  const emptyOfficer: FridayOfficer = { id: '', mosqueId: MOSQUE_ID, date: todayIso(), khatib: '', imam: '', muadzin: '', bilal: '', notes: '' };
  const [off, setOff] = useState<FridayOfficer>(emptyOfficer);

  const submitEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ev.title.trim()) return ctx.fail(new Error('Judul agenda wajib diisi.'));
    if (ev.title.trim().length > 180 || ev.speaker.length > 160 || ev.description.length > 3000 || ev.location.length > 240) {
      return ctx.fail(new Error('Judul/pemateri/keterangan/tempat agenda terlalu panjang.'));
    }
    if (ev.endsAt && ev.endsAt < ev.startsAt) return ctx.fail(new Error('Waktu selesai sebelum mulai.'));
    if (ev.id && !canEditContentItem(ctx.role, ev, ctx.actorUid)) {
      return ctx.fail(new Error('Agenda ini hanya bisa diubah humas.'));
    }
    const item = {
      ...ev, id: ev.id || uid(), createdBy: ev.createdBy || ctx.actorUid,
      isActive: ctx.role === 'remaja' ? false : ev.isActive,
    };
    try {
      await ctx.saveItem('events', item, !ev.id, `Agenda “${item.title}”`);
      ctx.setData((p) => p ? { ...p, events: ev.id ? p.events.map((x) => x.id === item.id ? item : x) : [...p.events, item] } : p);
      setEv(emptyEvent);
    } catch (err) { ctx.fail(err); }
  };
  const submitOfficer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(off.date)) return ctx.fail(new Error('Tanggal petugas tidak benar.'));
    if ([off.khatib, off.imam, off.muadzin, off.bilal].some((v) => v.length > 160) || off.notes.length > 1000) {
      return ctx.fail(new Error('Nama petugas/catatan terlalu panjang.'));
    }
    const item = { ...off, id: off.id || uid() };
    try {
      await ctx.saveItem('friday_officers', item, !off.id, `Petugas Jumat ${item.date}`);
      ctx.setData((p) => p ? { ...p, officers: off.id ? p.officers.map((x) => x.id === item.id ? item : x) : [...p.officers, item] } : p);
      setOff(emptyOfficer);
    } catch (err) { ctx.fail(err); }
  };

  return (
    <div className="page">
      {ctx.role === 'remaja' && <div className="notice"><Info size={16} /> Agenda baru tersimpan sebagai draft. Humas yang menayangkan.</div>}
      {ctx.role !== 'remaja' && <PrayerSection ctx={ctx} />}
      <section className="card">
        <h3>{ev.id ? 'Ubah Agenda' : 'Agenda Baru'}</h3>
        <form className="form-grid" onSubmit={submitEvent}>
          <label>Judul<input required value={ev.title} onChange={(e) => setEv({ ...ev, title: e.target.value })} /></label>
          <label>Pemateri<input value={ev.speaker} onChange={(e) => setEv({ ...ev, speaker: e.target.value })} /></label>
          <label>Mulai<input type="datetime-local" required value={ev.startsAt} onChange={(e) => setEv({ ...ev, startsAt: e.target.value })} /></label>
          <label>Selesai<input type="datetime-local" value={ev.endsAt} onChange={(e) => setEv({ ...ev, endsAt: e.target.value })} /></label>
          <label>Tempat<input value={ev.location} onChange={(e) => setEv({ ...ev, location: e.target.value })} /></label>
          <label>Jenis<select value={ev.category} onChange={(e) => setEv({ ...ev, category: e.target.value as MosqueEvent['category'] })}>
            <option value="kajian">Kajian</option><option value="agenda">Agenda</option><option value="ramadan">Ramadan</option><option value="lainnya">Lainnya</option></select></label>
          <label>Pengulangan<select value={ev.recurrence} onChange={(e) => setEv({ ...ev, recurrence: e.target.value as MosqueEvent['recurrence'] })}>
            <option value="none">Sekali</option><option value="weekly">Mingguan</option><option value="monthly">Bulanan</option></select></label>
          <label className="check"><input type="checkbox" disabled={ctx.role === 'remaja'} checked={ev.isActive} onChange={(e) => setEv({ ...ev, isActive: e.target.checked })} /> Tampil</label>
          <label className="wide">Keterangan<textarea rows={2} value={ev.description} onChange={(e) => setEv({ ...ev, description: e.target.value })} /></label>
          <div className="form-actions"><button className="btn primary"><Save size={16} /> Simpan</button>{ev.id && <button type="button" className="btn ghost" onClick={() => setEv(emptyEvent)}>Batal</button>}</div>
        </form>
      </section>

      <section className="card">
        <h3>Daftar Agenda</h3>
        <div className="list">
          {[...d.events].sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map((e) => (
            <div className="list-item" key={e.id}>
              <div><strong>{e.title}</strong><span className={`pill ${e.isActive ? 'on' : ''}`}>{e.isActive ? 'Tampil' : 'Belum Tampil'}</span>
                <p className="muted">{fmtDate(e.startsAt)} · {e.speaker || '-'} · {e.location} · {RECURRENCE_LABELS[e.recurrence] || e.recurrence}</p></div>
              <div className="row-actions">
                {canEditContentItem(ctx.role, e, ctx.actorUid) && (
                  <button className="btn ghost small" onClick={() => setEv(e)} aria-label="Ubah agenda"><Pencil size={15} /> Ubah</button>
                )}
                {canPublishContentItem(ctx.role) && <button className="btn ghost small" onClick={async () => {
                  const item = { ...e, isActive: !e.isActive };
                  try { await ctx.saveItem('events', item, false, `Agenda “${e.title}”`); ctx.setData((p) => p ? { ...p, events: p.events.map((x) => x.id === e.id ? item : x) } : p); } catch (err) { ctx.fail(err); }
                }}>{e.isActive ? 'Sembunyikan' : 'Tampilkan'}</button>}
                {canDeleteContentItem(ctx.role) && <button className="btn ghost small danger-text" aria-label="Hapus agenda" onClick={async () => {
                  try { if (await ctx.deleteItem('events', e.id, `agenda “${e.title}”`)) ctx.setData((p) => p ? { ...p, events: p.events.filter((x) => x.id !== e.id) } : p); } catch (err) { ctx.fail(err); }
                }}><Trash2 size={15} /> Hapus</button>}
                {ctx.role === 'remaja' && !e.isActive && e.createdBy !== ctx.actorUid && (
                  <span className="muted small">Draft pengurus lain</span>
                )}
              </div>
            </div>
          ))}
          {d.events.length === 0 && <p className="muted">Belum ada agenda.</p>}
        </div>
      </section>

      <section className="card">
        <h3>Petugas Jumat</h3>
        {ctx.role === 'remaja' && <p className="muted small">Petugas Jumat diatur humas.</p>}
        {ctx.role !== 'remaja' && (
        <form className="form-grid" onSubmit={submitOfficer}>
          <label>Tanggal<input type="date" required value={off.date} onChange={(e) => setOff({ ...off, date: e.target.value })} /></label>
          <label>Khatib<input value={off.khatib} onChange={(e) => setOff({ ...off, khatib: e.target.value })} /></label>
          <label>Imam<input value={off.imam} onChange={(e) => setOff({ ...off, imam: e.target.value })} /></label>
          <label>Muadzin<input value={off.muadzin} onChange={(e) => setOff({ ...off, muadzin: e.target.value })} /></label>
          <label>Bilal<input value={off.bilal} onChange={(e) => setOff({ ...off, bilal: e.target.value })} /></label>
          <label>Catatan<input value={off.notes} onChange={(e) => setOff({ ...off, notes: e.target.value })} /></label>
          <div className="form-actions"><button className="btn primary"><Save size={16} /> Simpan</button>{off.id && <button type="button" className="btn ghost" onClick={() => setOff(emptyOfficer)}>Batal</button>}</div>
        </form>
        )}
        <div className="list">
          {[...d.officers].sort((a, b) => a.date.localeCompare(b.date)).map((o) => (
            <div className="list-item" key={o.id}>
              <div><strong>{fmtDate(o.date)}</strong><p className="muted">Khatib {o.khatib || '-'} · Imam {o.imam || '-'} · Muadzin {o.muadzin || '-'} · Bilal {o.bilal || '-'}{o.notes ? ` · ${o.notes}` : ''}</p></div>
              {ctx.role !== 'remaja' && (
              <div className="row-actions">
                <button className="btn ghost small" onClick={() => setOff(o)} aria-label="Ubah petugas"><Pencil size={15} /> Ubah</button>
                <button className="btn ghost small danger-text" aria-label="Hapus petugas" onClick={async () => {
                  try { if (await ctx.deleteItem('friday_officers', o.id, `petugas Jumat ${o.date}`)) ctx.setData((p) => p ? { ...p, officers: p.officers.filter((x) => x.id !== o.id) } : p); } catch (err) { ctx.fail(err); }
                }}><Trash2 size={15} /> Hapus</button>
              </div>
              )}
            </div>
          ))}
          {d.officers.length === 0 && <p className="muted">Belum ada petugas Jumat.</p>}
        </div>
      </section>

      {ctx.role !== 'remaja' && <FeatureSection ctx={ctx} keys={['fridayOfficers', 'studySchedule']} />}
    </div>
  );
}

const METHOD_LABELS: Record<string, string> = { cash: 'Tunai', transfer: 'Transfer', qris: 'QRIS', other: 'Lainnya' };

function KasPage({ ctx, focusSection = '' }: { ctx: Ctx; focusSection?: string }) {
  const d = ctx.data!;
  // Saldo dari summary server (delta transaksional), bukan hitungan daftar yang bisa parsial.
  const summary = useMemo(() => displaySummary(d.summary), [d.summary]);
  const emptyTx: Transaction = { id: '', mosqueId: MOSQUE_ID, type: 'income', fundId: 'operasional', amount: 0, category: '', description: '', date: todayIso(), method: 'cash', source: 'manual', status: 'posted', proofUrl: '', donorName: '' };
  const [form, setForm] = useState<Transaction>(emptyTx);
  const [filterFund, setFilterFund] = useState('all');
  const [busyId, setBusyId] = useState('');
  const [publicDesc, setPublicDesc] = useState<Record<string, string>>({});
  const fundName = (id: string) => d.config.finance.funds.find((f) => f.id === id)?.name || id;
  // Dari kartu Ringkasan "Perlu Dicek": langsung ke daftar infaq menunggu.
  useEffect(() => {
    if (focusSection !== 'perlu-dicek') return;
    const t = window.setTimeout(() => {
      document.getElementById('perlu-dicek')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
    return () => window.clearTimeout(t);
  }, [focusSection]);

  // Kas hanya boleh ditulis bila data yang menentukan summary termuat utuh statusnya:
  // gagal muat = blokir. Daftar terpotong halaman TIDAK memblokir, karena summary
  // digeser delta di dalam transaksi, bukan dihitung ulang dari daftar.
  const loadError = (name: string) => !ctx.demo && d.loadStatus?.[name]?.state === 'error';
  const truncated = Boolean(d.hasMore?.transactions || d.hasMore?.pending);
  const kasBlocked = loadError('transactions') || loadError('pending_infaq')
    || loadError('config') || loadError('dashboard_summary')
    || (!ctx.demo && !d.summaryFromServer && truncated);
  const kasBlockMessage = 'Data kas belum termuat utuh. Muat ulang dulu sebelum mencatat.';
  const guardKas = () => {
    if (!kasBlocked) return false;
    ctx.fail(new Error(kasBlockMessage));
    return true;
  };

  /** Summary berikutnya di dalam transaksi: delta ke summary terbaru, atau benih hitung penuh. */
  const nextSummaryInTrx = (
    summarySnap: DocumentSnapshot, delta: SummaryDelta,
    seed: () => DashboardSummary,
  ): DashboardSummary => (summarySnap.exists()
    ? applySummaryDelta(summarySnap.data() as DashboardSummary, delta)
    : seed());

  const applyLocal = (nextTxs: Transaction[], nextPending: PendingInfaq[], delta: SummaryDelta) => {
    ctx.setData((p) => p ? {
      ...p, transactions: nextTxs, pending: nextPending,
      summary: applySummaryDelta(p.summary, delta), summaryFromServer: true,
    } : p);
  };

  const submitTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (guardKas()) return;
    if (!Number.isInteger(form.amount) || form.amount <= 0 || form.amount > 100000000000) return ctx.fail(new Error('Nominal harus bilangan bulat lebih dari 0.'));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date)) return ctx.fail(new Error('Tanggal tidak benar.'));
    if (!form.category.trim()) return ctx.fail(new Error('Kategori wajib diisi.'));
    if (form.category.trim().length > 80 || form.description.trim().length > 300) return ctx.fail(new Error('Kategori/keterangan terlalu panjang.'));
    if ((form.donorName || '').trim().length > 120) return ctx.fail(new Error('Nama donatur terlalu panjang.'));
    if ((form.proofUrl || '').trim() && !isUploadedImage((form.proofUrl || '').trim()) && !validStoredUrl(form.proofUrl || '')) {
      return ctx.fail(new Error(HTTPS_MESSAGE));
    }
    if (!validImageSource(form.proofUrl || '', IMAGE_LIMITS.poster)) return ctx.fail(new Error('Bukti tidak terbaca. Upload ulang dari HP.'));
    const item: Transaction = { ...form, id: uid(), amount: Math.round(form.amount), status: 'posted', source: 'manual' };
    const nextTxs = [item, ...d.transactions];
    const delta = txDelta(item, 1);
    setBusyId('submit');
    try {
      if (ctx.demo) { applyLocal(nextTxs, d.pending, delta); ctx.pushAuditLocal('create', 'transactions', item.id, item.description); ctx.notify('Transaksi tercatat (demo).'); }
      else {
        if (!db) throw new Error('Tidak bisa menyimpan. Coba lagi.');
        let written: DashboardSummary | null = null;
        await runTransaction(db, async (trx) => {
          const summaryRef = doc(db!, `mosques/${MOSQUE_ID}/meta/dashboard_summary`);
          const summarySnap = await trx.get(summaryRef);
          written = nextSummaryInTrx(summarySnap, delta,
            () => computeSummary(d.config, nextTxs, d.pending, MOSQUE_ID));
          const { id: _id, ...payload } = item;
          trx.set(doc(db!, `mosques/${MOSQUE_ID}/transactions`, item.id), { ...payload, mosqueId: MOSQUE_ID, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: ctx.actorUid });
          trx.set(doc(db!, `mosques/${MOSQUE_ID}/public_transactions`, item.id), { ...publicTx(item), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
          trx.set(summaryRef, { ...written, mosqueId: MOSQUE_ID, updatedAt: serverTimestamp(), updatedBy: ctx.actorUid });
          trx.set(doc(collection(db!, `mosques/${MOSQUE_ID}/audit_logs`)), { ...ctx.auditPayload('create', 'transactions', item.id, `${item.type} ${rupiah(item.amount)} — ${item.description}`), createdAt: serverTimestamp() });
        });
        applyLocal(nextTxs, d.pending, delta);
        if (written) ctx.setData((p) => p ? { ...p, summary: written! } : p);
        ctx.notify('Transaksi tercatat.');
      }
      setForm(emptyTx);
    } catch (err) { ctx.fail(err); } finally { setBusyId(''); }
  };

  const cancelTx = async (t: Transaction) => {
    if (guardKas()) return;
    const reason = window.prompt(`Alasan membatalkan “${t.description}” (${rupiah(t.amount)})?`);
    if (!reason?.trim()) return;
    if (reason.trim().length > 500) return ctx.fail(new Error('Alasan maksimal 500 huruf.'));
    setBusyId(t.id);
    try {
      if (ctx.demo) {
        const cancelled = { ...t, status: 'void' as const, voidReason: reason.trim() };
        applyLocal(d.transactions.map((x) => x.id === t.id ? cancelled : x), d.pending, txDelta(t, -1));
        ctx.pushAuditLocal('void', 'transactions', t.id, reason); ctx.notify('Transaksi dibatalkan (demo).'); return;
      }
      if (!db) throw new Error('Tidak bisa menyimpan. Coba lagi.');
      let latest: Transaction | null = null;
      let written: DashboardSummary | null = null;
      await runTransaction(db, async (trx) => {
        const txRef = doc(db!, `mosques/${MOSQUE_ID}/transactions`, t.id);
        const summaryRef = doc(db!, `mosques/${MOSQUE_ID}/meta/dashboard_summary`);
        const [txSnap, summarySnap] = await Promise.all([trx.get(txRef), trx.get(summaryRef)]);
        if (!txSnap.exists()) throw new Error('Transaksi tidak ditemukan.');
        const current = { id: t.id, ...(txSnap.data() as object) } as Transaction;
        if (current.status !== 'posted') throw new Error('Transaksi sudah dibatalkan.');
        latest = { ...current, status: 'void', voidReason: reason.trim() };
        // Delta dari data terbaru: void transaksi bulan lama hanya menggeser saldo.
        const delta = txDelta(current, -1);
        written = nextSummaryInTrx(summarySnap, delta, () => computeSummary(
          d.config, d.transactions.map((x) => x.id === t.id ? latest! : x), d.pending, MOSQUE_ID,
        ));
        trx.update(txRef, { status: 'void', voidReason: reason.trim(), updatedAt: serverTimestamp(), updatedBy: ctx.actorUid });
        trx.set(doc(db!, `mosques/${MOSQUE_ID}/public_transactions`, t.id), { ...publicTx(latest), updatedAt: serverTimestamp() }, { merge: true });
        trx.set(summaryRef, { ...written, mosqueId: MOSQUE_ID, updatedAt: serverTimestamp(), updatedBy: ctx.actorUid });
        trx.set(doc(collection(db!, `mosques/${MOSQUE_ID}/audit_logs`)), { ...ctx.auditPayload('void', 'transactions', t.id, reason.trim()), createdAt: serverTimestamp() });
      });
      const cancelled = latest!;
      applyLocal(d.transactions.map((x) => x.id === t.id ? cancelled : x), d.pending, txDelta(cancelled, -1));
      if (written) ctx.setData((p) => p ? { ...p, summary: written! } : p);
      ctx.notify('Transaksi dibatalkan.');
    } catch (err) { ctx.fail(err); } finally { setBusyId(''); }
  };

  const approve = async (p: PendingInfaq) => {
    if (p.status !== 'pending' || guardKas()) return;
    if (!window.confirm(`Setujui infaq ${rupiah(p.amount)} dari ${p.donorName || 'donatur'}?`)) return;
    setBusyId(p.id);
    const txId = `infaq_${p.id}`;
    // Keterangan jamaah dari bendahara (default 'Infaq jamaah'); catatan donatur
    // hanya masuk transaksi pribadi, tidak pernah ke transaksi publik.
    const descriptionForPublic = publicInfaqDescription(publicDesc[p.id]);
    const buildTx = (src: PendingInfaq): Transaction => ({
      id: txId, mosqueId: MOSQUE_ID, type: 'income', fundId: src.fundId, amount: Math.round(src.amount),
      category: 'Infaq', description: src.note?.trim() || 'Infaq jamaah',
      publicDescription: descriptionForPublic, date: src.transferDate || todayIso(),
      method: (['cash', 'transfer', 'qris'].includes(src.method) ? src.method : 'other') as Transaction['method'],
      source: 'infaq', referenceId: src.id, donorName: src.donorName, proofUrl: src.proofUrl, status: 'posted',
    });
    try {
      if (ctx.demo) {
        const tx = buildTx(p);
        const already = d.transactions.some((t) => t.id === txId);
        const nextPending = d.pending.map((x) => x.id === p.id ? { ...x, status: 'approved' as const, reviewedBy: ctx.actorUid } : x);
        applyLocal(already ? d.transactions : [tx, ...d.transactions], nextPending,
          already ? {} : { ...txDelta(tx, 1), pendingDelta: -1 });
        ctx.pushAuditLocal('approve_infaq', 'pending_infaq', p.id, rupiah(p.amount));
        ctx.notify(already ? 'Infaq sudah masuk kas (demo).' : 'Infaq masuk kas (demo).');
        return;
      }
      if (!db) throw new Error('Tidak bisa menyimpan. Coba lagi.');
      let written: DashboardSummary | null = null;
      let approvedTx: Transaction | null = null;
      let alreadyCounted = false;
      await runTransaction(db, async (trx) => {
        const pendingRef = doc(db!, `mosques/${MOSQUE_ID}/pending_infaq`, p.id);
        const txRef = doc(db!, `mosques/${MOSQUE_ID}/transactions`, txId);
        const summaryRef = doc(db!, `mosques/${MOSQUE_ID}/meta/dashboard_summary`);
        const [pendingSnap, txSnap, summarySnap] = await Promise.all([
          trx.get(pendingRef), trx.get(txRef), trx.get(summaryRef),
        ]);
        if (!pendingSnap.exists()) throw new Error('Infaq tidak ditemukan.');
        const current = { id: p.id, ...(pendingSnap.data() as object) } as PendingInfaq;
        if (current.status === 'rejected') throw new Error('Infaq ini sudah ditolak.');
        if (current.status === 'approved' && txSnap.exists()) { alreadyCounted = true; return; }
        // Nilai dari dokumen terbaru, bukan layar lama (dua bendahara).
        const tx = buildTx(current);
        approvedTx = tx;
        if (!txSnap.exists()) {
          const delta: SummaryDelta = { ...txDelta(tx, 1), pendingDelta: current.status === 'pending' ? -1 : 0 };
          const nextPending = d.pending.map((x) => x.id === p.id ? { ...x, status: 'approved' as const } : x);
          written = nextSummaryInTrx(summarySnap, delta,
            () => computeSummary(d.config, [tx, ...d.transactions], nextPending, MOSQUE_ID));
          const { id: _id, ...payload } = tx;
          trx.set(txRef, { ...payload, mosqueId: MOSQUE_ID, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: ctx.actorUid });
          trx.set(doc(db!, `mosques/${MOSQUE_ID}/public_transactions`, txId), { ...publicTx(tx), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
          trx.set(summaryRef, { ...written, mosqueId: MOSQUE_ID, updatedAt: serverTimestamp(), updatedBy: ctx.actorUid });
        } else {
          alreadyCounted = true;
          if (current.status === 'pending') {
            written = nextSummaryInTrx(summarySnap, { pendingDelta: -1 },
              () => computeSummary(d.config, d.transactions, d.pending.map((x) => x.id === p.id ? { ...x, status: 'approved' as const } : x), MOSQUE_ID));
            trx.set(summaryRef, { ...written, mosqueId: MOSQUE_ID, updatedAt: serverTimestamp(), updatedBy: ctx.actorUid });
          }
        }
        trx.update(pendingRef, { status: 'approved', reviewedBy: ctx.actorUid, reviewedAt: serverTimestamp(), updatedAt: serverTimestamp() });
        trx.set(doc(collection(db!, `mosques/${MOSQUE_ID}/audit_logs`)), { ...ctx.auditPayload('approve_infaq', 'pending_infaq', p.id, `${rupiah(current.amount)} ke ${current.fundId}`), createdAt: serverTimestamp() });
      });
      const nextPending = d.pending.map((x) => x.id === p.id ? { ...x, status: 'approved' as const, reviewedBy: ctx.actorUid } : x);
      const tx = approvedTx;
      const nextTxs = tx && !d.transactions.some((t) => t.id === txId) ? [tx, ...d.transactions] : d.transactions;
      applyLocal(nextTxs, nextPending, alreadyCounted ? (written ? { pendingDelta: -1 } : {}) : tx ? { ...txDelta(tx, 1), pendingDelta: -1 } : {});
      if (written) ctx.setData((prev) => prev ? { ...prev, summary: written! } : prev);
      ctx.notify(alreadyCounted ? 'Infaq sudah masuk kas.' : 'Infaq masuk kas.');
    } catch (err) { ctx.fail(err); } finally { setBusyId(''); }
  };

  const reject = async (p: PendingInfaq) => {
    if (guardKas()) return;
    const reason = window.prompt(`Alasan menolak infaq ${rupiah(p.amount)} dari ${p.donorName || 'donatur'}?`);
    if (!reason?.trim()) return;
    if (reason.trim().length > 500) return ctx.fail(new Error('Alasan maksimal 500 huruf.'));
    setBusyId(p.id);
    const nextPending = d.pending.map((x) => x.id === p.id ? { ...x, status: 'rejected' as const, rejectionReason: reason.trim(), reviewedBy: ctx.actorUid } : x);
    try {
      if (ctx.demo) { applyLocal(d.transactions, nextPending, { pendingDelta: -1 }); ctx.pushAuditLocal('reject_infaq', 'pending_infaq', p.id, reason); ctx.notify('Infaq ditolak (demo).'); return; }
      if (!db) throw new Error('Tidak bisa menyimpan. Coba lagi.');
      let written: DashboardSummary | null = null;
      await runTransaction(db, async (trx) => {
        const pendingRef = doc(db!, `mosques/${MOSQUE_ID}/pending_infaq`, p.id);
        const summaryRef = doc(db!, `mosques/${MOSQUE_ID}/meta/dashboard_summary`);
        const [pendingSnap, summarySnap] = await Promise.all([trx.get(pendingRef), trx.get(summaryRef)]);
        if (!pendingSnap.exists()) throw new Error('Infaq tidak ditemukan.');
        const current = pendingSnap.data() as PendingInfaq;
        if (current.status !== 'pending') throw new Error('Infaq ini sudah diproses.');
        written = nextSummaryInTrx(summarySnap, { pendingDelta: -1 },
          () => computeSummary(d.config, d.transactions, nextPending, MOSQUE_ID));
        trx.update(pendingRef, { status: 'rejected', rejectionReason: reason.trim(), reviewedBy: ctx.actorUid, reviewedAt: serverTimestamp(), updatedAt: serverTimestamp() });
        trx.set(summaryRef, { ...written, mosqueId: MOSQUE_ID, updatedAt: serverTimestamp(), updatedBy: ctx.actorUid });
        trx.set(doc(collection(db!, `mosques/${MOSQUE_ID}/audit_logs`)), { ...ctx.auditPayload('reject_infaq', 'pending_infaq', p.id, reason.trim()), createdAt: serverTimestamp() });
      });
      applyLocal(d.transactions, nextPending, { pendingDelta: -1 });
      if (written) ctx.setData((prev) => prev ? { ...prev, summary: written! } : prev);
      ctx.notify('Infaq ditolak.');
    } catch (err) { ctx.fail(err); } finally { setBusyId(''); }
  };

  const exportReport = () => {
    if (d.hasMore?.transactions && !window.confirm('Laporan hanya berisi transaksi yang sudah termuat. Lanjut?')) return;
    const rows = [['tanggal', 'jenis', 'pos', 'kategori', 'keterangan', 'cara', 'sumber', 'status', 'nominal'],
      ...d.transactions.map((t) => [
        t.date, t.type === 'income' ? 'Pemasukan' : 'Pengeluaran', fundName(t.fundId), t.category,
        t.description, METHOD_LABELS[t.method] || t.method, t.source === 'infaq' ? 'Infaq' : 'Catatan',
        t.status === 'posted' ? 'Tercatat' : 'Dibatalkan', String(t.amount),
      ])];
    const csv = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    download(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }), `laporan-kas-${todayIso()}.csv`);
    ctx.notify('Laporan diunduh.');
  };

  const shown = d.transactions.filter((t) => filterFund === 'all' || t.fundId === filterFund)
    .sort((a, b) => b.date.localeCompare(a.date));
  const waiting = d.pending.filter((p) => p.status === 'pending');
  const waitingCount = d.hasMore?.pending ? (summary.pendingInfaqCount || 0) : waiting.length;

  return (
    <div className="page">
      {kasBlocked && (
        <div className="warn-banner"><AlertTriangle size={17} /> {kasBlockMessage}
          <button type="button" className="btn ghost small" onClick={() => void ctx.reload()}>Muat Ulang</button>
        </div>
      )}
      <section className="grid cards-3">
        {d.config.finance.funds.map((f) => (
          <article className="card stat" key={f.id}><span>Pos {f.name}</span><strong>{rupiah(summary.balances[f.id] || 0)}</strong></article>
        ))}
      </section>

      <section className="card" id="perlu-dicek">
        <div className="row-between"><h3>Perlu Dicek</h3>{waitingCount > 0 && <span className="badge">{waitingCount}</span>}</div>
        <div className="list">
          {waiting.map((p) => (
            <div className="list-item" key={p.id}>
              <div>
                <strong>{rupiah(p.amount)}</strong> · {p.donorName || 'Tanpa nama'}
                <p className="muted">Pos {fundName(p.fundId)} · {METHOD_LABELS[p.method] || p.method} · {fmtDate(p.transferDate)}{p.note ? ` · Catatan donatur: ${p.note}` : ''}</p>
                <ProofLink src={p.proofUrl} />
                <label className="block-label">Keterangan untuk jamaah
                  <input
                    value={publicDesc[p.id] ?? ''}
                    onChange={(e) => setPublicDesc((prev) => ({ ...prev, [p.id]: e.target.value }))}
                    placeholder="Infaq jamaah" maxLength={180}
                  />
                </label>
              </div>
              <div className="row-actions">
                <button className="btn primary small" disabled={busyId === p.id || kasBlocked} onClick={() => void approve(p)}><Check size={15} /> Setujui</button>
                <button className="btn ghost small danger-text" disabled={busyId === p.id || kasBlocked} onClick={() => void reject(p)}><Ban size={15} /> Tolak</button>
              </div>
            </div>
          ))}
          {waiting.length === 0 && <p className="muted">Tidak ada yang perlu dicek.</p>}
        </div>
        {d.hasMore?.pending && (
          <button type="button" className="btn ghost" onClick={() => void ctx.loadMore('pending')}>Muat Lebih Banyak</button>
        )}
        {d.pending.some((p) => p.status !== 'pending') && (
          <details><summary>Riwayat</summary>
            <div className="list">{d.pending.filter((p) => p.status !== 'pending').map((p) => (
              <div className="list-item" key={p.id}><div><strong>{rupiah(p.amount)}</strong> · {p.donorName}
                <p className="muted">{p.status === 'approved' ? 'Disetujui' : `Ditolak: ${p.rejectionReason || '-'}`} · Pos {fundName(p.fundId)}</p>
                <ProofLink src={p.proofUrl} /></div></div>
            ))}</div>
          </details>
        )}
      </section>

      <section className="card">
        <h3>Catat Transaksi</h3>
        <fieldset disabled={kasBlocked || busyId === 'submit'} className="fieldset">
        <form className="form-grid" onSubmit={submitTx}>
          <label>Jenis<select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as Transaction['type'] })}>
            <option value="income">Pemasukan</option><option value="expense">Pengeluaran</option></select></label>
          <label>Pos<select value={form.fundId} onChange={(e) => setForm({ ...form, fundId: e.target.value as Transaction['fundId'] })}>
            {d.config.finance.funds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
          <label>Nominal<input type="number" min={1} required value={form.amount || ''} onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })} placeholder="Rupiah" /></label>
          <label>Tanggal<input type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
          <label>Kategori<input required value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="Infaq Jumat" /></label>
          <label>Cara<select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value as Transaction['method'] })}>
            <option value="cash">Tunai</option><option value="transfer">Transfer</option><option value="qris">QRIS</option><option value="other">Lainnya</option></select></label>
          <label className="wide">Keterangan<input required value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
          <label>Donatur<input value={form.donorName || ''} onChange={(e) => setForm({ ...form, donorName: e.target.value })} placeholder="Boleh kosong" /></label>
          <div>
            <ImageField
              label="Bukti"
              value={form.proofUrl || ''}
              onChange={(v) => setForm((current) => ({ ...current, proofUrl: v }))}
              onError={ctx.fail}
              options={{ maxWidth: 1280, maxHeight: 1280, maxLength: IMAGE_LIMITS.poster }}
            />
          </div>
          <div className="form-actions"><button className="btn primary"><Plus size={16} /> Catat</button></div>
        </form>
        </fieldset>
        <p className="muted small">Donatur dan bukti tidak tampil ke jamaah.</p>
      </section>

      <section className="card">
        <div className="row-between">
          <h3>Transaksi</h3>
          <div className="row-actions">
            <select value={filterFund} onChange={(e) => setFilterFund(e.target.value)} aria-label="Pilih pos">
              <option value="all">Semua Pos</option>
              {d.config.finance.funds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
            <button className="btn ghost small" onClick={exportReport}><Download size={15} /> Unduh Laporan</button>
          </div>
        </div>
        <div className="table-wrap"><table>
          <thead><tr><th>Tanggal</th><th>Keterangan</th><th>Pos</th><th>Cara</th><th>Status</th><th className="right">Nominal</th><th /></tr></thead>
          <tbody>
            {shown.map((t) => (
              <tr key={t.id} className={t.status === 'void' ? 'void-row' : ''}>
                <td>{fmtDate(t.date)}</td>
                <td><strong>{t.description}</strong><br /><small className="muted">{t.category}{t.source === 'infaq' ? ' · dari infaq' : ''}{t.voidReason ? ` · dibatalkan: ${t.voidReason}` : ''}</small><br /><ProofLink src={t.proofUrl} /></td>
                <td>{fundName(t.fundId)}</td><td>{METHOD_LABELS[t.method] || t.method}</td>
                <td><span className={`pill ${t.status === 'posted' ? 'on' : ''}`}>{t.status === 'posted' ? 'Tercatat' : 'Dibatalkan'}</span></td>
                <td className={`right ${t.type === 'income' ? 'income' : 'expense'}`}>{t.type === 'income' ? '+' : '−'}{rupiah(t.amount)}</td>
                <td>{t.status === 'posted' && <button className="btn ghost small danger-text" disabled={busyId === t.id || kasBlocked} onClick={() => void cancelTx(t)}>Batalkan</button>}</td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan={7} className="muted">Belum ada transaksi.</td></tr>}
          </tbody>
        </table></div>
        {d.hasMore?.transactions && (
          <button type="button" className="btn ghost" onClick={() => void ctx.loadMore('transactions')}>Muat Lebih Banyak</button>
        )}
      </section>

      <FinanceSection ctx={ctx} />
      {ctx.role === 'admin' && <FeatureSection ctx={ctx} keys={['cashReport', 'infaq']} />}
    </div>
  );
}

/* ---------- Sekretariat: surat, template, arsip, cetak A4 ---------- */

type LetterTemplateChoice = {
  id: string; kind: string; name: string; subject: string; body: string;
  builtinKey: string; edited: boolean;
};

function LetterSheet({ ctx, letter }: { ctx: Ctx; letter: Letter }) {
  const profile = ctx.data!.config.profile;
  return (
    <article className="letter-sheet" aria-label={`Surat ${letter.number}`}>
      <header className="letter-kop">
        <img src={profile.logoUrl || '/icon.svg'} alt="" onError={(e) => { e.currentTarget.src = '/icon.svg'; }} />
        <div>
          <strong>{profile.name}</strong>
          <span>{profile.address}</span>
          <span>{[profile.city, profile.province].filter(Boolean).join(', ')}</span>
        </div>
      </header>
      <h2 className="letter-title">{letter.title}</h2>
      <div className="letter-meta">
        <span>Nomor: {letter.number}</span>
        <span>{[profile.city, formatIndonesianDate(letter.date)].filter(Boolean).join(', ')}</span>
      </div>
      <p className="letter-subject">Perihal: {letter.subject}</p>
      {letter.recipient && <p className="letter-recipient">Kepada: {letter.recipient}</p>}
      <div className="letter-body">
        {letter.body.split(/\n{2,}/).map((paragraph, i) => (
          <p key={i}>{paragraph.split('\n').map((line, j) => (
            <span key={j}>{line}{j < paragraph.split('\n').length - 1 && <br />}</span>
          ))}</p>
        ))}
      </div>
      <div className="letter-signer">
        <span>{letter.signerRole}</span>
        <strong>{letter.signerName}</strong>
      </div>
    </article>
  );
}

function SekretariatPage({ ctx }: { ctx: Ctx }) {
  const d = ctx.data!;
  const settings = d.letterSettings;
  const choices: LetterTemplateChoice[] = [
    ...BUILTIN_LETTER_TEMPLATES.map((builtin) => {
      const override = d.letterTemplates.find((t) => t.builtinKey === builtin.key);
      return {
        id: `builtin_${builtin.key}`, kind: builtin.key,
        name: override?.name || builtin.name,
        subject: override?.subject || builtin.subject,
        body: override?.body || builtin.body,
        builtinKey: builtin.key, edited: Boolean(override),
      };
    }),
    ...d.letterTemplates.filter((t) => !t.builtinKey).map((t) => ({
      id: t.id, kind: 'custom', name: t.name, subject: t.subject, body: t.body,
      builtinKey: '', edited: false,
    })),
    { id: 'bebas', kind: 'bebas', name: 'Surat Bebas (dari kosong)', subject: '', body: '', builtinKey: '', edited: false },
  ];
  const [templateId, setTemplateId] = useState(choices[0].id);
  const choice = choices.find((c) => c.id === templateId) || choices[0];
  const [form, setForm] = useState({
    title: choices[0].name, subject: choices[0].subject, recipient: '',
    keperluan: '', tempat: '', date: todayIso(), signerRole: 'Ketua',
    body: renderLetterTemplate(choices[0].body, { tanggal: todayIso() }),
  });
  const [bodyDirty, setBodyDirty] = useState(false);
  const [printLetter, setPrintLetter] = useState<Letter | null>(null);
  const [search, setSearch] = useState('');
  const [templateForm, setTemplateForm] = useState<LetterTemplate | null>(null);
  const [settingsForm, setSettingsForm] = useState<LetterSettings>(settings);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setSettingsForm(d.letterSettings); }, [d.letterSettings]);

  const renderBody = (raw: string, next: typeof form) => renderLetterTemplate(raw, {
    nama: next.recipient, tanggal: next.date,
    keperluan: next.keperluan, tempat: next.tempat,
  });
  const patchForm = (patch: Partial<typeof form>) => {
    setForm((current) => {
      const next = { ...current, ...patch };
      if (!bodyDirty && !('body' in patch)) next.body = renderBody(choice.body, next);
      return next;
    });
  };
  const pickTemplate = (id: string) => {
    const next = choices.find((c) => c.id === id) || choices[0];
    setTemplateId(id);
    setBodyDirty(false);
    setForm((current) => ({
      ...current,
      title: next.kind === 'bebas' ? '' : next.name,
      subject: next.subject,
      body: renderBody(next.body, current),
    }));
  };

  const signerNameOf = (s: LetterSettings, signerRole: string) =>
    (signerRole === 'Sekretaris' ? s.secretaryName : s.chairName).trim();

  const createLetter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const title = form.title.trim(); const subject = form.subject.trim();
    const recipient = form.recipient.trim(); const body = form.body.trim();
    if (!title) return ctx.fail(new Error('Judul surat wajib diisi.'));
    if (!subject) return ctx.fail(new Error('Perihal wajib diisi.'));
    if (!recipient) return ctx.fail(new Error('Penerima wajib diisi.'));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date) || !formatIndonesianDate(form.date)) {
      return ctx.fail(new Error('Tanggal surat tidak benar.'));
    }
    if (!body) return ctx.fail(new Error('Isi surat wajib diisi.'));
    if (title.length > 180 || subject.length > 300 || recipient.length > 200 || body.length > 20000) {
      return ctx.fail(new Error('Judul/perihal/penerima/isi surat terlalu panjang.'));
    }
    if (!signerNameOf(settings, form.signerRole)) {
      return ctx.fail(new Error(`Nama ${form.signerRole.toLowerCase()} belum diisi. Isi di Pengaturan Surat di bawah.`));
    }
    const left = remainingPlaceholders(body);
    if (left.length && !window.confirm(`Isi surat masih mengandung ${left.join(' ')}. Tetap buat surat?`)) return;
    const year = Number(form.date.slice(0, 4));
    const kind = choice.kind;
    const kode = letterKindCode(kind);
    const baseLetter: Letter = {
      id: uid(), mosqueId: MOSQUE_ID, number: '', seq: 0, year,
      templateId: kind === 'bebas' ? '' : choice.id, kind,
      title, subject, recipient, date: form.date, body,
      signerName: signerNameOf(settings, form.signerRole), signerRole: form.signerRole,
      createdBy: ctx.actorUid, updatedBy: ctx.actorUid,
    };
    setBusy(true);
    try {
      if (ctx.demo) {
        const seq = nextLetterSeq(d.letterCounter, year);
        if (!seq) throw new Error('Tahun surat lebih lama dari nomor terakhir. Pakai tanggal tahun berjalan atau lebih baru.');
        const letter = { ...baseLetter, seq, number: formatLetterNumber(settings.numberFormat, seq, form.date, kode) };
        ctx.setData((p) => p ? {
          ...p, letters: [letter, ...p.letters],
          letterCounter: { mosqueId: MOSQUE_ID, year, lastSeq: seq, updatedBy: ctx.actorUid },
        } : p);
        ctx.pushAuditLocal('create', 'letters', letter.id, `Surat ${letter.number} — ${subject}`);
        setPrintLetter(letter);
        ctx.notify(`Surat ${letter.number} tersimpan (demo).`);
        return;
      }
      if (!db) throw new Error('Tidak bisa menyimpan. Coba lagi.');
      // Nomor tanpa dobel: counter + surat + audit dalam satu transaksi.
      // Counter dibaca segar di transaksi; dua pengurus bersamaan tidak
      // mendapat nomor sama (transaksi yang kalah diulang Firestore).
      const counterRef = doc(db, `mosques/${MOSQUE_ID}/meta/letter_counter`);
      const settingsRef = doc(db, `mosques/${MOSQUE_ID}/meta/letter_settings`);
      const letterRef = doc(db, `mosques/${MOSQUE_ID}/letters`, baseLetter.id);
      const auditRef = doc(collection(db, `mosques/${MOSQUE_ID}/audit_logs`));
      let created: Letter | null = null;
      let freshSettings = settings;
      await runTransaction(db, async (trx) => {
        const [counterSnap, settingsSnap] = await Promise.all([trx.get(counterRef), trx.get(settingsRef)]);
        const counter = counterSnap.exists()
          ? normalizeLetterCounter(counterSnap.data(), MOSQUE_ID)
          : defaultLetterCounter(MOSQUE_ID);
        freshSettings = settingsSnap.exists()
          ? normalizeLetterSettings(settingsSnap.data(), MOSQUE_ID)
          : settings;
        const signerName = signerNameOf(freshSettings, form.signerRole);
        if (!signerName) throw new Error(`Nama ${form.signerRole.toLowerCase()} belum diisi. Isi di Pengaturan Surat di bawah.`);
        const seq = nextLetterSeq(counter, year);
        if (!seq) throw new Error('Tahun surat lebih lama dari nomor terakhir. Pakai tanggal tahun berjalan atau lebih baru.');
        const number = formatLetterNumber(freshSettings.numberFormat, seq, form.date, kode);
        created = { ...baseLetter, seq, number, signerName };
        const { id: _id, ...payload } = created;
        trx.set(letterRef, { ...payload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
        trx.set(counterRef, {
          mosqueId: MOSQUE_ID, year, lastSeq: seq,
          updatedAt: serverTimestamp(), updatedBy: ctx.actorUid,
        });
        trx.set(auditRef, {
          ...ctx.auditPayload('create', 'letters', baseLetter.id, `Surat ${number} — ${subject}`),
          createdAt: serverTimestamp(),
        });
      });
      const letter = created as unknown as Letter;
      ctx.setData((p) => p ? {
        ...p, letters: [letter, ...p.letters], letterSettings: freshSettings,
        letterCounter: { mosqueId: MOSQUE_ID, year, lastSeq: letter.seq, updatedBy: ctx.actorUid },
      } : p);
      setPrintLetter(letter);
      ctx.notify(`Surat ${letter.number} tersimpan.`);
    } catch (err) { ctx.fail(err); } finally { setBusy(false); }
  };

  const printNow = () => {
    document.body.classList.add('print-letter');
    const cleanup = () => document.body.classList.remove('print-letter');
    window.addEventListener('afterprint', cleanup, { once: true });
    window.setTimeout(cleanup, 1500);
    window.print();
  };
  const openLetter = (letter: Letter) => {
    setPrintLetter(letter);
    window.setTimeout(() => document.getElementById('surat-cetak')?.scrollIntoView({ behavior: 'smooth' }), 50);
  };
  const removeLetter = async (letter: Letter) => {
    try {
      if (await ctx.deleteItem('letters', letter.id, `surat ${letter.number}`)) {
        ctx.setData((p) => p ? { ...p, letters: p.letters.filter((x) => x.id !== letter.id) } : p);
        if (printLetter?.id === letter.id) setPrintLetter(null);
      }
    } catch (err) { ctx.fail(err); }
  };

  const saveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!templateForm || busy) return;
    const name = templateForm.name.trim(); const subject = templateForm.subject.trim();
    const body = templateForm.body.trim();
    if (!name || !subject || !body) return ctx.fail(new Error('Nama, perihal, dan isi template wajib diisi.'));
    if (name.length > 120 || subject.length > 300 || body.length > 20000) {
      return ctx.fail(new Error('Nama/perihal/isi template terlalu panjang.'));
    }
    const existing = d.letterTemplates.find((t) => t.id === templateForm.id);
    const item: LetterTemplate = {
      ...templateForm, name, subject, body, mosqueId: MOSQUE_ID,
      createdBy: existing?.createdBy || ctx.actorUid, updatedBy: ctx.actorUid,
    };
    setBusy(true);
    try {
      await ctx.saveItem('letter_templates', item, !existing, `Template “${name}”`);
      ctx.setData((p) => p ? {
        ...p,
        letterTemplates: existing
          ? p.letterTemplates.map((t) => t.id === item.id ? item : t)
          : [...p.letterTemplates, item],
      } : p);
      setTemplateForm(null);
    } catch (err) { ctx.fail(err); } finally { setBusy(false); }
  };
  const editChoice = (c: LetterTemplateChoice) => {
    const existing = d.letterTemplates.find((t) => t.id === c.id);
    setTemplateForm(existing || {
      id: c.id, mosqueId: MOSQUE_ID, name: c.name, subject: c.subject, body: c.body,
      builtinKey: c.builtinKey, createdBy: ctx.actorUid, updatedBy: ctx.actorUid,
    });
  };
  const removeTemplate = async (c: LetterTemplateChoice) => {
    const label = c.builtinKey
      ? `editan template “${c.name}” (kembali ke isi bawaan)`
      : `template “${c.name}”`;
    try {
      if (await ctx.deleteItem('letter_templates', c.id, label)) {
        ctx.setData((p) => p ? { ...p, letterTemplates: p.letterTemplates.filter((t) => t.id !== c.id) } : p);
        if (templateForm?.id === c.id) setTemplateForm(null);
      }
    } catch (err) { ctx.fail(err); }
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const chairName = settingsForm.chairName.trim();
    const secretaryName = settingsForm.secretaryName.trim();
    const numberFormat = settingsForm.numberFormat.trim() || DEFAULT_LETTER_NUMBER_FORMAT;
    if (chairName.length > 160 || secretaryName.length > 160 || numberFormat.length > 80) {
      return ctx.fail(new Error('Nama penandatangan/format nomor terlalu panjang.'));
    }
    if (!numberFormat.includes('{nomor}')) {
      return ctx.fail(new Error('Format nomor harus mengandung {nomor} agar nomor tidak dobel.'));
    }
    const next: LetterSettings = {
      mosqueId: MOSQUE_ID, chairName, secretaryName, numberFormat, updatedBy: ctx.actorUid,
    };
    setBusy(true);
    try {
      if (ctx.demo) {
        ctx.setData((p) => p ? { ...p, letterSettings: next } : p);
        ctx.pushAuditLocal('update', 'letter_settings', 'letter_settings', 'Pengaturan Surat');
        ctx.notify('Pengaturan Surat tersimpan (demo).');
        return;
      }
      if (!db) throw new Error('Tidak bisa menyimpan. Coba lagi.');
      const batch = writeBatch(db);
      batch.set(doc(db, `mosques/${MOSQUE_ID}/meta/letter_settings`), {
        ...next, updatedAt: serverTimestamp(),
      }, { merge: true });
      batch.set(doc(collection(db, `mosques/${MOSQUE_ID}/audit_logs`)), {
        ...ctx.auditPayload('update', 'letter_settings', 'letter_settings', 'Pengaturan Surat'),
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      ctx.setData((p) => p ? { ...p, letterSettings: next } : p);
      ctx.notify('Pengaturan Surat tersimpan.');
    } catch (err) { ctx.fail(err); } finally { setBusy(false); }
  };

  const queryText = search.trim().toLowerCase();
  const archive = [...d.letters]
    .sort((a, b) => b.date.localeCompare(a.date) || b.seq - a.seq)
    .filter((l) => !queryText || [l.number, l.title, l.subject, l.recipient, letterKindLabel(l.kind)]
      .some((v) => v.toLowerCase().includes(queryText)));
  const previewSeq = nextLetterSeq(d.letterCounter, new Date().getFullYear()) || 1;

  return (
    <div className="page">
      <section className="card no-print">
        <h3>Buat Surat</h3>
        <form className="form-grid" onSubmit={createLetter}>
          <label>Template<select value={templateId} onChange={(e) => pickTemplate(e.target.value)}>
            {choices.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}{c.builtinKey ? (c.edited ? ' (bawaan, sudah diedit)' : ' (bawaan)') : ''}
              </option>
            ))}
          </select></label>
          <label>Judul<input required value={form.title} onChange={(e) => patchForm({ title: e.target.value })} /></label>
          <label>Perihal<input required value={form.subject} onChange={(e) => patchForm({ subject: e.target.value })} /></label>
          <label>Penerima / Nama<input required value={form.recipient} onChange={(e) => patchForm({ recipient: e.target.value })} placeholder="Pengganti {nama}" /></label>
          <label>Keperluan<input value={form.keperluan} onChange={(e) => patchForm({ keperluan: e.target.value })} placeholder="Boleh kosong" /></label>
          <label>Tempat<input value={form.tempat} onChange={(e) => patchForm({ tempat: e.target.value })} placeholder="Boleh kosong" /></label>
          <label>Tanggal<input type="date" required value={form.date} onChange={(e) => patchForm({ date: e.target.value })} /></label>
          <label>Penandatangan<select value={form.signerRole} onChange={(e) => patchForm({ signerRole: e.target.value })}>
            <option value="Ketua">Ketua{settings.chairName ? ` — ${settings.chairName}` : ''}</option>
            <option value="Sekretaris">Sekretaris{settings.secretaryName ? ` — ${settings.secretaryName}` : ''}</option>
          </select></label>
          <label className="wide">Isi Surat<textarea rows={10} value={form.body}
            onChange={(e) => { setBodyDirty(true); setForm((c) => ({ ...c, body: e.target.value })); }} /></label>
          <p className="muted small wide">
            Nomor otomatis berikutnya sekitar {formatLetterNumber(settings.numberFormat, previewSeq, todayIso(), letterKindCode(choice.kind))}.
            {' '}{'{nama} {tanggal} {keperluan} {tempat}'} di isi template diganti dari kolom di atas
            {bodyDirty ? '; isi sudah diubah manual, pakai tombol Isi Ulang untuk mengganti lagi.' : '.'}
          </p>
          <div className="form-actions">
            <button className="btn primary" disabled={busy}><Save size={16} /> Buat &amp; Simpan Surat</button>
            {choice.kind !== 'bebas' && (
              <button type="button" className="btn ghost" onClick={() => {
                setBodyDirty(false);
                setForm((c) => ({ ...c, body: renderBody(choice.body, c) }));
              }}><RefreshCw size={15} /> Isi Ulang dari Template</button>
            )}
          </div>
        </form>
      </section>

      {printLetter && (
        <section className="card letter-print-wrap" id="surat-cetak">
          <div className="row-between no-print">
            <h3>Surat {printLetter.number}</h3>
            <div className="row-actions">
              <button type="button" className="btn primary small" onClick={printNow}><Printer size={15} /> Cetak / PDF</button>
              <button type="button" className="btn ghost small" onClick={() => setPrintLetter(null)}>Tutup</button>
            </div>
          </div>
          <p className="muted small no-print">PDF lewat dialog cetak browser: pilih “Simpan sebagai PDF”.</p>
          <LetterSheet ctx={ctx} letter={printLetter} />
        </section>
      )}

      <section className="card no-print">
        <h3>Arsip Surat</h3>
        <label className="block-label">Cari Surat
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nomor, judul, perihal, penerima…" />
        </label>
        <div className="list">
          {archive.map((letter) => (
            <div className="list-item" key={letter.id}>
              <div>
                <strong>{letter.number}</strong>
                <span className="pill">{letterKindLabel(letter.kind)}</span>
                <p className="muted">{letter.title} — {letter.subject}<br />
                  {fmtDate(letter.date)} · Kepada {letter.recipient || '-'}</p>
              </div>
              <div className="row-actions">
                <button type="button" className="btn ghost small" onClick={() => openLetter(letter)}><Eye size={15} /> Buka</button>
                <button type="button" className="btn ghost small" onClick={() => { setPrintLetter(letter); window.setTimeout(printNow, 80); }}><Printer size={15} /> Cetak</button>
                <button type="button" className="btn ghost small danger-text" onClick={() => void removeLetter(letter)}><Trash2 size={15} /> Hapus</button>
              </div>
            </div>
          ))}
          {archive.length === 0 && <p className="muted">{d.letters.length ? 'Surat tidak ditemukan.' : 'Belum ada surat.'}</p>}
        </div>
      </section>

      <section className="card no-print">
        <div className="row-between">
          <h3>Template Surat</h3>
          <button type="button" className="btn ghost small" onClick={() => setTemplateForm({
            id: uid(), mosqueId: MOSQUE_ID, name: '', subject: '', body: '',
            builtinKey: '', createdBy: ctx.actorUid, updatedBy: ctx.actorUid,
          })}><Plus size={15} /> Template Baru</button>
        </div>
        <div className="list">
          {choices.filter((c) => c.kind !== 'bebas').map((c) => (
            <div className="list-item" key={c.id}>
              <div>
                <strong>{c.name}</strong>
                <span className="pill">{c.builtinKey ? (c.edited ? 'Bawaan · diedit' : 'Bawaan') : 'Sendiri'}</span>
                <p className="muted">Perihal: {c.subject}</p>
              </div>
              <div className="row-actions">
                <button type="button" className="btn ghost small" onClick={() => pickTemplate(c.id)}>Pakai</button>
                <button type="button" className="btn ghost small" onClick={() => editChoice(c)}><Pencil size={15} /> Ubah</button>
                {(!c.builtinKey || c.edited) && (
                  <button type="button" className="btn ghost small danger-text" onClick={() => void removeTemplate(c)}>
                    <Trash2 size={15} /> {c.builtinKey ? 'Kembalikan Bawaan' : 'Hapus'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
        {templateForm && (
          <form className="form-grid template-form" onSubmit={saveTemplate}>
            <h4 className="wide">{templateForm.builtinKey ? `Ubah Template Bawaan “${templateForm.name}”` : 'Template Sendiri'}</h4>
            <label>Nama Template<input required value={templateForm.name}
              onChange={(e) => setTemplateForm({ ...templateForm, name: e.target.value })} /></label>
            <label>Perihal<input required value={templateForm.subject}
              onChange={(e) => setTemplateForm({ ...templateForm, subject: e.target.value })} /></label>
            <label className="wide">Isi Template<textarea rows={9} required value={templateForm.body}
              onChange={(e) => setTemplateForm({ ...templateForm, body: e.target.value })} /></label>
            <p className="muted small wide">Pakai {'{nama} {tanggal} {keperluan} {tempat}'} di isi; diganti otomatis saat buat surat.</p>
            <div className="form-actions">
              <button className="btn primary" disabled={busy}><Save size={16} /> Simpan Template</button>
              <button type="button" className="btn ghost" onClick={() => setTemplateForm(null)}>Batal</button>
            </div>
          </form>
        )}
      </section>

      <section className="card no-print">
        <h3>Pengaturan Surat</h3>
        <form className="form-grid" onSubmit={saveSettings}>
          <label>Nama Ketua<input value={settingsForm.chairName}
            onChange={(e) => setSettingsForm({ ...settingsForm, chairName: e.target.value })} /></label>
          <label>Nama Sekretaris<input value={settingsForm.secretaryName}
            onChange={(e) => setSettingsForm({ ...settingsForm, secretaryName: e.target.value })} /></label>
          <label className="wide">Format Nomor<input value={settingsForm.numberFormat}
            onChange={(e) => setSettingsForm({ ...settingsForm, numberFormat: e.target.value })}
            placeholder={DEFAULT_LETTER_NUMBER_FORMAT} /></label>
          <p className="muted small wide">
            {'{nomor}'} urut 3 digit, {'{bulan}'} Romawi, {'{tahun}'} tahun, {'{kode}'} kode jenis surat.
            Contoh: {formatLetterNumber(settingsForm.numberFormat, previewSeq, todayIso(), 'SK')}
          </p>
          <div className="form-actions"><button className="btn primary" disabled={busy}><Save size={16} /> Simpan Pengaturan</button></div>
        </form>
      </section>
    </div>
  );
}

/* ---------- Inventaris: barang, pinjam, kembali, riwayat ---------- */

function InventarisPage({ ctx }: { ctx: Ctx }) {
  const d = ctx.data!;
  const empty: InventoryItem = {
    id: '', mosqueId: MOSQUE_ID, name: '', qty: 1, condition: 'baik',
    location: '', photoUrl: '', note: '', borrowedQty: 0, loans: [],
    createdBy: ctx.actorUid, updatedBy: ctx.actorUid,
  };
  const [form, setForm] = useState<InventoryItem>(empty);
  const [search, setSearch] = useState('');
  const [conditionFilter, setConditionFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loanFor, setLoanFor] = useState('');
  const [loanForm, setLoanForm] = useState({ borrower: '', qty: 1, date: todayIso() });
  const [busy, setBusy] = useState(false);
  const editing = Boolean(form.id);

  const replaceLocal = (item: InventoryItem) =>
    ctx.setData((p) => p ? { ...p, inventory: p.inventory.map((x) => x.id === item.id ? item : x) } : p);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const name = form.name.trim();
    if (!name) return ctx.fail(new Error('Nama barang wajib diisi.'));
    if (!Number.isInteger(form.qty) || form.qty < 0 || form.qty > 100000) {
      return ctx.fail(new Error('Jumlah barang tidak benar.'));
    }
    if (form.qty < form.borrowedQty) {
      return ctx.fail(new Error(`Jumlah tidak boleh kurang dari yang sedang dipinjam (${form.borrowedQty}).`));
    }
    if (name.length > 160 || form.location.length > 160 || form.note.length > 1000) {
      return ctx.fail(new Error('Nama/tempat/catatan barang terlalu panjang.'));
    }
    // Foto inventaris hanya data URI upload HP (rules menolak link https).
    if (form.photoUrl && (!isUploadedImage(form.photoUrl) || !validImageSource(form.photoUrl, INVENTORY_PHOTO_LIMIT))) {
      return ctx.fail(new Error('Foto barang tidak terbaca. Upload ulang dari HP.'));
    }
    const item: InventoryItem = {
      ...form, id: form.id || uid(), name,
      location: form.location.trim(), note: form.note.trim(),
      mosqueId: MOSQUE_ID, createdBy: form.createdBy || ctx.actorUid, updatedBy: ctx.actorUid,
    };
    setBusy(true);
    try {
      await ctx.saveItem('inventory', item, !editing, `Barang “${name}”`);
      ctx.setData((p) => p ? {
        ...p,
        inventory: editing ? p.inventory.map((x) => x.id === item.id ? item : x) : [...p.inventory, item],
      } : p);
      setForm(empty);
    } catch (err) { ctx.fail(err); } finally { setBusy(false); }
  };

  const remove = async (item: InventoryItem) => {
    if (item.borrowedQty > 0) {
      return ctx.fail(new Error(`“${item.name}” masih dipinjam ${item.borrowedQty}. Kembalikan dulu sebelum dihapus.`));
    }
    try {
      if (await ctx.deleteItem('inventory', item.id, `barang “${item.name}”`)) {
        ctx.setData((p) => p ? { ...p, inventory: p.inventory.filter((x) => x.id !== item.id) } : p);
        if (form.id === item.id) setForm(empty);
      }
    } catch (err) { ctx.fail(err); }
  };

  // Pinjam/kembali transaksional: baca barang segar, validasi tersedia,
  // tulis riwayat + borrowedQty + audit sekaligus.
  const changeLoan = async (
    item: InventoryItem, action: 'borrow' | 'return',
    apply: (fresh: InventoryItem) => InventoryItem, detail: string,
  ) => {
    if (busy) return;
    setBusy(true);
    try {
      if (ctx.demo) {
        const next = { ...apply(item), updatedBy: ctx.actorUid };
        replaceLocal(next);
        ctx.pushAuditLocal(action, 'inventory', item.id, detail);
        ctx.notify(action === 'borrow' ? 'Pinjaman tercatat (demo).' : 'Barang kembali (demo).');
        return;
      }
      if (!db) throw new Error('Tidak bisa menyimpan. Coba lagi.');
      const ref = doc(db, `mosques/${MOSQUE_ID}/inventory`, item.id);
      const auditRef = doc(collection(db, `mosques/${MOSQUE_ID}/audit_logs`));
      let next: InventoryItem | null = null;
      await runTransaction(db, async (trx) => {
        const snap = await trx.get(ref);
        if (!snap.exists()) throw new Error('Barang sudah tidak ada. Muat ulang.');
        const fresh = normalizeInventoryItem({ id: snap.id, ...(snap.data() as object) });
        next = { ...apply(fresh), updatedBy: ctx.actorUid };
        trx.update(ref, {
          loans: next.loans, borrowedQty: next.borrowedQty, mosqueId: MOSQUE_ID,
          updatedAt: serverTimestamp(), updatedBy: ctx.actorUid,
        });
        trx.set(auditRef, { ...ctx.auditPayload(action, 'inventory', item.id, detail), createdAt: serverTimestamp() });
      });
      if (next) replaceLocal(next);
      ctx.notify(action === 'borrow' ? 'Pinjaman tercatat.' : 'Barang kembali.');
    } catch (err) { ctx.fail(err); } finally { setBusy(false); }
  };

  const borrow = async (item: InventoryItem) => {
    const borrower = loanForm.borrower.trim();
    const error = validateLoan(item, borrower, loanForm.qty);
    if (error) return ctx.fail(new Error(error));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(loanForm.date)) return ctx.fail(new Error('Tanggal pinjam tidak benar.'));
    await changeLoan(item, 'borrow', (fresh) => {
      const freshError = validateLoan(fresh, borrower, loanForm.qty);
      if (freshError) throw new Error(freshError);
      return applyLoan(fresh, {
        id: uid(), borrower, qty: loanForm.qty, date: loanForm.date, returnedDate: '',
      });
    }, `Pinjam ${loanForm.qty} ${item.name} oleh ${borrower}`);
    setLoanFor('');
    setLoanForm({ borrower: '', qty: 1, date: todayIso() });
  };

  const queryText = search.trim().toLowerCase();
  const items = [...d.inventory]
    .sort((a, b) => a.name.localeCompare(b.name))
    .filter((item) => (!queryText || [item.name, item.location, item.note]
      .some((v) => v.toLowerCase().includes(queryText)))
      && (conditionFilter === 'all' || item.condition === conditionFilter)
      && (statusFilter === 'all' || inventoryStatus(item) === statusFilter));

  return (
    <div className="page">
      <section className="card">
        <h3>{editing ? 'Ubah Barang' : 'Barang Baru'}</h3>
        <form className="form-grid" onSubmit={submit}>
          <label>Nama Barang<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label>Jumlah<input type="number" min={0} required value={form.qty}
            onChange={(e) => setForm({ ...form, qty: Number(e.target.value) })} /></label>
          <label>Kondisi<select value={form.condition}
            onChange={(e) => setForm({ ...form, condition: e.target.value as InventoryItem['condition'] })}>
            {INVENTORY_CONDITIONS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select></label>
          <label>Tempat Simpan<input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="Mis. Gudang" /></label>
          <label className="wide">Catatan<input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Boleh kosong" /></label>
          <div className="wide image-field">
            <div className="row-between"><strong>Foto Barang</strong>{form.photoUrl && <span className="pill on">Terpasang</span>}</div>
            {form.photoUrl
              ? <div className="image-preview square"><img src={form.photoUrl} alt="Foto barang" /></div>
              : <p className="muted small">Belum ada foto. Upload dari HP, otomatis dikecilkan.</p>}
            <div className="row-actions">
              <ImageUploadButton
                label={form.photoUrl ? 'Ganti Foto' : 'Upload dari HP'}
                options={{ maxWidth: 1200, maxHeight: 1200, maxLength: INVENTORY_PHOTO_LIMIT }}
                onChange={(v) => setForm((c) => ({ ...c, photoUrl: v }))}
                onError={ctx.fail}
              />
              {form.photoUrl && (
                <button type="button" className="btn ghost small danger-text"
                  onClick={() => setForm({ ...form, photoUrl: '' })}><Trash2 size={15} /> Hapus Foto</button>
              )}
            </div>
          </div>
          <div className="form-actions">
            <button className="btn primary" disabled={busy}><Save size={16} /> {editing ? 'Simpan' : 'Tambah Barang'}</button>
            {editing && <button type="button" className="btn ghost" onClick={() => setForm(empty)}>Batal</button>}
          </div>
        </form>
      </section>

      <section className="card">
        <h3>Daftar Barang</h3>
        <div className="form-grid compact">
          <label>Cari<input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nama / tempat…" /></label>
          <label>Kondisi<select value={conditionFilter} onChange={(e) => setConditionFilter(e.target.value)}>
            <option value="all">Semua Kondisi</option>
            {INVENTORY_CONDITIONS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select></label>
          <label>Status<select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="all">Semua Status</option>
            <option value="tersedia">Tersedia</option>
            <option value="dipinjam">Dipinjam</option>
          </select></label>
        </div>
        <div className="list inventory-list">
          {items.map((item) => {
            const available = inventoryAvailable(item);
            const status = inventoryStatus(item);
            return (
              <div className="list-item inventory-item" key={item.id}>
                {item.photoUrl
                  ? <img className="inventory-thumb" src={item.photoUrl} alt="" />
                  : <span className="inventory-thumb placeholder"><Package size={24} /></span>}
                <div className="inventory-info">
                  <strong>{item.name}</strong>
                  <span className={`pill ${status === 'tersedia' ? 'on' : ''}`}>
                    {status === 'tersedia' ? 'Tersedia' : `Dipinjam ${item.borrowedQty}`}
                  </span>
                  <span className="pill">{inventoryConditionLabel(item.condition)}</span>
                  <p className="muted">
                    Tersedia {available} dari {item.qty}
                    {item.location ? ` · ${item.location}` : ''}
                    {item.note ? ` · ${item.note}` : ''}
                  </p>
                  {item.loans.length > 0 && (
                    <div className="loan-history">
                      {[...item.loans].sort((a, b) => b.date.localeCompare(a.date)).map((loan) => (
                        <div className="loan-row" key={loan.id}>
                          <span>{loan.borrower} · {loan.qty} · {fmtDate(loan.date)}
                            {loan.returnedDate ? ` · kembali ${fmtDate(loan.returnedDate)}` : ' · belum kembali'}</span>
                          {!loan.returnedDate && (
                            <button type="button" className="btn ghost small" disabled={busy}
                              onClick={() => void changeLoan(item, 'return',
                                (fresh) => applyReturn(fresh, loan.id, todayIso()),
                                `Kembali ${loan.qty} ${item.name} dari ${loan.borrower}`)}>
                              <Undo2 size={14} /> Kembali
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {loanFor === item.id && (
                    <div className="loan-form">
                      <label>Peminjam<input value={loanForm.borrower}
                        onChange={(e) => setLoanForm({ ...loanForm, borrower: e.target.value })} /></label>
                      <label>Jumlah<input type="number" min={1} max={available} value={loanForm.qty}
                        onChange={(e) => setLoanForm({ ...loanForm, qty: Number(e.target.value) })} /></label>
                      <label>Tanggal<input type="date" value={loanForm.date}
                        onChange={(e) => setLoanForm({ ...loanForm, date: e.target.value })} /></label>
                      <div className="row-actions">
                        <button type="button" className="btn primary small" disabled={busy}
                          onClick={() => void borrow(item)}>Catat Pinjam</button>
                        <button type="button" className="btn ghost small" onClick={() => setLoanFor('')}>Batal</button>
                      </div>
                    </div>
                  )}
                </div>
                <div className="row-actions">
                  <button type="button" className="btn ghost small" onClick={() => setForm(item)}><Pencil size={15} /> Ubah</button>
                  <button type="button" className="btn ghost small" disabled={available < 1}
                    onClick={() => { setLoanFor(item.id); setLoanForm({ borrower: '', qty: 1, date: todayIso() }); }}>
                    Pinjam
                  </button>
                  <button type="button" className="btn ghost small danger-text" onClick={() => void remove(item)}><Trash2 size={15} /> Hapus</button>
                </div>
              </div>
            );
          })}
          {items.length === 0 && <p className="muted">{d.inventory.length ? 'Barang tidak ditemukan.' : 'Belum ada barang.'}</p>}
        </div>
      </section>
    </div>
  );
}

/* ---------- Galeri: upload HP, draft remaja, tampil/TV ---------- */

/** Upload satu foto, hasil dua ukuran: thumbnail kecil + foto besar.
 *  Re-encode canvas membuang EXIF (termasuk lokasi) dari foto HP. */
function GalleryUploadButton({ label, onChange, onError }: {
  label: string;
  onChange: (thumbUrl: string, photoUrl: string) => void;
  onError: (error: unknown) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <button type="button" className="btn primary small" disabled={busy} onClick={() => inputRef.current?.click()}>
        <Upload size={15} /> {busy ? 'Memproses…' : label}
      </button>
      <input ref={inputRef} type="file" accept="image/*" hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file) return;
          setBusy(true);
          void (async () => {
            const thumbUrl = await imageFileToDataUrl(file,
              { maxWidth: 480, maxHeight: 480, maxLength: GALLERY_THUMB_LIMIT });
            const photoUrl = await imageFileToDataUrl(file,
              { maxWidth: 1600, maxHeight: 1600, maxLength: GALLERY_PHOTO_LIMIT });
            onChange(thumbUrl, photoUrl);
          })().catch(onError).finally(() => setBusy(false));
        }} />
    </>
  );
}

function GaleriPage({ ctx }: { ctx: Ctx }) {
  const d = ctx.data!;
  const canManage = ctx.role === 'admin' || ctx.role === 'humas';
  const empty: GalleryItem = {
    id: '', mosqueId: MOSQUE_ID, title: '', date: todayIso(),
    thumbUrl: '', photoUrl: '', isActive: canManage, showOnTv: false,
    status: canManage ? 'approved' : 'draft',
    createdBy: ctx.actorUid, updatedBy: ctx.actorUid,
  };
  const [form, setForm] = useState<GalleryItem>(empty);
  const [busy, setBusy] = useState(false);
  // Ganti jabatan (demo) tidak membawa status/toggle jabatan sebelumnya.
  useEffect(() => { setForm(empty); }, [ctx.role]); // eslint-disable-line react-hooks/exhaustive-deps
  const editing = Boolean(form.id);
  const visibleCount = galleryVisibleCount(d.gallery);
  const overLimit = galleryOverLimit(d.gallery);
  const drafts = [...d.gallery].filter((g) => g.status === 'draft')
    .sort((a, b) => b.date.localeCompare(a.date));
  const shown = visibleGalleryFor(ctx.role, d.gallery, ctx.actorUid)
    .filter((g) => canManage ? g.status === 'approved' : true)
    .sort((a, b) => b.date.localeCompare(a.date));

  const replaceLocal = (item: GalleryItem) =>
    ctx.setData((p) => p ? { ...p, gallery: p.gallery.map((x) => x.id === item.id ? item : x) } : p);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const title = form.title.trim();
    if (!title) return ctx.fail(new Error('Judul foto wajib diisi.'));
    if (title.length > 180) return ctx.fail(new Error('Judul foto terlalu panjang.'));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date)) return ctx.fail(new Error('Tanggal foto tidak benar.'));
    if (!form.photoUrl || !form.thumbUrl) return ctx.fail(new Error('Upload foto dulu dari HP.'));
    // Foto galeri hanya data URI upload HP (rules menolak link https).
    if (!isUploadedImage(form.photoUrl) || !validImageSource(form.photoUrl, GALLERY_PHOTO_LIMIT)
      || !isUploadedImage(form.thumbUrl) || !validImageSource(form.thumbUrl, GALLERY_THUMB_LIMIT)) {
      return ctx.fail(new Error('Foto tidak terbaca. Upload ulang dari HP.'));
    }
    const item: GalleryItem = {
      ...form, id: form.id || uid(), title, mosqueId: MOSQUE_ID,
      createdBy: form.createdBy || ctx.actorUid, updatedBy: ctx.actorUid,
      // Remaja selalu draft; draft siapa pun tidak tampil/tidak di TV
      // sampai disetujui (rules memaksa showOnTv draft false).
      ...(canManage ? {} : { status: 'draft' as const }),
      ...(canManage && form.status !== 'draft' ? {} : { isActive: false, showOnTv: false }),
    };
    setBusy(true);
    try {
      await ctx.saveItem('gallery', item, !editing, `Foto “${title}”`);
      ctx.setData((p) => p ? {
        ...p,
        gallery: editing ? p.gallery.map((x) => x.id === item.id ? item : x) : [...p.gallery, item],
      } : p);
      setForm(empty);
      if (!canManage && !editing) ctx.notify('Foto tersimpan sebagai draft. Humas yang menayangkan.');
    } catch (err) { ctx.fail(err); } finally { setBusy(false); }
  };

  // Setujui/tampil/TV: update parsial + audit dengan aksi jelas.
  const changeGallery = async (item: GalleryItem, action: string, label: string) => {
    if (busy) return;
    const next = { ...item, updatedBy: ctx.actorUid };
    setBusy(true);
    try {
      if (ctx.demo) {
        replaceLocal(next);
        ctx.pushAuditLocal(action, 'gallery', item.id, label);
        ctx.notify(`${label} (demo).`);
        return;
      }
      if (!db) throw new Error('Tidak bisa menyimpan. Coba lagi.');
      const old = d.gallery.find((x) => x.id === item.id);
      const changes = old
        ? diffPaths(old, next, { exclude: ['id', 'mosqueId', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy'] })
        : {};
      delete changes.id; delete changes.createdAt; delete changes.createdBy;
      delete changes.updatedAt; delete changes.updatedBy;
      if (Object.keys(changes).length === 0) { ctx.notify('Tidak ada perubahan.'); return; }
      const batch = writeBatch(db);
      batch.update(doc(db, `mosques/${MOSQUE_ID}/gallery`, item.id), {
        ...changes, mosqueId: MOSQUE_ID, updatedAt: serverTimestamp(), updatedBy: ctx.actorUid,
      });
      batch.set(doc(collection(db, `mosques/${MOSQUE_ID}/audit_logs`)), {
        ...ctx.auditPayload(action, 'gallery', item.id, label), createdAt: serverTimestamp(),
      });
      await batch.commit();
      replaceLocal(next);
      ctx.notify(`${label}.`);
    } catch (err) { ctx.fail(err); } finally { setBusy(false); }
  };

  const rejectDraft = async (item: GalleryItem) => {
    if (busy || !window.confirm(`Tolak dan hapus draft foto “${item.title}”?`)) return;
    setBusy(true);
    try {
      if (ctx.demo) {
        ctx.setData((p) => p ? { ...p, gallery: p.gallery.filter((x) => x.id !== item.id) } : p);
        ctx.pushAuditLocal('reject', 'gallery', item.id, `Tolak foto “${item.title}”`);
        ctx.notify('Draft foto ditolak (demo).');
        return;
      }
      if (!db) throw new Error('Tidak bisa menyimpan. Coba lagi.');
      const batch = writeBatch(db);
      batch.delete(doc(db, `mosques/${MOSQUE_ID}/gallery`, item.id));
      batch.set(doc(collection(db, `mosques/${MOSQUE_ID}/audit_logs`)), {
        ...ctx.auditPayload('reject', 'gallery', item.id, `Tolak foto “${item.title}”`),
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      ctx.setData((p) => p ? { ...p, gallery: p.gallery.filter((x) => x.id !== item.id) } : p);
      ctx.notify('Draft foto ditolak.');
    } catch (err) { ctx.fail(err); } finally { setBusy(false); }
  };

  const remove = async (item: GalleryItem) => {
    try {
      if (await ctx.deleteItem('gallery', item.id, `foto “${item.title}”`)) {
        ctx.setData((p) => p ? { ...p, gallery: p.gallery.filter((x) => x.id !== item.id) } : p);
        if (form.id === item.id) setForm(empty);
      }
    } catch (err) { ctx.fail(err); }
  };

  const galleryCard = (item: GalleryItem, draftSection = false) => (
    <article className="card poster-card" key={item.id}>
      {(item.thumbUrl || item.photoUrl)
        ? <img src={item.thumbUrl || item.photoUrl} alt="" />
        : <div className="poster-placeholder"><Images size={34} /><span>{item.title}</span></div>}
      <div className="row-between">
        <strong>{item.title}</strong>
        <span className={`pill ${item.status === 'approved' && item.isActive ? 'on' : ''}`}>
          {item.status === 'draft' ? 'Draft' : item.isActive ? 'Tampil' : 'Sembunyi'}
        </span>
      </div>
      <p className="muted">{fmtDate(item.date)}{item.showOnTv ? ' · di TV' : ''}</p>
      <div className="row-actions">
        {draftSection && canManage ? (
          <>
            <button type="button" className="btn primary small" disabled={busy}
              onClick={() => void changeGallery(
                { ...item, status: 'approved', isActive: true }, 'approve', `Setujui foto “${item.title}”`,
              )}><Check size={15} /> Setujui</button>
            <button type="button" className="btn ghost small danger-text" disabled={busy}
              onClick={() => void rejectDraft(item)}><Ban size={15} /> Tolak</button>
          </>
        ) : canManage && (
          <>
            <button type="button" className="btn ghost small" disabled={busy}
              onClick={() => void changeGallery(
                { ...item, isActive: !item.isActive }, 'update',
                `${item.isActive ? 'Sembunyikan' : 'Tampilkan'} foto “${item.title}”`,
              )}>{item.isActive ? 'Sembunyikan' : 'Tampilkan'}</button>
            <button type="button" className="btn ghost small" disabled={busy}
              onClick={() => void changeGallery(
                { ...item, showOnTv: !item.showOnTv }, 'update',
                `${item.showOnTv ? 'Hapus dari TV' : 'Tampilkan di TV'} foto “${item.title}”`,
              )}><Tv size={15} /> {item.showOnTv ? 'Hapus dari TV' : 'Tampil di TV'}</button>
          </>
        )}
        <button type="button" className="btn ghost small" onClick={() => setForm(item)}>
          <Pencil size={15} /> Ubah
        </button>
        {canManage && (
          <button type="button" className="btn ghost small danger-text" onClick={() => void remove(item)}>
            <Trash2 size={15} /> Hapus
          </button>
        )}
      </div>
    </article>
  );

  return (
    <div className="page">
      {!canManage && (
        <div className="notice"><Info size={16} /> Foto baru tersimpan sebagai draft. Humas yang menayangkan. Di sini hanya draft milik Anda.</div>
      )}
      {canManage && overLimit && (
        <div className="warn-banner"><AlertTriangle size={17} />
          <span>Foto yang tampil sudah {visibleCount}, lebih dari {GALLERY_VISIBLE_LIMIT}. Sembunyikan sebagian agar portal/TV tetap ringan. Tidak ada foto yang dihapus otomatis.</span>
        </div>
      )}
      <section className="card">
        <h3>{editing ? 'Ubah Foto' : 'Foto Baru'}</h3>
        <form className="form-grid" onSubmit={submit}>
          <label>Judul<input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
          <label>Tanggal<input type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
          <div className="wide image-field">
            <div className="row-between"><strong>Foto</strong>{form.photoUrl && <span className="pill on">Terpasang</span>}</div>
            {(form.thumbUrl || form.photoUrl)
              ? <div className="image-preview wide"><img src={form.thumbUrl || form.photoUrl} alt="Foto galeri" /></div>
              : <p className="muted small">Belum ada foto. Upload dari HP, otomatis dikecilkan.</p>}
            <div className="row-actions">
              <GalleryUploadButton
                label={form.photoUrl ? 'Ganti Foto' : 'Upload dari HP'}
                onChange={(thumbUrl, photoUrl) => setForm((c) => ({ ...c, thumbUrl, photoUrl }))}
                onError={ctx.fail}
              />
            </div>
          </div>
          {canManage && (
            <>
              <label className="check"><input type="checkbox" checked={form.isActive}
                onChange={(e) => setForm({ ...form, isActive: e.target.checked })} /> Tampil</label>
              <label className="check"><input type="checkbox" checked={form.showOnTv}
                onChange={(e) => setForm({ ...form, showOnTv: e.target.checked })} /> Tampil di TV</label>
            </>
          )}
          <div className="form-actions">
            <button className="btn primary" disabled={busy}>
              <Save size={16} /> {editing ? 'Simpan' : canManage ? 'Tambah Foto' : 'Kirim Draft'}
            </button>
            {editing && <button type="button" className="btn ghost" onClick={() => setForm(empty)}>Batal</button>}
          </div>
        </form>
        {canManage && <p className="muted small">Foto tampil sekarang {visibleCount} dari batas peringatan {GALLERY_VISIBLE_LIMIT}.</p>}
      </section>

      {canManage && drafts.length > 0 && (
        <section>
          <h3 className="section-title">Draft Menunggu ({drafts.length})</h3>
          <div className="grid cards-2">{drafts.map((item) => galleryCard(item, true))}</div>
        </section>
      )}

      <section>
        <h3 className="section-title">{canManage ? 'Galeri' : 'Draft Saya'}</h3>
        <div className="grid cards-2">
          {shown.map((item) => galleryCard(item))}
          {shown.length === 0 && (
            <article className="card"><p className="muted">
              {canManage ? 'Belum ada foto.' : 'Belum ada draft. Upload foto pertama Anda.'}
            </p></article>
          )}
        </div>
      </section>
    </div>
  );
}


function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

const ACTION_LABELS: Record<string, string> = {
  create: 'Tambah', update: 'Ubah', delete: 'Hapus', void: 'Batalkan',
  approve_infaq: 'Setujui Infaq', reject_infaq: 'Tolak Infaq', demo: 'Demo',
  borrow: 'Pinjam', return: 'Kembali', approve: 'Setujui', reject: 'Tolak',
};
const ENTITY_LABELS: Record<string, string> = {
  config: 'Data Masjid', banners: 'Poster', events: 'Agenda', friday_officers: 'Petugas Jumat',
  transactions: 'Transaksi', pending_infaq: 'Infaq', memberships: 'Pengurus', system: 'Sistem',
  letters: 'Surat', letter_templates: 'Template Surat', letter_settings: 'Pengaturan Surat',
  inventory: 'Inventaris', gallery: 'Galeri',
  library_items: 'Perpustakaan', push_subscriptions: 'Penerima Notifikasi',
};

function AkunPage({ ctx }: { ctx: Ctx }) {
  const d = ctx.data!;
  const [form, setForm] = useState(() => ({ displayName: '', email: '', role: 'humas' as Role, password: generatePassword() }));
  const [showPassword, setShowPassword] = useState(true);
  const [creating, setCreating] = useState(false);
  const [summary, setSummary] = useState<{ displayName: string; email: string; role: Role; password?: string; resetSent?: boolean } | null>(null);
  // Akun terbuat tapi belum terhubung: disimpan di sessionStorage TANPA password,
  // agar tetap bisa dihubungkan setelah halaman dimuat ulang.
  const [pendingLink, setPendingLinkState] = useState<{ uid: string; displayName: string; email: string; role: Role } | null>(() => {
    try {
      const raw = safeSessionGet('admin-pending-link');
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed?.uid && parsed?.email ? parsed : null;
    } catch { return null; }
  });
  const setPendingLink = (v: { uid: string; displayName: string; email: string; role: Role } | null) => {
    setPendingLinkState(v);
    if (v) safeSessionSet('admin-pending-link', JSON.stringify(v));
    else safeSessionRemove('admin-pending-link');
  };
  const [sendResetOnCreate, setSendResetOnCreate] = useState(true);
  const [linking, setLinking] = useState(false);
  const [resettingId, setResettingId] = useState('');
  const [showExisting, setShowExisting] = useState(false);
  const [invite, setInvite] = useState({ uid: '', email: '', displayName: '', role: 'humas' as Role });

  const saveMembership = async (m: Membership, isNew: boolean, silent = false): Promise<boolean> => {
    try {
      if (ctx.demo) {
        ctx.setData((p) => p ? { ...p, memberships: isNew ? [...p.memberships.filter((x) => x.id !== m.id), m] : p.memberships.map((x) => x.id === m.id ? m : x) } : p);
        ctx.pushAuditLocal(isNew ? 'create' : 'update', 'memberships', m.id, `${m.email} ${ROLE_LABELS[m.role]}`);
        if (!silent) ctx.notify('Pengurus tersimpan (demo).');
        return true;
      }
      if (!db) throw new Error('Tidak bisa terhubung. Periksa internet.');
      const batch = writeBatch(db);
      // Password tidak pernah masuk Firestore: hanya field ini.
      batch.set(doc(db, 'memberships', m.id), {
        uid: m.uid, mosqueId: MOSQUE_ID, email: m.email, displayName: m.displayName,
        role: m.role, isActive: m.isActive, updatedAt: serverTimestamp(),
        ...(isNew ? { createdAt: serverTimestamp() } : {}),
      }, { merge: true });
      batch.set(doc(collection(db, `mosques/${MOSQUE_ID}/audit_logs`)), { ...ctx.auditPayload(isNew ? 'create' : 'update', 'memberships', m.id, `${m.email} ${ROLE_LABELS[m.role]} ${m.isActive ? 'aktif' : 'nonaktif'}`), createdAt: serverTimestamp() });
      await batch.commit();
      ctx.setData((p) => p ? { ...p, memberships: isNew ? [...p.memberships.filter((x) => x.id !== m.id), m] : p.memberships.map((x) => x.id === m.id ? m : x) } : p);
      if (!silent) ctx.notify('Pengurus tersimpan.');
      return true;
    } catch (err) { ctx.fail(err); return false; }
  };

  const copyText = async (text: string, label: string) => {
    try { await navigator.clipboard.writeText(text); ctx.notify(`${label} tersalin.`); }
    catch { ctx.fail(new Error('Tidak bisa menyalin. Salin manual.')); }
  };

  const clearForm = () => {
    setForm({ displayName: '', email: '', role: 'humas', password: generatePassword() });
    setShowPassword(true);
  };

  const finishCreate = (displayName: string, email: string, role: Role, password?: string, resetSent = false) => {
    setSummary({ displayName, email, role, password, resetSent });
    clearForm();
  };
  // Tanpa server tambahan: email ganti password bawaan Firebase membuat pengurus
  // menentukan passwordnya sendiri; password awal hanya cadangan bila email gagal.
  const trySendReset = async (email: string): Promise<boolean> => {
    if (ctx.demo || !auth || !sendResetOnCreate) return false;
    try { await sendPasswordResetEmail(auth, email); return true; } catch { return false; }
  };

  const createAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    if (ctx.role !== 'admin') return ctx.fail(new Error('Hanya admin yang bisa menambah pengurus.'));
    const displayName = form.displayName.trim();
    const email = form.email.trim().toLowerCase();
    const password = form.password;
    if (!displayName) return ctx.fail(new Error('Nama wajib diisi.'));
    if (displayName.length > 160) return ctx.fail(new Error('Nama maksimal 160 huruf.'));
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return ctx.fail(new Error('Email tidak benar.'));
    if (!(form.role in ROLE_LABELS)) return ctx.fail(new Error('Jabatan wajib dipilih.'));
    if (password.length < 8) return ctx.fail(new Error('Password kurang kuat, minimal 8 huruf/angka.'));
    if (d.memberships.some((m) => m.email.toLowerCase() === email)) return ctx.fail(new Error('Email sudah terdaftar.'));

    if (ctx.demo) {
      const demoUid = `demo-${uid()}`;
      const m: Membership = {
        id: `${demoUid}_${MOSQUE_ID}`, uid: demoUid, mosqueId: MOSQUE_ID,
        email, displayName, role: form.role, isActive: true,
      };
      const ok = await saveMembership(m, true, true);
      if (ok) { finishCreate(displayName, email, form.role, password); ctx.notify('Akun pengurus dibuat (demo).'); }
      return;
    }
    if (!firebaseReady || !auth || !db) return ctx.fail(new Error('Tidak bisa terhubung. Periksa internet.'));

    setCreating(true);
    let createdUid = '';
    // App sekunder sementara: akun baru dibuat di sana, sesi admin utama utuh.
    const suffix = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('');
    let app2: ReturnType<typeof initializeApp> | null = null;
    try {
      app2 = initializeApp(firebaseConfig, `buat-pengurus-${suffix}`);
      const auth2 = getAuth(app2);
      await setPersistence(auth2, inMemoryPersistence).catch(() => undefined);
      const cred = await createUserWithEmailAndPassword(auth2, email, password);
      createdUid = cred.user.uid;
      await signOut(auth2).catch(() => undefined);
    } catch (err) {
      setCreating(false);
      ctx.fail(new Error(authErrMsg(err)));
      return;
    } finally {
      if (app2) await deleteApp(app2).catch(() => undefined);
    }

    const m: Membership = {
      id: `${createdUid}_${MOSQUE_ID}`, uid: createdUid, mosqueId: MOSQUE_ID,
      email, displayName, role: form.role, isActive: true,
    };
    const ok = await saveMembership(m, true, true);
    setCreating(false);
    if (!ok) {
      // Akun sudah ada tapi belum terhubung: jangan diam, beri jalan Hubungkan.
      setPendingLink({ uid: createdUid, displayName, email, role: form.role });
      ctx.fail(new Error('Akun sudah dibuat, tapi belum terhubung. Tekan Hubungkan untuk mencoba lagi.'));
      return;
    }
    const resetSent = await trySendReset(email);
    finishCreate(displayName, email, form.role, password, resetSent);
    ctx.notify('Akun pengurus dibuat.');
  };

  const retryLink = async () => {
    if (!pendingLink || linking) return;
    setLinking(true);
    const m: Membership = {
      id: `${pendingLink.uid}_${MOSQUE_ID}`, uid: pendingLink.uid, mosqueId: MOSQUE_ID,
      email: pendingLink.email, displayName: pendingLink.displayName, role: pendingLink.role, isActive: true,
    };
    let isNew = !d.memberships.some((x) => x.id === m.id);
    if (!ctx.demo && db) {
      try { const snap = await getDoc(doc(db, 'memberships', m.id)); isNew = !snap.exists(); }
      catch { /* hasil tulis di bawah yang menentukan */ }
    }
    const ok = await saveMembership(m, isNew, true);
    setLinking(false);
    if (!ok) {
      ctx.fail(new Error('Akun sudah dibuat, tapi belum terhubung. Tekan Hubungkan untuk mencoba lagi.'));
      return;
    }
    const done = pendingLink;
    setPendingLink(null);
    // Password awal tidak disimpan; pengurus membuat password lewat email.
    const resetSent = await trySendReset(done.email);
    finishCreate(done.displayName, done.email, done.role, undefined, resetSent);
    ctx.notify('Akun pengurus dibuat.');
  };

  const submitInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ctx.role !== 'admin') return ctx.fail(new Error('Hanya admin yang bisa menambah pengurus.'));
    if (!invite.uid.trim()) return ctx.fail(new Error('Kode akun wajib diisi.'));
    if (invite.uid.trim().length > 128) return ctx.fail(new Error('Kode akun terlalu panjang.'));
    if (invite.displayName.trim().length > 160) return ctx.fail(new Error('Nama maksimal 160 huruf.'));
    if (invite.email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(invite.email.trim())) return ctx.fail(new Error('Email tidak benar.'));
    const m: Membership = {
      id: `${invite.uid.trim()}_${MOSQUE_ID}`, uid: invite.uid.trim(), mosqueId: MOSQUE_ID,
      email: invite.email.trim(), displayName: invite.displayName.trim() || invite.email.trim(),
      role: invite.role, isActive: true,
    };
    const ok = await saveMembership(m, !d.memberships.some((x) => x.id === m.id));
    if (ok) { setInvite({ uid: '', email: '', displayName: '', role: 'humas' }); setShowExisting(false); }
  };

  const isSelf = (m: Membership) => m.uid === ctx.actorUid;
  const changeRole = (m: Membership, role: Role) => { if (!isSelf(m)) void saveMembership({ ...m, role }, false); };
  const toggleActive = (m: Membership) => { if (!isSelf(m)) void saveMembership({ ...m, isActive: !m.isActive }, false); };

  const sendReset = async (m: Membership) => {
    if (ctx.demo) return ctx.notify('Email ganti password tidak dikirim (demo).');
    if (!auth) return ctx.fail(new Error('Tidak bisa terhubung. Periksa internet.'));
    setResettingId(m.id);
    try {
      await sendPasswordResetEmail(auth, m.email);
      ctx.notify(`Email ganti password terkirim ke ${m.email}.`);
    } catch (err) {
      ctx.fail(new Error(authErrMsg(err, 'Email belum bisa dikirim. Coba lagi.')));
    } finally { setResettingId(''); }
  };

  if (ctx.role !== 'admin') {
    return (
      <div className="page">
        <section className="card"><h3>Akun</h3><p className="muted">Hanya admin yang bisa membuka halaman ini.</p></section>
      </div>
    );
  }

  return (
    <div className="page">
      <section className="card">
        <h3>Tambah Pengurus</h3>
        {summary ? (
          <div className="summary-box">
            <strong>Akun Dibuat{ctx.demo ? ' (Demo)' : ''}</strong>
            <dl className="summary-rows">
              <dt>Nama</dt><dd>{summary.displayName}</dd>
              <dt>Email</dt><dd>{summary.email}</dd>
              <dt>Jabatan</dt><dd>{ROLE_LABELS[summary.role]}</dd>
              {summary.password && <><dt>Password Awal</dt><dd><code>{summary.password}</code></dd></>}
            </dl>
            <p className="muted">{summary.resetSent
              ? 'Email buat password sendiri sudah terkirim. Password awal hanya cadangan, berikan secara pribadi bila perlu.'
              : summary.password
                ? 'Berikan ke pengurusnya secara pribadi. Minta ganti password sesudah masuk pertama.'
                : 'Password awal tidak tersimpan. Kirim email ganti password dari daftar pengurus di bawah.'}</p>
            <div className="row-actions">
              {summary.password && <button className="btn primary small" onClick={() => void copyText(summary.password!, 'Password')}><Copy size={15} /> Salin Password</button>}
              <button className="btn ghost small" onClick={() => void copyText(`Nama: ${summary.displayName}\nEmail: ${summary.email}\nJabatan: ${ROLE_LABELS[summary.role]}${summary.password ? `\nPassword Awal: ${summary.password}` : ''}`, 'Ringkasan')}><Copy size={15} /> Salin Ringkasan</button>
              <button className="btn ghost small" onClick={() => setSummary(null)}><Check size={15} /> Selesai</button>
            </div>
          </div>
        ) : pendingLink ? (
          <div className="summary-box">
            <strong>Akun Sudah Dibuat, Belum Terhubung</strong>
            <p className="muted">Akun {pendingLink.email} sudah ada, tapi belum masuk daftar pengurus. Tekan Hubungkan untuk mencoba lagi. Jangan buat akun baru dengan email yang sama.</p>
            <dl className="summary-rows">
              <dt>Nama</dt><dd>{pendingLink.displayName}</dd>
              <dt>Email</dt><dd>{pendingLink.email}</dd>
              <dt>Jabatan</dt><dd>{ROLE_LABELS[pendingLink.role]}</dd>
              <dt>Kode Akun</dt><dd><code>{pendingLink.uid}</code></dd>
            </dl>
            <div className="row-actions">
              <button className="btn primary small" disabled={linking} onClick={() => void retryLink()}>{linking ? 'Menghubungkan…' : 'Hubungkan'}</button>
              <button className="btn ghost small" onClick={() => void copyText(pendingLink.uid, 'Kode akun')}><Copy size={15} /> Salin Kode Akun</button>
              <button className="btn ghost small" onClick={() => { setPendingLink(null); clearForm(); }}>Tutup</button>
            </div>
          </div>
        ) : (
          <form className="form-grid" onSubmit={createAccount}>
            <label>Nama<input required autoComplete="off" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} placeholder="Nama pengurus" /></label>
            <label>Email<input type="email" required autoComplete="off" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="email@contoh.id" /></label>
            <label>Jabatan<select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
              {(Object.keys(ROLE_LABELS) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select></label>
            <label>Password Awal
              <input type={showPassword ? 'text' : 'password'} required minLength={8} autoComplete="new-password" className="password-input" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              <span className="password-actions">
                <button type="button" className="btn ghost small" onClick={() => setForm({ ...form, password: generatePassword() })}><RefreshCw size={14} /> Buat Ulang</button>
                <button type="button" className="btn ghost small" onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={14} /> : <Eye size={14} />} {showPassword ? 'Sembunyi' : 'Tampil'}</button>
                <button type="button" className="btn ghost small" onClick={() => void copyText(form.password, 'Password')}><Copy size={14} /> Salin</button>
              </span>
            </label>
            <label className="check wide"><input type="checkbox" checked={sendResetOnCreate} onChange={(e) => setSendResetOnCreate(e.target.checked)} /> Kirim email buat password sendiri</label>
            <div className="form-actions">
              <button className="btn primary" disabled={creating}><UserPlus size={16} /> {creating ? 'Membuat…' : 'Buat Akun'}</button>
            </div>
          </form>
        )}
        {!summary && !pendingLink && (
          <>
            <button type="button" className="link-toggle existing-toggle" onClick={() => setShowExisting(!showExisting)}>Akun sudah ada?</button>
            {showExisting && (
              <form className="form-grid existing-form" onSubmit={submitInvite}>
                <label>Kode Akun<input required value={invite.uid} onChange={(e) => setInvite({ ...invite, uid: e.target.value })} placeholder="Tempel kode akun" /></label>
                <label>Email<input type="email" required value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} /></label>
                <label>Nama<input value={invite.displayName} onChange={(e) => setInvite({ ...invite, displayName: e.target.value })} /></label>
                <label>Jabatan<select value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value as Role })}>
                  {(Object.keys(ROLE_LABELS) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select></label>
                <div className="form-actions"><button className="btn ghost"><Plus size={16} /> Hubungkan</button></div>
              </form>
            )}
          </>
        )}
      </section>

      <section className="card">
        <h3>Pengurus</h3>
        <div className="list">
          {d.memberships.map((m) => {
            const self = isSelf(m);
            return (
              <div className="list-item" key={m.id}>
                <div className="member-info">
                  <strong>{m.displayName || m.email}</strong>
                  <span className={`pill ${m.isActive ? 'on' : ''}`}>{m.isActive ? 'Aktif' : 'Nonaktif'}</span>
                  {self && <span className="muted small"> Akun Anda</span>}
                  <p className="muted">{m.email}</p>
                </div>
                <div className="row-actions member-actions">
                  <select value={m.role} aria-label="Jabatan" disabled={self} onChange={(e) => changeRole(m, e.target.value as Role)}>
                    {(Object.keys(ROLE_LABELS) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                  </select>
                  {!self && (
                    <button className="btn ghost small" onClick={() => toggleActive(m)}>
                      {m.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                    </button>
                  )}
                  <button className="btn ghost small" disabled={resettingId === m.id} onClick={() => void sendReset(m)}>
                    <Mail size={14} /> {resettingId === m.id ? 'Mengirim…' : 'Kirim Email Ganti Password'}
                  </button>
                </div>
              </div>
            );
          })}
          {d.memberships.length === 0 && <p className="muted">Belum ada pengurus.</p>}
        </div>
      </section>

    </div>
  );
}

function CadanganPage({ ctx }: { ctx: Ctx }) {
  const d = ctx.data!;
  const fileRef = useRef<HTMLInputElement>(null);
  const backup = () => {
    const payload = {
      exportedAt: new Date().toISOString(), mosqueId: MOSQUE_ID, version: 1,
      config: d.config, summary: d.summary, banners: d.banners, events: d.events,
      officers: d.officers, transactions: d.transactions, pending: d.pending,
      memberships: d.memberships, auditLogs: d.auditLogs,
      letterSettings: d.letterSettings, letterCounter: d.letterCounter,
      letterTemplates: d.letterTemplates, letters: d.letters,
      inventory: d.inventory, gallery: d.gallery,
    };
    download(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), `cadangan-masjid-${todayIso()}.json`);
    ctx.notify('Cadangan diunduh.');
  };

  const restoreConfig = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as { config?: MosqueConfig } & Partial<MosqueConfig>;
      const config = (parsed.config || parsed) as MosqueConfig;
      if (!config?.profile?.name || !config?.finance?.funds) throw new Error('File cadangan tidak terbaca.');
      if (config.mosqueId && config.mosqueId !== MOSQUE_ID) throw new Error('Cadangan untuk masjid lain.');
      if (!window.confirm(`Pulihkan pengaturan “${config.profile.name}”? Kas tidak berubah.`)) return;
      const restored = withPortalContent(mergeConfig(exampleConfig, { ...config, mosqueId: MOSQUE_ID }));
      const migrated = (restored.featuresVersion || 0) >= 1 ? restored : {
        ...restored, featuresVersion: 1,
        features: { ...restored.features, ...effectiveFeatures(restored) },
      };
      await ctx.saveConfig(migrated, { detail: 'Pulihkan Cadangan', migrateFeatures: true });
    } catch (err) { ctx.fail(err); }
  };

  if (ctx.role !== 'admin') {
    return (
      <div className="page">
        <section className="card"><h3>Cadangan</h3><p className="muted">Hanya admin yang bisa membuka halaman ini.</p></section>
      </div>
    );
  }

  return (
    <div className="page">
      <section className="card">
        <h3>Cadangan</h3>
        <p className="muted">Cadangan berisi data kas. Simpan di tempat aman.</p>
        <div className="row-actions">
          <button className="btn primary" onClick={backup}><Download size={16} /> Unduh Cadangan</button>
          <button className="btn ghost" onClick={() => fileRef.current?.click()}><Upload size={16} /> Pulihkan Cadangan</button>
          <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void restoreConfig(f); e.target.value = ''; }} />
        </div>
      </section>

      <section className="card">
        <h3>Riwayat</h3>
        <div className="list">
          {[...d.auditLogs].map((log) => (
            <div className="list-item" key={log.id}>
              <div><strong>{ACTION_LABELS[log.action] || log.action}</strong> · {ENTITY_LABELS[log.entity] || log.entity}<p className="muted">{log.detail} — {log.actorEmail || log.actorUid}</p></div>
            </div>
          ))}
          {d.auditLogs.length === 0 && <p className="muted">Belum ada riwayat.</p>}
        </div>
        {d.hasMore?.auditLogs && (
          <button type="button" className="btn ghost" onClick={() => void ctx.loadMore('auditLogs')}>Muat Lebih Banyak</button>
        )}
      </section>
    </div>
  );
}

function QrPage({ ctx }: { ctx: Ctx }) {
  const d = ctx.data!;
  const [portalUrl, setPortalUrl] = useState(() => safeGet('portal-url') || '');
  const [qr, setQr] = useState('');
  useEffect(() => {
    if (validStoredUrl(portalUrl)) safeSet('portal-url', portalUrl);
    if (!portalUrl.trim() || !validStoredUrl(portalUrl)) { setQr(''); return; }
    QRCode.toDataURL(portalUrl.trim(), { width: 720, margin: 2, color: { dark: '#064e3b', light: '#ffffff' } })
      .then(setQr).catch(() => setQr(''));
  }, [portalUrl]);

  return (
    <>
      <section className="card no-print">
        <h3>Poster QR</h3>
        <label className="block-label">Link Portal
          <input value={portalUrl} onChange={(e) => setPortalUrl(e.target.value)} placeholder="Tempel link portal" inputMode="url" />
        </label>
        {portalUrl.trim() && !validStoredUrl(portalUrl) && <p className="muted">{HTTPS_MESSAGE}</p>}
        <p className="muted">Cetak, lalu tempel di mading.</p>
        <button className="btn primary" disabled={!qr} onClick={() => window.print()}><Printer size={16} /> Cetak</button>
      </section>

      <section className="a4-poster">
        <div className="a4-head">
          {d.config.profile.logoUrl ? <img src={d.config.profile.logoUrl} alt="" /> : <img src="/icon.svg" alt="" />}
          <div><span>Portal Masjid</span><h2>{d.config.profile.name}</h2><p>{d.config.profile.address}</p></div>
        </div>
        <h3>Jadwal, kajian, kas, dan infaq<br />dalam satu genggaman</h3>
        {qr ? <img className="a4-qr" src={qr} alt="QR portal masjid" /> : <div className="a4-qr placeholder"><QrCode size={120} /><span>Isi link portal dulu</span></div>}
        <p className="a4-url">{portalUrl || 'Link portal tampil di sini'}</p>
        <ol>
          <li>Arahkan kamera HP ke QR.</li>
          <li>Lihat jadwal, kajian, dan kas.</li>
          <li>Infaq lewat QRIS resmi di portal.</li>
        </ol>
        <p className="a4-foot">Pastikan nama QRIS sesuai nama masjid sebelum berdonasi.</p>
      </section>
    </>
  );
}

/* ---------- Paket 2: Perpustakaan (tautan bacaan humas) ---------- */
function PerpustakaanPage({ ctx }: { ctx: Ctx }) {
  const d = ctx.data!;
  const empty: LibraryItem = {
    id: '', mosqueId: MOSQUE_ID, title: '', category: 'Hadis', url: '', note: '', isActive: true,
  };
  const [form, setForm] = useState<LibraryItem>(empty);
  const [editing, setEditing] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (!form.title.trim()) throw new Error('Judul wajib diisi.');
      if (!/^https:\/\//i.test(form.url.trim())) throw new Error('Tautan wajib diawali https://');
      const item = { ...form, id: form.id || `lib-${uid()}`, title: form.title.trim(), url: form.url.trim() };
      await ctx.saveItem('library_items', item, !editing, `Bacaan "${item.title}"`);
      ctx.setData((p) => p ? {
        ...p,
        libraryItems: editing
          ? p.libraryItems.map((x) => (x.id === item.id ? item : x))
          : [...p.libraryItems, item],
      } : p);
      setForm(empty); setEditing(false);
    } catch (err) { ctx.fail(err); }
  };
  return (
    <div className="page">
      <section className="card">
        <h2 className="section-title">Tambah Tautan Bacaan</h2>
        <p className="muted">Tautan kitab/bacaan yang izin pakainya jelas. Tampil di rak Perpustakaan portal jamaah.</p>
        <form onSubmit={submit} className="form-grid">
          <label>Judul<input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required /></label>
          <label>Kategori
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {['Qur\u2019an', 'Hadis', 'Fiqih', 'Akhlak', 'Sejarah Islam', 'Lainnya'].map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
          <label className="span2">Tautan (https://…)<input value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} required /></label>
          <label className="span2">Catatan singkat<input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></label>
          <label className="check"><input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} /> Tampil di portal</label>
          <div className="row">
            <button type="submit" className="btn primary"><Save size={16} /> {editing ? 'Simpan Perubahan' : 'Tambah Bacaan'}</button>
            {editing && <button type="button" className="btn ghost" onClick={() => { setForm(empty); setEditing(false); }}>Batal</button>}
          </div>
        </form>
      </section>
      <section className="card">
        <h2 className="section-title">Rak Perpustakaan ({d.libraryItems.length})</h2>
        {d.libraryItems.length === 0 && <p className="muted">Belum ada tautan tambahan. Qur\u2019an, Barzanji, doa, dan panduan bawaan tetap tampil di portal.</p>}
        {d.libraryItems.map((item) => (
          <div key={item.id} className="list-row">
            <div>
              <strong>{item.title}</strong>
              <div className="muted small">{item.category} · {item.isActive ? 'Tampil' : 'Disembunyikan'} · {item.url}</div>
            </div>
            <div className="row">
              <button type="button" className="btn ghost small" onClick={() => { setForm(item); setEditing(true); }}><Pencil size={14} /> Ubah</button>
              <button type="button" className="btn ghost small danger-text" onClick={async () => {
                if (await ctx.deleteItem('library_items', item.id, `bacaan "${item.title}"`)) {
                  ctx.setData((p) => p ? { ...p, libraryItems: p.libraryItems.filter((x) => x.id !== item.id) } : p);
                }
              }}><Trash2 size={14} /> Hapus</button>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}

/* ---------- Paket 2: Notifikasi push pengumuman ---------- */
function NotifikasiPage({ ctx }: { ctx: Ctx }) {
  const d = ctx.data!;
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [workerUrl, setWorkerUrl] = useState(() => localStorage.getItem('push-worker-url') || '');
  const [sendSecret, setSendSecret] = useState(() => localStorage.getItem('push-send-secret') || '');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');
  const kirim = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (!title.trim() || !body.trim()) throw new Error('Judul dan isi pengumuman wajib diisi.');
      if (!/^https:\/\//i.test(workerUrl.trim())) throw new Error('Alamat pengirim notifikasi belum diisi (https://…). Lihat langkah deploy Worker.');
      if (!sendSecret.trim()) throw new Error('Kunci pengirim belum diisi.');
      if (d.pushSubscriptions.length === 0) throw new Error('Belum ada jamaah yang mengizinkan notifikasi.');
      localStorage.setItem('push-worker-url', workerUrl.trim());
      localStorage.setItem('push-send-secret', sendSecret.trim());
      setBusy(true); setResult('');
      const res = await fetch(workerUrl.trim(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Send-Secret': sendSecret.trim() },
        body: JSON.stringify({
          title: title.trim(), body: body.trim(), url: 'https://masjid-baiturahman.pages.dev/',
          subscriptions: d.pushSubscriptions.map((s) => ({
            endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth },
          })),
        }),
      });
      const json = await res.json().catch(() => ({})) as { sent?: number; failed?: number; error?: string };
      if (!res.ok) throw new Error(json.error || 'Pengirim notifikasi menolak permintaan.');
      setResult(`Terkirim ke ${json.sent ?? 0} HP, gagal ${json.failed ?? 0}.`);
      ctx.notify('Notifikasi pengumuman terkirim.');
    } catch (err) { ctx.fail(err); } finally { setBusy(false); }
  };
  return (
    <div className="page">
      <section className="card">
        <h2 className="section-title">Kirim Pengumuman</h2>
        <p className="muted">
          Penerima terdaftar: <strong>{d.pushSubscriptions.length} HP</strong> jamaah yang pasang portal
          dan mengizinkan notifikasi. Alamat HP penerima tidak ditampilkan di sini.
        </p>
        <form onSubmit={kirim} className="form-grid">
          <label className="span2">Judul<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Kajian malam ini" required /></label>
          <label className="span2">Isi singkat<textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Ba'da Isya di ruang utama, bersama Ustaz…" required /></label>
          <label className="span2">Alamat pengirim notifikasi<input value={workerUrl} onChange={(e) => setWorkerUrl(e.target.value)} placeholder="https://masjid-push.…workers.dev" /></label>
          <label className="span2">Kunci pengirim<input type="password" value={sendSecret} onChange={(e) => setSendSecret(e.target.value)} autoComplete="off" /></label>
          <p className="muted small span2">Alamat dan kunci pengirim diisi sekali sesudah Worker di-deploy, tersimpan hanya di browser pengurus ini.</p>
          <div className="row">
            <button type="submit" className="btn primary" disabled={busy}><Send size={16} /> {busy ? 'Mengirim…' : 'Kirim Notifikasi'}</button>
          </div>
          {result && <p className="notice span2">{result}</p>}
        </form>
      </section>
    </div>
  );
}
