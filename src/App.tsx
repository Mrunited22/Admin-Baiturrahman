import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  onAuthStateChanged, signInWithEmailAndPassword, signOut, getAuth,
  createUserWithEmailAndPassword, sendPasswordResetEmail, setPersistence, inMemoryPersistence, type User,
} from 'firebase/auth';
import {
  collection, doc, getDoc, getDocs, query, runTransaction, where,
  serverTimestamp, writeBatch,
} from 'firebase/firestore';
import QRCode from 'qrcode';
import {
  LayoutDashboard, Settings, Image as ImageIcon, CalendarDays, Wallet, Users,
  QrCode, LogOut, Menu, X, Plus, Pencil, Trash2, Check, Ban, Download, Upload,
  RefreshCw, Moon, Sun, ShieldAlert, Eye, Save, Printer, AlertTriangle, Info,
  PlayCircle, ArrowUp, ArrowDown, MoreHorizontal, ChevronRight,
  EyeOff, Copy, Mail, UserPlus,
} from 'lucide-react';
import { auth, db, firebaseConfig, firebaseReady, MOSQUE_ID } from './firebase';
import { demoData, exampleConfig } from './demo';
import type {
  AdminData, AuditLog, Banner, DashboardSummary, FridayOfficer, Membership,
  MosqueConfig, MosqueEvent, PendingInfaq, PortalContent, Role, Transaction,
} from './types';

const DEMO = new URLSearchParams(window.location.search).get('demo') === '1';
const rupiah = (n: number) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(n || 0);
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const todayIso = () => new Date().toISOString().slice(0, 10);
const fmtDate = (s?: string) => {
  if (!s) return '-';
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: s.includes('T') ? '2-digit' : undefined, minute: s.includes('T') ? '2-digit' : undefined });
};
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
const validUrl = (s: string) => !s || /^https?:\/\/[^\s]+$/i.test(s.trim());
const IMAGE_LIMITS = { hero: 360000, logo: 120000, qris: 220000, poster: 420000 } as const;
const isUploadedImage = (s: string) => s.startsWith('data:image/');
const validImageSource = (s: string, maxLength: number) => {
  const value = s.trim();
  return !value || (value.length <= maxLength && (
    /^https?:\/\/[^\s]+$/i.test(value)
    || /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value)
  ));
};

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
  if (!isUploadedImage(src) && !validUrl(src)) return null;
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

const youtubeId = (url: string): string => {
  const m = /(?:youtube\.com\/(?:watch\?[^#]*v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/.exec(url.trim());
  return m ? m[1] : '';
};
const youtubeThumb = (url: string) => {
  const id = youtubeId(url);
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '';
};
const videoKind = (url: string): VideoItem['kind'] => (url.includes('/shorts/') ? 'shorts' : 'full');

function cleanVideos(items: VideoItem[]): VideoItem[] {
  const rows = items.filter((v) => v.title.trim() || v.url.trim());
  checkCount('Video', rows.length, 20);
  const used = new Set<string>();
  return rows.map((v, i) => {
    const title = v.title.trim(); const url = v.url.trim();
    if (!title) throw new Error(`Video ${i + 1}: judul wajib diisi.`);
    if (!url || !validUrl(url)) throw new Error(`Video ${i + 1}: link tidak benar.`);
    checkLength('Judul video', title, 180);
    checkLength('Pemateri', v.speaker.trim(), 120);
    checkLength('Durasi', v.duration.trim(), 40);
    checkLength('Link video', url, 1000);
    let id = v.id || `video-${uid()}`;
    if (used.has(id)) id = `${id}-${i + 1}`;
    used.add(id);
    return { id, title, speaker: v.speaker.trim(), duration: v.duration.trim(), url, kind: v.kind === 'shorts' || v.kind === 'full' ? v.kind : videoKind(url) };
  });
}

function cleanServices(items: ServiceItem[]): ServiceItem[] {
  const rows = items.filter((v) => v.title.trim() || v.description.trim() || v.url.trim());
  checkCount('Layanan', rows.length, 30);
  const used = new Set<string>();
  return rows.map((v, i) => {
    const title = v.title.trim(); const url = v.url.trim();
    if (!title) throw new Error(`Layanan ${i + 1}: nama wajib diisi.`);
    if (url && !validUrl(url)) throw new Error(`Layanan ${i + 1}: link tidak benar.`);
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

type Page = 'dashboard' | 'config' | 'poster' | 'jadwal' | 'kas' | 'video' | 'akun' | 'qr';

const MENUS: { id: Page; label: string; icon: typeof LayoutDashboard; roles: Role[] }[] = [
  { id: 'dashboard', label: 'Beranda', icon: LayoutDashboard, roles: ['admin', 'bendahara', 'humas', 'remaja'] },
  { id: 'config', label: 'Pengaturan', icon: Settings, roles: ['admin', 'bendahara', 'humas'] },
  { id: 'poster', label: 'Poster & TV', icon: ImageIcon, roles: ['admin', 'humas', 'remaja'] },
  { id: 'jadwal', label: 'Jadwal', icon: CalendarDays, roles: ['admin', 'humas', 'remaja'] },
  { id: 'kas', label: 'Kas', icon: Wallet, roles: ['admin', 'bendahara'] },
  { id: 'video', label: 'Video', icon: PlayCircle, roles: ['admin', 'bendahara', 'humas'] },
  { id: 'akun', label: 'Akun', icon: Users, roles: ['admin'] },
  { id: 'qr', label: 'Poster QR', icon: QrCode, roles: ['admin', 'bendahara', 'humas'] },
];

function computeSummary(config: MosqueConfig, txs: Transaction[], pending: PendingInfaq[]): DashboardSummary {
  const balances: Record<string, number> = {};
  config.finance.funds.forEach((f) => { balances[f.id] = Number(f.openingBalance) || 0; });
  const month = todayIso().slice(0, 7);
  let monthIncome = 0; let monthExpense = 0;
  txs.filter((t) => t.status === 'posted').forEach((t) => {
    balances[t.fundId] = (balances[t.fundId] || 0) + (t.type === 'income' ? t.amount : -t.amount);
    if (t.date?.startsWith(month)) { if (t.type === 'income') monthIncome += t.amount; else monthExpense += t.amount; }
  });
  return {
    mosqueId: MOSQUE_ID, balances,
    totalBalance: Object.values(balances).reduce((a, b) => a + b, 0),
    monthIncome, monthExpense,
    pendingInfaqCount: pending.filter((p) => p.status === 'pending').length,
  };
}

const publicTx = (t: Transaction) => ({
  mosqueId: MOSQUE_ID, type: t.type, fundId: t.fundId, amount: t.amount,
  category: t.category, description: t.description, date: t.date, status: t.status,
});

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
  const [sidebar, setSidebar] = useState(false);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [dark, setDark] = useState(() => localStorage.getItem('admin-theme') === 'dark');
  const toastTimer = useRef<number>();

  const role: Role = membership?.role || 'remaja';
  const actorUid = DEMO ? 'demo' : user?.uid || '';
  const actorEmail = DEMO ? 'demo@contoh.id' : user?.email || '';

  const notify = useCallback((msg: string) => {
    setToast(msg); setError('');
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 4200);
  }, []);
  const fail = useCallback((e: unknown) => setError(errMsg(e)), []);

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    localStorage.setItem('admin-theme', dark ? 'dark' : 'light');
  }, [dark]);

  useEffect(() => {
    if (DEMO || !auth) { setAuthLoading(false); return; }
    return onAuthStateChanged(auth, (u) => { setUser(u); setAuthLoading(false); });
  }, []);

  const loadData = useCallback(async () => {
    if (DEMO || !db) return;
    setLoading(true);
    try {
      const base = `mosques/${MOSQUE_ID}`;
      const readCol = async <T,>(name: string): Promise<T[]> => {
        try {
          const snap = await getDocs(query(collection(db!, `${base}/${name}`), where('mosqueId', '==', MOSQUE_ID)));
          return snap.docs.map((d) => ({ id: d.id, ...(d.data() as object) }) as T);
        } catch { return []; }
      };
      const [configSnap, summarySnap, banners, events, officers, transactions, pending, auditLogs] = await Promise.all([
        getDoc(doc(db, `${base}/meta/config`)).catch(() => null),
        getDoc(doc(db, `${base}/meta/dashboard_summary`)).catch(() => null),
        readCol<Banner>('banners'), readCol<MosqueEvent>('events'), readCol<FridayOfficer>('friday_officers'),
        readCol<Transaction>('transactions'), readCol<PendingInfaq>('pending_infaq'), readCol<AuditLog>('audit_logs'),
      ]);
      let memberships: Membership[] = [];
      try {
        const snap = await getDocs(query(collection(db, 'memberships'), where('mosqueId', '==', MOSQUE_ID)));
        memberships = snap.docs.map((d) => ({ id: d.id, ...(d.data() as object) }) as Membership).filter((m) => m.mosqueId === MOSQUE_ID);
      } catch { memberships = []; }
      const rawConfig = (configSnap?.exists() ? { ...structuredClone(exampleConfig), ...(configSnap.data() as MosqueConfig) } : structuredClone(exampleConfig));
      const config = withPortalContent(rawConfig);
      const summary = summarySnap?.exists() ? (summarySnap.data() as DashboardSummary) : computeSummary(config, transactions, pending);
      setData({ config, summary, banners, events, officers, transactions, pending, memberships, auditLogs });
    } catch (e) { fail(e); } finally { setLoading(false); }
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

  const auditPayload = (action: string, entity: string, entityId: string, detail: string) => ({
    mosqueId: MOSQUE_ID, action, entity, entityId, detail, actorUid, actorEmail,
  });

  const pushAuditLocal = (action: string, entity: string, entityId: string, detail: string) => {
    setData((d) => d ? { ...d, auditLogs: [{ id: uid(), ...auditPayload(action, entity, entityId, detail) }, ...d.auditLogs] } : d);
  };

  const saveItem = async (col: string, item: { id: string }, isNew: boolean, label: string) => {
    if (!data) return;
    if (DEMO) { pushAuditLocal(isNew ? 'create' : 'update', col, item.id, label); notify(`${label} tersimpan (demo).`); return; }
    if (!db) throw new Error('Tidak bisa menyimpan. Coba lagi.');
    const batch = writeBatch(db);
    const ref = doc(db, `mosques/${MOSQUE_ID}/${col}`, item.id);
    const payload: Record<string, unknown> = { ...item, mosqueId: MOSQUE_ID, updatedAt: serverTimestamp() };
    delete payload.id;
    if (isNew) { payload.createdAt = serverTimestamp(); payload.createdBy = actorUid; }
    batch.set(ref, payload, { merge: true });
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

  const saveConfig = async (config: MosqueConfig) => {
    if (DEMO) { setData((d) => d ? { ...d, config } : d); pushAuditLocal('update', 'config', 'config', 'Pengaturan'); notify('Pengaturan tersimpan (demo).'); return; }
    if (!db) throw new Error('Tidak bisa menyimpan. Coba lagi.');
    const batch = writeBatch(db);
    batch.set(doc(db, `mosques/${MOSQUE_ID}/meta/config`), { ...config, mosqueId: MOSQUE_ID, updatedAt: serverTimestamp(), updatedBy: actorUid });
    batch.set(doc(collection(db, `mosques/${MOSQUE_ID}/audit_logs`)), { ...auditPayload('update', 'config', 'config', 'Pengaturan'), createdAt: serverTimestamp() });
    await batch.commit();
    setData((d) => d ? { ...d, config } : d);
    notify('Pengaturan tersimpan.');
  };

  const ctx = {
    data, setData, role, demo: DEMO, notify, fail, saveItem, deleteItem, saveConfig,
    actorUid, actorEmail, auditPayload, pushAuditLocal,
    displayName: membership?.displayName || '',
    go: (p: Page) => { setPage(p); setSidebar(false); window.scrollTo({ top: 0 }); },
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
  const pendingCount = data?.pending.filter((p) => p.status === 'pending').length || 0;

  // Navigasi bawah: Beranda / Kas / Jadwal / Lainnya.
  // Menu yang tidak boleh diakses diganti menu pertama yang boleh, bukan tombol mati.
  const bottomMenus = (() => {
    const picked: typeof menus = [];
    const add = (id: Page) => {
      const m = menus.find((x) => x.id === id);
      if (m && !picked.includes(m)) picked.push(m);
    };
    add('dashboard'); add('kas'); add('jadwal');
    for (const m of menus) { if (picked.length >= 3) break; add(m.id); }
    return picked.slice(0, 3);
  })();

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
        {data?.config.isExampleData && !DEMO && <div className="warn-banner"><AlertTriangle size={17} /> Masih data contoh. Isi data asli di Pengaturan.</div>}
        {error && <div className="error-banner"><AlertTriangle size={17} /> {error}<button onClick={() => setError('')} aria-label="Tutup"><X size={16} /></button></div>}
        {toast && <div className="toast"><Check size={17} /> {toast}</div>}

        {!data ? <div className="center-screen"><RefreshCw className="spin" /><p>Memuat…</p></div> : (
          <>
            {activePage === 'dashboard' && <Dashboard ctx={ctx} />}
            {activePage === 'config' && <ConfigPage ctx={ctx} />}
            {activePage === 'poster' && <PosterPage ctx={ctx} />}
            {activePage === 'jadwal' && <JadwalPage ctx={ctx} />}
            {activePage === 'kas' && <KasPage ctx={ctx} />}
            {activePage === 'video' && <VideoPage ctx={ctx} />}
            {activePage === 'akun' && <AkunPage ctx={ctx} />}
            {activePage === 'qr' && <QrPage ctx={ctx} />}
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
        <button
          className={!bottomMenus.some((m) => m.id === activePage) ? 'active' : ''}
          onClick={() => setSidebar(true)}
        >
          <MoreHorizontal size={20} /><span>Lainnya</span>
        </button>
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
  saveConfig: (c: MosqueConfig) => Promise<void>;
  actorUid: string; actorEmail: string;
  auditPayload: (a: string, e: string, id: string, d: string) => Record<string, string>;
  pushAuditLocal: (a: string, e: string, id: string, d: string) => void;
  go: (p: Page) => void;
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
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); if (!auth) return;
    setBusy(true); onError('');
    try { await signInWithEmailAndPassword(auth, email.trim(), password); }
    catch (err) { onError(errMsg(err)); } finally { setBusy(false); }
  };
  return (
    <div className="login-wrap">
      <form className="login-card" onSubmit={submit}>
        <img src="/icon.svg" alt="" className="login-logo" />
        <h1>Panel Pengurus</h1>
        <p className="muted">Masuk untuk mengelola masjid.</p>
        {error && <div className="error-banner"><AlertTriangle size={16} /> {error}</div>}
        <label>Email<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="pengurus@email.id" /></label>
        <label>Password<input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" /></label>
        <button className="btn primary block" disabled={busy}>{busy ? 'Memeriksa…' : 'Masuk'}</button>
        <p className="muted small">Belum punya akun? Hubungi admin masjid.</p>
        <a className="demo-link" href="?demo=1">Lihat Demo</a>
      </form>
    </div>
  );
}

function Dashboard({ ctx }: { ctx: Ctx }) {
  const d = ctx.data!;
  const summary = useMemo(() => computeSummary(d.config, d.transactions, d.pending), [d]);
  const nextEvent = [...d.events].filter((e) => e.isActive && new Date(e.startsAt) >= new Date()).sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
  const pendingCount = d.pending.filter((p) => p.status === 'pending').length;
  const canKas = ctx.role === 'admin' || ctx.role === 'bendahara';
  const canVideo = MENUS.find((m) => m.id === 'video')!.roles.includes(ctx.role);
  const firstName = (ctx.displayName || 'Pengurus').trim().split(/\s+/)[0] || 'Pengurus';
  const today = new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const photo = d.config.profile.photoUrl;
  const latestVideo = normalizePortalContent(d.config.content).youtubeVideos[0];
  const menuOrder: Page[] = ['config', 'poster', 'jadwal', 'kas', 'video', 'akun', 'qr'];
  const bigMenus = menuOrder
    .map((id) => MENUS.find((m) => m.id === id)!)
    .filter((m) => m.roles.includes(ctx.role));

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
          <article className="card summary-card">
            <span>Saldo Kas</span>
            <strong>{rupiah(summary.totalBalance)}</strong>
          </article>
          <article className="card summary-card">
            <span>Infaq Masuk</span>
            <strong>{rupiah(summary.monthIncome)}</strong>
            <small>Bulan ini</small>
          </article>
          <article className="card summary-card">
            <span>Agenda Terdekat</span>
            {nextEvent
              ? <><strong className="summary-title">{nextEvent.title}</strong><small>{fmtDate(nextEvent.startsAt)}</small></>
              : <><strong className="summary-title">Belum ada</strong><small>&nbsp;</small></>}
          </article>
          <button
            type="button"
            className="card summary-card summary-button"
            disabled={!canKas}
            onClick={() => canKas && ctx.go('kas')}
          >
            <span>Perlu Dicek</span>
            <strong>{pendingCount}{pendingCount > 0 && <span className="badge">{pendingCount}</span>}</strong>
            <small>{pendingCount > 0 ? 'Infaq menunggu' : 'Semua beres'}</small>
          </button>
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

      <section>
        <div className="row-between">
          <h3 className="section-title">Video Terbaru</h3>
          {canVideo && <button type="button" className="link-toggle" onClick={() => ctx.go('video')}>Semua Video</button>}
        </div>
        {latestVideo ? (
          <button type="button" className="card video-latest" disabled={!canVideo} onClick={() => canVideo && ctx.go('video')}>
            {youtubeThumb(latestVideo.url)
              ? <img src={youtubeThumb(latestVideo.url)} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
              : <span className="video-thumb-empty"><PlayCircle size={34} /></span>}
            <span className="video-latest-text">
              <strong>{latestVideo.title}</strong>
              <small>{[latestVideo.speaker, latestVideo.duration].filter(Boolean).join(' · ') || 'Video kajian'}</small>
            </span>
            {canVideo && <ChevronRight size={20} />}
          </button>
        ) : (
          <article className="card"><p className="muted">Belum ada video.</p></article>
        )}
      </section>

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
    </div>
  );
}

function VideoPage({ ctx }: { ctx: Ctx }) {
  const readOnly = ctx.role === 'bendahara';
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

  const addVideo = async () => {
    const url = link.trim();
    if (!url) return;
    if (videos.length >= 20) { ctx.fail(new Error('Video maksimal 20.')); return; }
    if (!validUrl(url) || !youtubeId(url)) { ctx.fail(new Error('Link YouTube tidak terbaca.')); return; }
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
    setVideos((v) => [...v, { id: `video-${uid()}`, title, speaker: '', duration: '', url, kind: videoKind(url) }]);
    setLink('');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    let cleaned: VideoItem[];
    try { cleaned = cleanVideos(videos); } catch (err) { return ctx.fail(err); }
    setBusy(true);
    try {
      // Hanya youtubeVideos yang diganti; isi config lain diambil dari data terbaru.
      const latest = ctx.data!.config;
      await ctx.saveConfig({
        ...latest,
        content: { ...(latest.content || {}), youtubeVideos: cleaned },
      });
      setVideos(cleaned);
      setNote('');
    } catch (err) { ctx.fail(err); } finally { setBusy(false); }
  };

  return (
    <form className="page" onSubmit={submit}>
      {readOnly && <div className="notice"><Info size={16} /> Bendahara hanya bisa melihat.</div>}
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
      {!readOnly && <div className="sticky-actions"><button className="btn primary" disabled={busy}><Save size={17} /> {busy ? 'Menyimpan…' : 'Simpan'}</button></div>}
    </form>
  );
}

const FEATURE_LABELS: Record<string, string> = {
  poster: 'Poster', cashReport: 'Laporan Kas', fridayOfficers: 'Petugas Jumat',
  studySchedule: 'Jadwal Kajian', infaq: 'Infaq', tvMode: 'TV',
  youtube: 'Video', dailyHadith: 'Hadis Harian', services: 'Layanan',
  lostAndFound: 'Barang Tertinggal', feedback: 'Kotak Saran',
};
const PRAYER_LABELS: Record<string, string> = { imsak: 'Imsak', fajr: 'Subuh', sunrise: 'Syuruq', dhuhr: 'Dzuhur', asr: 'Ashar', maghrib: 'Maghrib', isha: 'Isya' };

function ConfigPage({ ctx }: { ctx: Ctx }) {
  const [form, setForm] = useState<MosqueConfig>(() => withPortalContent(structuredClone(ctx.data!.config)));
  const [services, setServices] = useState<ServiceItem[]>(() => normalizePortalContent(ctx.data!.config.content).services);
  const [lostItems, setLostItems] = useState<LostItem[]>(() => normalizePortalContent(ctx.data!.config.content).lostItems);
  const [donationItems, setDonationItems] = useState<DonationItem[]>(() => normalizePortalContent(ctx.data!.config.content).donationItems);
  const [busy, setBusy] = useState(false);
  const readOnly = ctx.role === 'bendahara';
  useEffect(() => {
    const next = withPortalContent(structuredClone(ctx.data!.config));
    const content = normalizePortalContent(next.content);
    setForm(next);
    setServices(content.services);
    setLostItems(content.lostItems);
    setDonationItems(content.donationItems);
  }, [ctx.data!.config]);
  const set = (path: string, value: unknown) => setForm((f) => {
    const next = structuredClone(f) as unknown as Record<string, unknown>;
    const parts = path.split('.');
    let cur = next;
    parts.slice(0, -1).forEach((p) => { cur = cur[p] as Record<string, unknown>; });
    cur[parts[parts.length - 1]] = value;
    return next as unknown as MosqueConfig;
  });
  const num = (v: string) => (v === '' ? 0 : Number(v));
  const content = normalizePortalContent(form.content);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.profile.name.trim()) return ctx.fail(new Error('Nama masjid wajib diisi.'));
    if (form.location.latitude < -90 || form.location.latitude > 90) return ctx.fail(new Error('Lintang tidak benar.'));
    if (form.location.longitude < -180 || form.location.longitude > 180) return ctx.fail(new Error('Bujur tidak benar.'));
    if (!validUrl(form.profile.mapsUrl)) return ctx.fail(new Error('Link Maps tidak benar.'));
    if (!validImageSource(form.profile.photoUrl, IMAGE_LIMITS.hero)
      || !validImageSource(form.profile.logoUrl, IMAGE_LIMITS.logo)
      || !validImageSource(form.finance.qrisImageUrl, IMAGE_LIMITS.qris)) {
      return ctx.fail(new Error('Ada gambar tidak terbaca. Upload ulang dari HP.'));
    }
    let nextForm: MosqueConfig;
    try {
      const c = normalizePortalContent(form.content);
      checkLength('Pengumuman', c.announcement, 500);
      checkLength('Teks Arab', c.hadith.arabic, 1000);
      checkLength('Terjemahan', c.hadith.text, 1000);
      checkLength('Sumber hadis', c.hadith.source, 160);
      const hadithParts = [c.hadith.arabic, c.hadith.text, c.hadith.source].filter((v) => v.trim()).length;
      if (hadithParts > 0 && hadithParts < 3) throw new Error('Hadis isi lengkap, atau kosongkan semua.');
      checkLength('Judul renovasi', c.renovation.title, 180);
      if (!Number.isInteger(c.renovation.current) || !Number.isInteger(c.renovation.target)
        || c.renovation.current < 0 || c.renovation.target < 0
        || c.renovation.current > 100000000000 || c.renovation.target > 100000000000) {
        throw new Error('Angka renovasi tidak benar.');
      }
      nextForm = {
        ...form,
        mosqueId: MOSQUE_ID,
        content: {
          announcement: c.announcement.trim(),
          hadith: {
            arabic: c.hadith.arabic.trim(),
            text: c.hadith.text.trim(),
            source: c.hadith.source.trim(),
          },
          // Video diatur di halaman Video; di sini diteruskan apa adanya dari data terbaru.
          youtubeVideos: normalizePortalContent(ctx.data!.config.content).youtubeVideos,
          services: cleanServices(services),
          lostItems: cleanLostItems(lostItems),
          donationItems: cleanDonationItems(donationItems),
          renovation: {
            title: c.renovation.title.trim(),
            current: c.renovation.current,
            target: c.renovation.target,
          },
          ambulancePhone: cleanPhone(c.ambulancePhone),
        },
      };
    } catch (err) { return ctx.fail(err); }
    setBusy(true);
    try { await ctx.saveConfig(nextForm); }
    catch (err) { ctx.fail(err); } finally { setBusy(false); }
  };

  return (
    <form className="page" onSubmit={submit}>
      {readOnly && <div className="notice"><Info size={16} /> Bendahara hanya bisa melihat.</div>}
      <fieldset disabled={readOnly || busy} className="fieldset">
        <section className="card">
          <h3>Profil</h3>
          <div className="form-grid">
            <label>Nama Masjid<input value={form.profile.name} onChange={(e) => set('profile.name', e.target.value)} required /></label>
            <label>Slogan<input value={form.profile.tagline} onChange={(e) => set('profile.tagline', e.target.value)} /></label>
            <label className="wide">Alamat<input value={form.profile.address} onChange={(e) => set('profile.address', e.target.value)} /></label>
            <label>Kota<input value={form.profile.city} onChange={(e) => set('profile.city', e.target.value)} /></label>
            <label>Provinsi<input value={form.profile.province} onChange={(e) => set('profile.province', e.target.value)} /></label>
            <label>WhatsApp Humas<input value={form.profile.whatsappHumas} onChange={(e) => set('profile.whatsappHumas', e.target.value)} placeholder="62812…" /></label>
            <label>Link Maps<input value={form.profile.mapsUrl} onChange={(e) => set('profile.mapsUrl', e.target.value)} placeholder="Tempel link Maps" /></label>
            <div className="wide">
              <ImageField
                label="Foto Masjid" variant="wide"
                value={form.profile.photoUrl}
                onChange={(v) => set('profile.photoUrl', v)}
                onError={ctx.fail}
                options={{ maxWidth: 1280, maxHeight: 720, maxLength: IMAGE_LIMITS.hero }}
              />
            </div>
            <div className="wide">
              <ImageField
                label="Logo"
                value={form.profile.logoUrl}
                onChange={(v) => set('profile.logoUrl', v)}
                onError={ctx.fail}
                options={{ maxWidth: 512, maxHeight: 512, maxLength: IMAGE_LIMITS.logo, preserveAlpha: true }}
              />
            </div>
            <label className="wide">Sejarah<textarea rows={3} value={form.profile.history} onChange={(e) => set('profile.history', e.target.value)} /></label>
            <label className="check wide"><input type="checkbox" checked={form.isExampleData} onChange={(e) => set('isExampleData', e.target.checked)} /> Masih data contoh</label>
          </div>
        </section>

        <section className="card">
          <h3>Jadwal Shalat</h3>
          <h4>Titik Lokasi</h4>
          <div className="form-grid">
            <label>Lintang<input type="number" step="any" value={form.location.latitude} onChange={(e) => set('location.latitude', num(e.target.value))} /></label>
            <label>Bujur<input type="number" step="any" value={form.location.longitude} onChange={(e) => set('location.longitude', num(e.target.value))} /></label>
            <label>Zona Waktu<select value={form.location.timezone} onChange={(e) => set('location.timezone', e.target.value)}>
              <option value="Asia/Jakarta">WIB</option><option value="Asia/Makassar">WITA</option><option value="Asia/Jayapura">WIT</option>
            </select></label>
            <label>Kode Kota<input value={form.location.prayerCityId ?? ''} onChange={(e) => set('location.prayerCityId', e.target.value || null)} placeholder="Boleh kosong" /></label>
            <label>Metode Hitung<input value={form.prayer.calculationMethod} onChange={(e) => set('prayer.calculationMethod', e.target.value)} /></label>
            <label>Koreksi Hijriah<input type="number" min={-2} max={2} value={form.prayer.hijriAdjustmentDays} onChange={(e) => set('prayer.hijriAdjustmentDays', num(e.target.value))} /></label>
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
        </section>

        <section className="card">
          <h3>Infaq</h3>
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
          <button type="button" className="btn ghost" onClick={() => set('finance.bankAccounts', [...form.finance.bankAccounts, { id: uid(), bank: '', accountNumber: '', accountName: '' }])}><Plus size={16} /> Tambah Rekening</button>
          <p className="muted small">Pastikan rekening dan QRIS atas nama masjid.</p>
        </section>

        <section className="card">
          <h3>Pengurus &amp; Fasilitas</h3>
          {form.boardMembers.map((m, i) => (
            <div className="inline-row two" key={m.id}>
              <input placeholder="Nama" aria-label="Nama pengurus" value={m.name} onChange={(e) => { const v = structuredClone(form.boardMembers); v[i].name = e.target.value; set('boardMembers', v); }} />
              <input placeholder="Jabatan" aria-label="Jabatan" value={m.role} onChange={(e) => { const v = structuredClone(form.boardMembers); v[i].role = e.target.value; set('boardMembers', v); }} />
              <button type="button" className="icon-btn danger" aria-label="Hapus pengurus" onClick={() => set('boardMembers', form.boardMembers.filter((x) => x.id !== m.id))}><Trash2 size={17} /></button>
            </div>
          ))}
          <button type="button" className="btn ghost" onClick={() => set('boardMembers', [...form.boardMembers, { id: uid(), name: '', role: '' }])}><Plus size={16} /> Tambah Pengurus</button>
          <label className="block-label">Fasilitas
            <textarea rows={4} value={form.facilities.join('\n')} onChange={(e) => set('facilities', e.target.value.split('\n').map((s) => s.trim()).filter(Boolean))} placeholder="Satu per baris" />
          </label>
        </section>

        <section className="card">
          <h3>Portal</h3>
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

          <h4>Renovasi</h4>
          <div className="form-grid">
            <label className="wide">Judul<input value={content.renovation.title} onChange={(e) => set('content.renovation.title', e.target.value)} placeholder="Boleh kosong" /></label>
            <label>Terkumpul<input type="number" min={0} step={1} value={content.renovation.current} onChange={(e) => set('content.renovation.current', num(e.target.value))} /></label>
            <label>Target<input type="number" min={0} step={1} value={content.renovation.target} onChange={(e) => set('content.renovation.target', num(e.target.value))} /></label>
          </div>

          <h4>Layanan</h4>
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

          <h4>Barang Tertinggal</h4>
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

          <h4>Donasi Barang</h4>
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

        <section className="card">
          <h3>TV</h3>
          <div className="form-grid">
            <label className="wide">Teks Berjalan<textarea rows={2} value={form.tv.runningText} onChange={(e) => set('tv.runningText', e.target.value)} /></label>
            <label>Durasi Poster<input type="number" min={3} max={60} value={form.tv.posterDurationSeconds} onChange={(e) => set('tv.posterDurationSeconds', num(e.target.value))} placeholder="Detik" /></label>
            <label className="check"><input type="checkbox" checked={form.tv.showCashBalance} onChange={(e) => set('tv.showCashBalance', e.target.checked)} /> Saldo di TV</label>
            <label className="check"><input type="checkbox" checked={form.tv.showQrPortal} onChange={(e) => set('tv.showQrPortal', e.target.checked)} /> QR di TV</label>
          </div>
          <h4>Fitur</h4>
          <div className="feature-grid">
            {Object.entries(FEATURE_LABELS).map(([key, label]) => (
              <label className="check" key={key}><input type="checkbox" checked={Boolean(form.features[key])} onChange={(e) => set(`features.${key}`, e.target.checked)} /> {label}</label>
            ))}
          </div>
        </section>
      </fieldset>
      {!readOnly && <div className="sticky-actions"><button className="btn primary" disabled={busy}><Save size={17} /> {busy ? 'Menyimpan…' : 'Simpan'}</button></div>}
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
    if (!validImageSource(form.imageUrl, IMAGE_LIMITS.poster) || !validUrl(form.linkUrl)) return ctx.fail(new Error('Gambar atau link poster tidak benar.'));
    const item = { ...form, id: form.id || uid(), isActive: ctx.role === 'remaja' ? false : form.isActive };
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
      {ctx.role === 'remaja' && <div className="notice"><Info size={16} /> Poster remaja tampil setelah disetujui humas.</div>}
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
              <button className="btn ghost small" onClick={() => setForm(b)}><Pencil size={15} /> Ubah</button>
              {ctx.role !== 'remaja' && <button className="btn ghost small" onClick={() => void toggle(b)}>{b.isActive ? 'Sembunyikan' : 'Tampilkan'}</button>}
              <button className="btn ghost small danger-text" onClick={() => void remove(b)}><Trash2 size={15} /> Hapus</button>
            </div>
          </article>
        ))}
        {d.banners.length === 0 && <article className="card"><p className="muted">Belum ada poster.</p></article>}
      </section>

      <section className="card">
        <h3>TV</h3>
        <form className="form-grid" onSubmit={async (e) => {
          e.preventDefault();
          try { await ctx.saveConfig({ ...ctx.data!.config, tv }); } catch (err) { ctx.fail(err); }
        }}>
          <label className="wide">Teks Berjalan<textarea rows={2} value={tv.runningText} onChange={(e) => setTv({ ...tv, runningText: e.target.value })} /></label>
          <label>Durasi Poster<input type="number" min={3} max={60} value={tv.posterDurationSeconds} onChange={(e) => setTv({ ...tv, posterDurationSeconds: Number(e.target.value) })} placeholder="Detik" /></label>
          <label className="check"><input type="checkbox" checked={tv.showCashBalance} onChange={(e) => setTv({ ...tv, showCashBalance: e.target.checked })} /> Saldo di TV</label>
          <label className="check"><input type="checkbox" checked={tv.showQrPortal} onChange={(e) => setTv({ ...tv, showQrPortal: e.target.checked })} /> QR di TV</label>
          <div className="form-actions"><button className="btn primary"><Save size={16} /> Simpan</button></div>
        </form>
      </section>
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
    if (ev.endsAt && ev.endsAt < ev.startsAt) return ctx.fail(new Error('Waktu selesai sebelum mulai.'));
    const item = { ...ev, id: ev.id || uid(), isActive: ctx.role === 'remaja' ? false : ev.isActive };
    try {
      await ctx.saveItem('events', item, !ev.id, `Agenda “${item.title}”`);
      ctx.setData((p) => p ? { ...p, events: ev.id ? p.events.map((x) => x.id === item.id ? item : x) : [...p.events, item] } : p);
      setEv(emptyEvent);
    } catch (err) { ctx.fail(err); }
  };
  const submitOfficer = async (e: React.FormEvent) => {
    e.preventDefault();
    const item = { ...off, id: off.id || uid() };
    try {
      await ctx.saveItem('friday_officers', item, !off.id, `Petugas Jumat ${item.date}`);
      ctx.setData((p) => p ? { ...p, officers: off.id ? p.officers.map((x) => x.id === item.id ? item : x) : [...p.officers, item] } : p);
      setOff(emptyOfficer);
    } catch (err) { ctx.fail(err); }
  };

  return (
    <div className="page">
      {ctx.role === 'remaja' && <div className="notice"><Info size={16} /> Agenda remaja tampil setelah disetujui humas.</div>}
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
                <button className="btn ghost small" onClick={() => setEv(e)} aria-label="Ubah agenda"><Pencil size={15} /> Ubah</button>
                {ctx.role !== 'remaja' && <button className="btn ghost small" onClick={async () => {
                  const item = { ...e, isActive: !e.isActive };
                  try { await ctx.saveItem('events', item, false, `Agenda “${e.title}”`); ctx.setData((p) => p ? { ...p, events: p.events.map((x) => x.id === e.id ? item : x) } : p); } catch (err) { ctx.fail(err); }
                }}>{e.isActive ? 'Sembunyikan' : 'Tampilkan'}</button>}
                <button className="btn ghost small danger-text" aria-label="Hapus agenda" onClick={async () => {
                  try { if (await ctx.deleteItem('events', e.id, `agenda “${e.title}”`)) ctx.setData((p) => p ? { ...p, events: p.events.filter((x) => x.id !== e.id) } : p); } catch (err) { ctx.fail(err); }
                }}><Trash2 size={15} /> Hapus</button>
              </div>
            </div>
          ))}
          {d.events.length === 0 && <p className="muted">Belum ada agenda.</p>}
        </div>
      </section>

      <section className="card">
        <h3>Petugas Jumat</h3>
        <form className="form-grid" onSubmit={submitOfficer}>
          <label>Tanggal<input type="date" required value={off.date} onChange={(e) => setOff({ ...off, date: e.target.value })} /></label>
          <label>Khatib<input value={off.khatib} onChange={(e) => setOff({ ...off, khatib: e.target.value })} /></label>
          <label>Imam<input value={off.imam} onChange={(e) => setOff({ ...off, imam: e.target.value })} /></label>
          <label>Muadzin<input value={off.muadzin} onChange={(e) => setOff({ ...off, muadzin: e.target.value })} /></label>
          <label>Bilal<input value={off.bilal} onChange={(e) => setOff({ ...off, bilal: e.target.value })} /></label>
          <label>Catatan<input value={off.notes} onChange={(e) => setOff({ ...off, notes: e.target.value })} /></label>
          <div className="form-actions"><button className="btn primary"><Save size={16} /> Simpan</button>{off.id && <button type="button" className="btn ghost" onClick={() => setOff(emptyOfficer)}>Batal</button>}</div>
        </form>
        <div className="list">
          {[...d.officers].sort((a, b) => a.date.localeCompare(b.date)).map((o) => (
            <div className="list-item" key={o.id}>
              <div><strong>{fmtDate(o.date)}</strong><p className="muted">Khatib {o.khatib || '-'} · Imam {o.imam || '-'} · Muadzin {o.muadzin || '-'} · Bilal {o.bilal || '-'}{o.notes ? ` · ${o.notes}` : ''}</p></div>
              <div className="row-actions">
                <button className="btn ghost small" onClick={() => setOff(o)} aria-label="Ubah petugas"><Pencil size={15} /> Ubah</button>
                <button className="btn ghost small danger-text" aria-label="Hapus petugas" onClick={async () => {
                  try { if (await ctx.deleteItem('friday_officers', o.id, `petugas Jumat ${o.date}`)) ctx.setData((p) => p ? { ...p, officers: p.officers.filter((x) => x.id !== o.id) } : p); } catch (err) { ctx.fail(err); }
                }}><Trash2 size={15} /> Hapus</button>
              </div>
            </div>
          ))}
          {d.officers.length === 0 && <p className="muted">Belum ada petugas Jumat.</p>}
        </div>
      </section>
    </div>
  );
}

const METHOD_LABELS: Record<string, string> = { cash: 'Tunai', transfer: 'Transfer', qris: 'QRIS', other: 'Lainnya' };

function KasPage({ ctx }: { ctx: Ctx }) {
  const d = ctx.data!;
  const summary = useMemo(() => computeSummary(d.config, d.transactions, d.pending), [d]);
  const emptyTx: Transaction = { id: '', mosqueId: MOSQUE_ID, type: 'income', fundId: 'operasional', amount: 0, category: '', description: '', date: todayIso(), method: 'cash', source: 'manual', status: 'posted', proofUrl: '', donorName: '' };
  const [form, setForm] = useState<Transaction>(emptyTx);
  const [filterFund, setFilterFund] = useState('all');
  const [busyId, setBusyId] = useState('');
  const fundName = (id: string) => d.config.finance.funds.find((f) => f.id === id)?.name || id;

  const writeSummaryAndAudit = async (
    batch: ReturnType<typeof writeBatch>, nextTxs: Transaction[], nextPending: PendingInfaq[],
    action: string, entityId: string, detail: string,
  ) => {
    if (!db) return;
    const s = computeSummary(d.config, nextTxs, nextPending);
    batch.set(doc(db, `mosques/${MOSQUE_ID}/meta/dashboard_summary`), { ...s, updatedAt: serverTimestamp() });
    batch.set(doc(collection(db, `mosques/${MOSQUE_ID}/audit_logs`)), { ...ctx.auditPayload(action, 'transactions', entityId, detail), createdAt: serverTimestamp() });
  };

  const applyLocal = (nextTxs: Transaction[], nextPending: PendingInfaq[]) => {
    ctx.setData((p) => p ? { ...p, transactions: nextTxs, pending: nextPending, summary: computeSummary(p.config, nextTxs, nextPending) } : p);
  };

  const submitTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!(form.amount > 0)) return ctx.fail(new Error('Nominal harus lebih dari 0.'));
    if (!validImageSource(form.proofUrl || '', IMAGE_LIMITS.poster)) return ctx.fail(new Error('Bukti tidak terbaca. Upload ulang dari HP.'));
    const item: Transaction = { ...form, id: uid(), amount: Math.round(form.amount), status: 'posted', source: 'manual' };
    const nextTxs = [item, ...d.transactions];
    try {
      if (ctx.demo) { applyLocal(nextTxs, d.pending); ctx.pushAuditLocal('create', 'transactions', item.id, item.description); ctx.notify('Transaksi tercatat (demo).'); }
      else {
        if (!db) throw new Error('Tidak bisa menyimpan. Coba lagi.');
        const batch = writeBatch(db);
        const { id: _id, ...payload } = item;
        batch.set(doc(db, `mosques/${MOSQUE_ID}/transactions`, item.id), { ...payload, mosqueId: MOSQUE_ID, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: ctx.actorUid });
        batch.set(doc(db, `mosques/${MOSQUE_ID}/public_transactions`, item.id), { ...publicTx(item), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
        await writeSummaryAndAudit(batch, nextTxs, d.pending, 'create', item.id, `${item.type} ${rupiah(item.amount)} — ${item.description}`);
        await batch.commit();
        applyLocal(nextTxs, d.pending); ctx.notify('Transaksi tercatat.');
      }
      setForm(emptyTx);
    } catch (err) { ctx.fail(err); }
  };

  const cancelTx = async (t: Transaction) => {
    const reason = window.prompt(`Alasan membatalkan “${t.description}” (${rupiah(t.amount)})?`);
    if (!reason?.trim()) return;
    const cancelled = { ...t, status: 'void' as const, voidReason: reason.trim() };
    const nextTxs = d.transactions.map((x) => x.id === t.id ? cancelled : x);
    try {
      if (ctx.demo) { applyLocal(nextTxs, d.pending); ctx.pushAuditLocal('void', 'transactions', t.id, reason); ctx.notify('Transaksi dibatalkan (demo).'); return; }
      if (!db) throw new Error('Tidak bisa menyimpan. Coba lagi.');
      const batch = writeBatch(db);
      batch.update(doc(db, `mosques/${MOSQUE_ID}/transactions`, t.id), { status: 'void', voidReason: reason.trim(), updatedAt: serverTimestamp() });
      batch.set(doc(db, `mosques/${MOSQUE_ID}/public_transactions`, t.id), { ...publicTx(cancelled), updatedAt: serverTimestamp() }, { merge: true });
      await writeSummaryAndAudit(batch, nextTxs, d.pending, 'void', t.id, reason.trim());
      await batch.commit();
      applyLocal(nextTxs, d.pending); ctx.notify('Transaksi dibatalkan.');
    } catch (err) { ctx.fail(err); }
  };

  const approve = async (p: PendingInfaq) => {
    if (p.status !== 'pending') return;
    if (!window.confirm(`Setujui infaq ${rupiah(p.amount)} dari ${p.donorName || 'donatur'}?`)) return;
    setBusyId(p.id);
    const txId = `infaq_${p.id}`;
    const tx: Transaction = {
      id: txId, mosqueId: MOSQUE_ID, type: 'income', fundId: p.fundId, amount: Math.round(p.amount),
      category: 'Infaq', description: p.note?.trim() || 'Infaq jamaah', date: p.transferDate || todayIso(),
      method: (['cash', 'transfer', 'qris'].includes(p.method) ? p.method : 'other') as Transaction['method'],
      source: 'infaq', referenceId: p.id, donorName: p.donorName, proofUrl: p.proofUrl, status: 'posted',
    };
    const nextPending = d.pending.map((x) => x.id === p.id ? { ...x, status: 'approved' as const, reviewedBy: ctx.actorUid } : x);
    const already = d.transactions.some((t) => t.id === txId);
    const nextTxs = already ? d.transactions : [tx, ...d.transactions];
    try {
      if (ctx.demo) {
        applyLocal(nextTxs, nextPending);
        ctx.pushAuditLocal('approve_infaq', 'pending_infaq', p.id, rupiah(p.amount));
        ctx.notify(already ? 'Infaq sudah masuk kas (demo).' : 'Infaq masuk kas (demo).');
        return;
      }
      if (!db) throw new Error('Tidak bisa menyimpan. Coba lagi.');
      const s = computeSummary(d.config, nextTxs, nextPending);
      await runTransaction(db, async (trx) => {
        const pendingRef = doc(db!, `mosques/${MOSQUE_ID}/pending_infaq`, p.id);
        const txRef = doc(db!, `mosques/${MOSQUE_ID}/transactions`, txId);
        const [pendingSnap, txSnap] = await Promise.all([trx.get(pendingRef), trx.get(txRef)]);
        if (!pendingSnap.exists()) throw new Error('Infaq tidak ditemukan.');
        const current = pendingSnap.data() as PendingInfaq;
        if (current.status === 'approved' && txSnap.exists()) return;
        if (current.status === 'rejected') throw new Error('Infaq ini sudah ditolak.');
        if (!txSnap.exists()) {
          const { id: _id, ...payload } = tx;
          trx.set(txRef, { ...payload, mosqueId: MOSQUE_ID, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: ctx.actorUid });
          trx.set(doc(db!, `mosques/${MOSQUE_ID}/public_transactions`, txId), { ...publicTx(tx), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
          trx.set(doc(db!, `mosques/${MOSQUE_ID}/meta/dashboard_summary`), { ...s, updatedAt: serverTimestamp() });
        }
        trx.update(pendingRef, { status: 'approved', reviewedBy: ctx.actorUid, reviewedAt: serverTimestamp(), updatedAt: serverTimestamp() });
        trx.set(doc(collection(db!, `mosques/${MOSQUE_ID}/audit_logs`)), { ...ctx.auditPayload('approve_infaq', 'pending_infaq', p.id, `${rupiah(p.amount)} ke ${p.fundId}`), createdAt: serverTimestamp() });
      });
      applyLocal(nextTxs, nextPending);
      ctx.notify('Infaq masuk kas.');
    } catch (err) { ctx.fail(err); } finally { setBusyId(''); }
  };

  const reject = async (p: PendingInfaq) => {
    const reason = window.prompt(`Alasan menolak infaq ${rupiah(p.amount)} dari ${p.donorName || 'donatur'}?`);
    if (!reason?.trim()) return;
    const nextPending = d.pending.map((x) => x.id === p.id ? { ...x, status: 'rejected' as const, rejectionReason: reason.trim(), reviewedBy: ctx.actorUid } : x);
    try {
      if (ctx.demo) { applyLocal(d.transactions, nextPending); ctx.pushAuditLocal('reject_infaq', 'pending_infaq', p.id, reason); ctx.notify('Infaq ditolak (demo).'); return; }
      if (!db) throw new Error('Tidak bisa menyimpan. Coba lagi.');
      const batch = writeBatch(db);
      batch.update(doc(db, `mosques/${MOSQUE_ID}/pending_infaq`, p.id), { status: 'rejected', rejectionReason: reason.trim(), reviewedBy: ctx.actorUid, reviewedAt: serverTimestamp(), updatedAt: serverTimestamp() });
      batch.set(doc(db, `mosques/${MOSQUE_ID}/meta/dashboard_summary`), { ...computeSummary(d.config, d.transactions, nextPending), updatedAt: serverTimestamp() });
      batch.set(doc(collection(db, `mosques/${MOSQUE_ID}/audit_logs`)), { ...ctx.auditPayload('reject_infaq', 'pending_infaq', p.id, reason.trim()), createdAt: serverTimestamp() });
      await batch.commit();
      applyLocal(d.transactions, nextPending); ctx.notify('Infaq ditolak.');
    } catch (err) { ctx.fail(err); }
  };

  const exportReport = () => {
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

  return (
    <div className="page">
      <section className="grid cards-3">
        {d.config.finance.funds.map((f) => (
          <article className="card stat" key={f.id}><span>Pos {f.name}</span><strong>{rupiah(summary.balances[f.id] || 0)}</strong></article>
        ))}
      </section>

      <section className="card">
        <div className="row-between"><h3>Perlu Dicek</h3>{waiting.length > 0 && <span className="badge">{waiting.length}</span>}</div>
        <div className="list">
          {waiting.map((p) => (
            <div className="list-item" key={p.id}>
              <div>
                <strong>{rupiah(p.amount)}</strong> · {p.donorName || 'Tanpa nama'}
                <p className="muted">Pos {fundName(p.fundId)} · {METHOD_LABELS[p.method] || p.method} · {fmtDate(p.transferDate)}{p.note ? ` · ${p.note}` : ''}</p>
                <ProofLink src={p.proofUrl} />
              </div>
              <div className="row-actions">
                <button className="btn primary small" disabled={busyId === p.id} onClick={() => void approve(p)}><Check size={15} /> Setujui</button>
                <button className="btn ghost small danger-text" disabled={busyId === p.id} onClick={() => void reject(p)}><Ban size={15} /> Tolak</button>
              </div>
            </div>
          ))}
          {waiting.length === 0 && <p className="muted">Tidak ada yang perlu dicek.</p>}
        </div>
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
                <td>{t.status === 'posted' && <button className="btn ghost small danger-text" onClick={() => void cancelTx(t)}>Batalkan</button>}</td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan={7} className="muted">Belum ada transaksi.</td></tr>}
          </tbody>
        </table></div>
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
};
const ENTITY_LABELS: Record<string, string> = {
  config: 'Pengaturan', banners: 'Poster', events: 'Agenda', friday_officers: 'Petugas Jumat',
  transactions: 'Transaksi', pending_infaq: 'Infaq', memberships: 'Pengurus', system: 'Sistem',
};

function AkunPage({ ctx }: { ctx: Ctx }) {
  const d = ctx.data!;
  const [form, setForm] = useState(() => ({ displayName: '', email: '', role: 'humas' as Role, password: generatePassword() }));
  const [showPassword, setShowPassword] = useState(true);
  const [creating, setCreating] = useState(false);
  const [summary, setSummary] = useState<{ displayName: string; email: string; role: Role; password: string } | null>(null);
  const [pendingLink, setPendingLink] = useState<{ uid: string; displayName: string; email: string; role: Role; password: string } | null>(null);
  const [linking, setLinking] = useState(false);
  const [resettingId, setResettingId] = useState('');
  const [showExisting, setShowExisting] = useState(false);
  const [invite, setInvite] = useState({ uid: '', email: '', displayName: '', role: 'humas' as Role });
  const fileRef = useRef<HTMLInputElement>(null);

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

  const finishCreate = (displayName: string, email: string, role: Role, password: string) => {
    setSummary({ displayName, email, role, password });
    clearForm();
  };

  const createAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    if (ctx.role !== 'admin') return ctx.fail(new Error('Hanya admin yang bisa menambah pengurus.'));
    const displayName = form.displayName.trim();
    const email = form.email.trim().toLowerCase();
    const password = form.password;
    if (!displayName) return ctx.fail(new Error('Nama wajib diisi.'));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return ctx.fail(new Error('Email tidak benar.'));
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
      setPendingLink({ uid: createdUid, displayName, email, role: form.role, password });
      ctx.fail(new Error('Akun sudah dibuat, tapi belum terhubung. Tekan Hubungkan untuk mencoba lagi.'));
      return;
    }
    finishCreate(displayName, email, form.role, password);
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
    finishCreate(done.displayName, done.email, done.role, done.password);
    ctx.notify('Akun pengurus dibuat.');
  };

  const submitInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ctx.role !== 'admin') return ctx.fail(new Error('Hanya admin yang bisa menambah pengurus.'));
    if (!invite.uid.trim()) return ctx.fail(new Error('Kode akun wajib diisi.'));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(invite.email.trim())) return ctx.fail(new Error('Email tidak benar.'));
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

  const backup = () => {
    const payload = {
      exportedAt: new Date().toISOString(), mosqueId: MOSQUE_ID, version: 1,
      config: d.config, summary: d.summary, banners: d.banners, events: d.events,
      officers: d.officers, transactions: d.transactions, pending: d.pending,
      memberships: d.memberships, auditLogs: d.auditLogs,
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
      await ctx.saveConfig(withPortalContent({ ...structuredClone(exampleConfig), ...config, mosqueId: MOSQUE_ID }));
    } catch (err) { ctx.fail(err); }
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
              <dt>Password Awal</dt><dd><code>{summary.password}</code></dd>
            </dl>
            <p className="muted">Berikan ke pengurusnya secara pribadi. Minta ganti password sesudah masuk pertama.</p>
            <div className="row-actions">
              <button className="btn primary small" onClick={() => void copyText(summary.password, 'Password')}><Copy size={15} /> Salin Password</button>
              <button className="btn ghost small" onClick={() => void copyText(`Nama: ${summary.displayName}\nEmail: ${summary.email}\nJabatan: ${ROLE_LABELS[summary.role]}\nPassword Awal: ${summary.password}`, 'Ringkasan')}><Copy size={15} /> Salin Ringkasan</button>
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

      <section className="card">
        <h3>Cadangan</h3>
        <p className="muted">Cadangan berisi data kas. Simpan di tempat aman.</p>
        <div className="row-actions">
          <button className="btn primary" onClick={backup}><Download size={16} /> Unduh Cadangan</button>
          <button className="btn ghost" onClick={() => fileRef.current?.click()}><Upload size={16} /> Pulihkan Pengaturan</button>
          <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void restoreConfig(f); e.target.value = ''; }} />
        </div>
      </section>

      <section className="card">
        <h3>Riwayat</h3>
        <div className="list">
          {[...d.auditLogs].slice(0, 60).map((log) => (
            <div className="list-item" key={log.id}>
              <div><strong>{ACTION_LABELS[log.action] || log.action}</strong> · {ENTITY_LABELS[log.entity] || log.entity}<p className="muted">{log.detail} — {log.actorEmail || log.actorUid}</p></div>
            </div>
          ))}
          {d.auditLogs.length === 0 && <p className="muted">Belum ada riwayat.</p>}
        </div>
      </section>
    </div>
  );
}

function QrPage({ ctx }: { ctx: Ctx }) {
  const d = ctx.data!;
  const [portalUrl, setPortalUrl] = useState(() => localStorage.getItem('portal-url') || '');
  const [qr, setQr] = useState('');
  useEffect(() => {
    localStorage.setItem('portal-url', portalUrl);
    if (!portalUrl.trim()) { setQr(''); return; }
    QRCode.toDataURL(portalUrl.trim(), { width: 720, margin: 2, color: { dark: '#064e3b', light: '#ffffff' } })
      .then(setQr).catch(() => setQr(''));
  }, [portalUrl]);

  return (
    <div className="page">
      <section className="card no-print">
        <h3>Poster QR</h3>
        <label className="block-label">Link Portal
          <input value={portalUrl} onChange={(e) => setPortalUrl(e.target.value)} placeholder="Tempel link portal" inputMode="url" />
        </label>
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
    </div>
  );
}
