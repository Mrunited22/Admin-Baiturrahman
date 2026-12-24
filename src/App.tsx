import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged, signInWithEmailAndPassword, signOut, type User,
} from 'firebase/auth';
import {
  collection, deleteDoc, doc, getDoc, getDocs, orderBy, query, runTransaction, where,
  serverTimestamp, setDoc, updateDoc, writeBatch,
} from 'firebase/firestore';
import QRCode from 'qrcode';
import {
  LayoutDashboard, Settings, Image as ImageIcon, CalendarDays, Wallet, Users,
  QrCode, LogOut, Menu, X, Plus, Pencil, Trash2, Check, Ban, Download, Upload,
  RefreshCw, Moon, Sun, ShieldAlert, Eye, Save, Printer, AlertTriangle, Info,
} from 'lucide-react';
import { auth, db, firebaseReady, MOSQUE_ID } from './firebase';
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
const errMsg = (e: unknown) => {
  const code = (e as { code?: string })?.code || '';
  if (code.includes('permission-denied')) return 'Izin ditolak Firestore (permission-denied). Periksa role membership Anda dan Firestore Rules.';
  if (code.includes('auth/invalid-credential') || code.includes('auth/wrong-password') || code.includes('auth/user-not-found')) return 'Email atau password salah.';
  if (code.includes('auth/too-many-requests')) return 'Terlalu banyak percobaan login. Tunggu sebentar lalu coba lagi.';
  if (code.includes('unavailable')) return 'Firestore tidak terjangkau (offline/gangguan). Coba lagi saat internet stabil.';
  return e instanceof Error ? e.message : 'Terjadi kesalahan.';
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
  if (!file.type.startsWith('image/')) throw new Error('File yang dipilih bukan gambar. Pilih foto JPG, PNG, atau WebP.');
  if (file.size > 20 * 1024 * 1024) throw new Error('Foto terlalu besar. Pilih foto di bawah 20 MB.');

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Foto tidak bisa dibaca. Coba foto JPG atau PNG lain.'));
      img.src = objectUrl;
    });
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('Ukuran foto tidak terbaca. Coba foto lain.');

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
      if (!context) throw new Error('Browser tidak bisa memproses foto ini.');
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
    throw new Error('Foto masih terlalu besar setelah dikompres. Coba foto yang lebih sederhana atau lebih kecil.');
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
        <Upload size={15} /> {busy ? 'Memproses foto…' : label}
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

const contentLines = (text: string) => text.split('\n').map((line) => line.trim()).filter(Boolean);
const pipeParts = (line: string) => line.split('|').map((part) => part.trim());
const slugId = (prefix: string, value: string, index: number, used: Set<string>) => {
  const slug = value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || `item-${index + 1}`;
  let id = `${prefix}-${slug}`;
  if (used.has(id)) id = `${id}-${index + 1}`;
  used.add(id);
  return id;
};
const checkLength = (label: string, value: string, max: number) => {
  if (value.length > max) throw new Error(`${label} terlalu panjang (maksimal ${max} karakter).`);
};
const checkCount = (label: string, count: number, max: number) => {
  if (count > max) throw new Error(`${label} maksimal ${max} baris.`);
};
const cleanPhone = (value: string) => {
  const trimmed = value.trim();
  if (!trimmed) return '';
  let cleaned = trimmed.replace(/[\s().-]/g, '');
  if (cleaned.startsWith('08')) cleaned = `62${cleaned.slice(1)}`;
  else if (cleaned.startsWith('+')) cleaned = cleaned.slice(1);
  if (!/^\d{3,15}$/.test(cleaned)) throw new Error('Nomor ambulans tidak valid. Gunakan angka saja, misalnya 62812… atau nomor layanan pendek.');
  return cleaned;
};

function parseYoutubeVideos(text: string): NonNullable<PortalContent['youtubeVideos']> {
  const lines = contentLines(text); checkCount('Video YouTube', lines.length, 20);
  const used = new Set<string>();
  return lines.map((line, index) => {
    const [title = '', speaker = '', duration = '', url = '', kindRaw = 'full'] = pipeParts(line);
    const kind = kindRaw.toLowerCase();
    if (!title || !url) throw new Error(`Video YouTube baris ${index + 1}: judul dan URL wajib diisi.`);
    if (!validUrl(url)) throw new Error(`Video YouTube baris ${index + 1}: URL harus diawali http:// atau https://.`);
    if (kind !== 'full' && kind !== 'shorts') throw new Error(`Video YouTube baris ${index + 1}: jenis harus full atau shorts.`);
    checkLength('Judul video', title, 180); checkLength('Pemateri video', speaker, 120);
    checkLength('Durasi video', duration, 40); checkLength('URL video', url, 1000);
    return { id: slugId('video', title, index, used), title, speaker, duration, url, kind };
  });
}

function parseServices(text: string): NonNullable<PortalContent['services']> {
  const lines = contentLines(text); checkCount('Layanan jamaah', lines.length, 30);
  const used = new Set<string>();
  return lines.map((line, index) => {
    const parts = pipeParts(line);
    const icon = parts[0] || '🕌';
    const title = parts[1] || '';
    const maybeUrl = parts.length >= 4 ? parts[parts.length - 1] : '';
    const hasUrl = /^https?:\/\//i.test(maybeUrl);
    const description = (hasUrl ? parts.slice(2, -1) : parts.slice(2)).join(' | ');
    const url = hasUrl ? maybeUrl : '';
    if (!title) throw new Error(`Layanan jamaah baris ${index + 1}: judul wajib diisi.`);
    if (url && !validUrl(url)) throw new Error(`Layanan jamaah baris ${index + 1}: URL harus diawali http:// atau https://.`);
    checkLength('Ikon layanan', icon, 16); checkLength('Judul layanan', title, 120);
    checkLength('Deskripsi layanan', description, 300); checkLength('URL layanan', url, 1000);
    return { id: slugId('layanan', title, index, used), icon, title, description, url };
  });
}

function parseLostItems(text: string): NonNullable<PortalContent['lostItems']> {
  const lines = contentLines(text); checkCount('Barang tertinggal', lines.length, 30);
  const used = new Set<string>();
  return lines.map((line, index) => {
    const parts = pipeParts(line);
    const title = parts[0] || '';
    const maybeDate = parts.length >= 3 ? parts[parts.length - 1] : '';
    const hasDate = /^\d{4}-\d{2}-\d{2}$/.test(maybeDate);
    const detail = (hasDate ? parts.slice(1, -1) : parts.slice(1)).join(' | ');
    const date = hasDate ? maybeDate : '';
    if (!title) throw new Error(`Barang tertinggal baris ${index + 1}: nama barang wajib diisi.`);
    if (maybeDate && parts.length >= 3 && !hasDate && /^\d{4}/.test(maybeDate)) {
      throw new Error(`Barang tertinggal baris ${index + 1}: tanggal gunakan format YYYY-MM-DD.`);
    }
    checkLength('Nama barang tertinggal', title, 160); checkLength('Detail barang tertinggal', detail, 400);
    return { id: slugId('barang', title, index, used), title, detail, date };
  });
}

function parseDonationItems(text: string): NonNullable<PortalContent['donationItems']> {
  const lines = contentLines(text); checkCount('Donasi barang', lines.length, 30);
  const used = new Set<string>();
  return lines.map((line, index) => {
    const parts = pipeParts(line);
    const name = parts[0] || '';
    const qty = parts.slice(1).join(' | ');
    if (!name) throw new Error(`Donasi barang baris ${index + 1}: nama kebutuhan wajib diisi.`);
    checkLength('Nama donasi barang', name, 160); checkLength('Jumlah donasi barang', qty, 80);
    return { id: slugId('donasi', name, index, used), name, qty };
  });
}

const serializeYoutubeVideos = (items: NonNullable<PortalContent['youtubeVideos']>) =>
  items.map((v) => [v.title, v.speaker, v.duration, v.url, v.kind].join(' | ')).join('\n');
const serializeServices = (items: NonNullable<PortalContent['services']>) =>
  items.map((v) => [v.icon, v.title, v.description, v.url].filter((part, i) => i < 3 || part).join(' | ')).join('\n');
const serializeLostItems = (items: NonNullable<PortalContent['lostItems']>) =>
  items.map((v) => [v.title, v.detail, v.date].filter((part, i) => i < 2 || part).join(' | ')).join('\n');
const serializeDonationItems = (items: NonNullable<PortalContent['donationItems']>) =>
  items.map((v) => [v.name, v.qty].filter((part, i) => i < 1 || part).join(' | ')).join('\n');

type Page = 'dashboard' | 'config' | 'poster' | 'jadwal' | 'kas' | 'akun' | 'qr';

const MENUS: { id: Page; label: string; icon: typeof LayoutDashboard; roles: Role[] }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['admin', 'bendahara', 'humas', 'remaja'] },
  { id: 'config', label: 'Pengaturan Masjid', icon: Settings, roles: ['admin', 'bendahara', 'humas'] },
  { id: 'poster', label: 'Poster & TV', icon: ImageIcon, roles: ['admin', 'humas', 'remaja'] },
  { id: 'jadwal', label: 'Jadwal & Jumat', icon: CalendarDays, roles: ['admin', 'humas', 'remaja'] },
  { id: 'kas', label: 'Kas & Infaq', icon: Wallet, roles: ['admin', 'bendahara'] },
  { id: 'akun', label: 'Akun & Log', icon: Users, roles: ['admin'] },
  { id: 'qr', label: 'Poster QR A4', icon: QrCode, roles: ['admin', 'bendahara', 'humas'] },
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

  // ---- write helpers ----
  const auditPayload = (action: string, entity: string, entityId: string, detail: string) => ({
    mosqueId: MOSQUE_ID, action, entity, entityId, detail, actorUid, actorEmail,
  });

  const pushAuditLocal = (action: string, entity: string, entityId: string, detail: string) => {
    setData((d) => d ? { ...d, auditLogs: [{ id: uid(), ...auditPayload(action, entity, entityId, detail) }, ...d.auditLogs] } : d);
  };

  /** Simpan dokumen koleksi (demo: state lokal; asli: Firestore + audit). */
  const saveItem = async (col: string, item: { id: string }, isNew: boolean, label: string) => {
    if (!data) return;
    if (DEMO) { pushAuditLocal(isNew ? 'create' : 'update', col, item.id, label); notify(`${label} tersimpan (demo).`); return; }
    if (!db) throw new Error('Firestore belum siap.');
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
    if (!window.confirm(`Hapus ${label}? Tindakan ini tidak bisa dibatalkan.`)) return false;
    if (DEMO) { pushAuditLocal('delete', col, id, label); notify(`${label} dihapus (demo).`); return true; }
    if (!db) throw new Error('Firestore belum siap.');
    const batch = writeBatch(db);
    batch.delete(doc(db, `mosques/${MOSQUE_ID}/${col}`, id));
    batch.set(doc(collection(db, `mosques/${MOSQUE_ID}/audit_logs`)), { ...auditPayload('delete', col, id, label), createdAt: serverTimestamp() });
    await batch.commit();
    notify(`${label} dihapus.`);
    return true;
  };

  const saveConfig = async (config: MosqueConfig) => {
    if (DEMO) { setData((d) => d ? { ...d, config } : d); pushAuditLocal('update', 'config', 'config', 'Pengaturan masjid'); notify('Pengaturan tersimpan (demo).'); return; }
    if (!db) throw new Error('Firestore belum siap.');
    const batch = writeBatch(db);
    batch.set(doc(db, `mosques/${MOSQUE_ID}/meta/config`), { ...config, mosqueId: MOSQUE_ID, updatedAt: serverTimestamp(), updatedBy: actorUid });
    batch.set(doc(collection(db, `mosques/${MOSQUE_ID}/audit_logs`)), { ...auditPayload('update', 'config', 'config', 'Pengaturan masjid'), createdAt: serverTimestamp() });
    await batch.commit();
    setData((d) => d ? { ...d, config } : d);
    notify('Pengaturan masjid tersimpan.');
  };

  const ctx = { data, setData, role, demo: DEMO, notify, fail, saveItem, deleteItem, saveConfig, actorUid, actorEmail, auditPayload, pushAuditLocal, go: (p: Page) => { setPage(p); setSidebar(false); } };

  if (!DEMO && !firebaseReady) return <ConfigMissing />;
  if (authLoading || memberLoading) return <div className="center-screen"><RefreshCw className="spin" /><p>Memuat…</p></div>;
  if (!DEMO && !user) return <Login onError={setError} error={error} />;
  if (!DEMO && user && (!membership || !membership.isActive)) {
    return (
      <div className="center-screen card-screen">
        <ShieldAlert size={44} className="gold" />
        <h1>Akun belum terhubung</h1>
        <p>Anda sudah login sebagai <strong>{user.email}</strong>, tetapi akun ini belum memiliki membership pengurus untuk masjid pilot{membership && !membership.isActive ? ' (membership nonaktif)' : ''}.</p>
        <div className="notice">
          <strong>Bootstrap admin pertama:</strong> koordinator membuat dokumen Firestore
          <code>memberships/{user.uid}_{MOSQUE_ID}</code> berisi uid, mosqueId, email, displayName,
          role <code>admin</code>, dan isActive <code>true</code>. Setelah itu muat ulang halaman ini.
          Akun pengurus berikutnya dibuatkan oleh admin/koordinator — tidak ada pendaftaran mandiri menjadi admin.
        </div>
        <p className="muted">UID Anda: <code>{user.uid}</code></p>
        <button className="btn ghost" onClick={() => auth && signOut(auth)}><LogOut size={16} /> Keluar</button>
      </div>
    );
  }

  const menus = MENUS.filter((m) => m.roles.includes(role));
  const activePage = menus.some((m) => m.id === page) ? page : 'dashboard';

  return (
    <div className="shell">
      <aside className={`sidebar ${sidebar ? 'open' : ''}`}>
        <div className="brand">
          <img src={data?.config.profile.logoUrl || '/icon.svg'} alt="" onError={(e) => { e.currentTarget.src = '/icon.svg'; }} />
          <div><strong>{data?.config.profile.name || 'Admin DKM'}</strong><span>Admin DKM</span></div>
          <button className="icon-btn only-mobile" onClick={() => setSidebar(false)} aria-label="Tutup menu"><X /></button>
        </div>
        <nav>
          {menus.map((m) => (
            <button key={m.id} className={activePage === m.id ? 'active' : ''} onClick={() => ctx.go(m.id)}>
              <m.icon size={19} /> {m.label}
              {m.id === 'kas' && (data?.pending.filter((p) => p.status === 'pending').length || 0) > 0 && (
                <span className="badge">{data!.pending.filter((p) => p.status === 'pending').length}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="side-foot">
          <div className="user-chip">
            <strong>{membership?.displayName || actorEmail}</strong>
            <span>{actorEmail} · {role}</span>
          </div>
          {DEMO && (
            <label className="demo-role">Peran demo
              <select value={role} onChange={(e) => setMembership((m) => m ? { ...m, role: e.target.value as Role } : m)}>
                <option value="admin">admin</option><option value="bendahara">bendahara</option>
                <option value="humas">humas</option><option value="remaja">remaja</option>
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
            {!DEMO && <button className="icon-btn" onClick={() => void loadData()} aria-label="Muat ulang data"><RefreshCw className={loading ? 'spin' : ''} size={19} /></button>}
            <button className="icon-btn" onClick={() => setDark(!dark)} aria-label="Mode gelap">{dark ? <Sun size={19} /> : <Moon size={19} />}</button>
          </div>
        </header>

        <section className="admin-banner">
          <div>
            <div className="admin-banner-title">Panel Pengurus • {data?.config.profile.name || 'Masjid'}</div>
            <div className="admin-banner-user">{membership?.displayName || actorEmail} ({role})</div>
          </div>
          <span className="role-badge">{role}</span>
        </section>
        <nav className="admin-tabs" aria-label="Menu panel pengurus">
          {menus.map((m) => (
            <button key={m.id} className={activePage === m.id ? 'active' : ''} onClick={() => ctx.go(m.id)}>
              <m.icon size={16} /> {m.label}
              {m.id === 'kas' && (data?.pending.filter((p) => p.status === 'pending').length || 0) > 0 && <span className="badge">{data!.pending.filter((p) => p.status === 'pending').length}</span>}
            </button>
          ))}
        </nav>

        {DEMO && <div className="demo-banner"><Eye size={17} /> MODE DEMO — data contoh, perubahan hanya di browser ini dan tidak menulis Firestore. Hapus <code>?demo=1</code> untuk login asli.</div>}
        {data?.config.isExampleData && !DEMO && <div className="warn-banner"><AlertTriangle size={17} /> Konfigurasi masih data contoh. Ganti lewat Pengaturan Masjid sebelum dipakai resmi.</div>}
        {error && <div className="error-banner"><AlertTriangle size={17} /> {error}<button onClick={() => setError('')} aria-label="Tutup"><X size={16} /></button></div>}
        {toast && <div className="toast"><Check size={17} /> {toast}</div>}

        {!data ? <div className="center-screen"><RefreshCw className="spin" /><p>Memuat data masjid…</p></div> : (
          <>
            {activePage === 'dashboard' && <Dashboard ctx={ctx} />}
            {activePage === 'config' && <ConfigPage ctx={ctx} />}
            {activePage === 'poster' && <PosterPage ctx={ctx} />}
            {activePage === 'jadwal' && <JadwalPage ctx={ctx} />}
            {activePage === 'kas' && <KasPage ctx={ctx} />}
            {activePage === 'akun' && <AkunPage ctx={ctx} />}
            {activePage === 'qr' && <QrPage ctx={ctx} />}
          </>
        )}
      </main>

      <nav className="bottom-nav">
        {menus.slice(0, 5).map((m) => (
          <button key={m.id} className={activePage === m.id ? 'active' : ''} onClick={() => ctx.go(m.id)}>
            <m.icon size={20} /><span>{m.label.split(' ')[0]}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

type Ctx = {
  data: AdminData | null;
  setData: React.Dispatch<React.SetStateAction<AdminData | null>>;
  role: Role; demo: boolean;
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
      <h1>Konfigurasi Firebase belum lengkap</h1>
      <p>Isi environment <code>VITE_FIREBASE_*</code> (lihat <code>.env.example</code>), lalu build/deploy ulang.</p>
      <a className="btn primary" href="?demo=1">Lihat mode demo</a>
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
        <span className="login-kicker">Buku Pengurus Masjid</span>
        <h1>Panel Pengurus</h1>
        <p className="muted">Masuk dengan email dan password akun pengurus yang sudah dibuatkan admin/koordinator. Hak akses mengikuti jabatan akun Anda.</p>
        <div className="role-guide" aria-label="Penjelasan hak akses pengurus">
          <div className="role-card"><div><strong>Ketua / Admin</strong><div className="muted">Semua akses, poster A4, dan log</div></div><span className="status-badge">Admin</span></div>
          <div className="role-card"><div><strong>Humas & Media</strong><div className="muted">Profil, poster, TV, jadwal, dan Jumat</div></div><span className="status-badge">Humas</span></div>
          <div className="role-card"><div><strong>Bendahara</strong><div className="muted">Kas, verifikasi infaq, dan CSV</div></div><span className="status-badge">Bendahara</span></div>
          <div className="role-card"><div><strong>Remaja Masjid</strong><div className="muted">Mengirim draft poster dan agenda</div></div><span className="status-badge">Remaja</span></div>
        </div>
        {error && <div className="error-banner"><AlertTriangle size={16} /> {error}</div>}
        <label>Email<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="pengurus@email.id" /></label>
        <label>Password<input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" /></label>
        <button className="btn primary block" disabled={busy}>{busy ? 'Memeriksa…' : 'Masuk Panel Pengurus'}</button>
        <p className="muted small">Belum punya akun? Hubungi admin masjid/koordinator. Pendaftaran mandiri menjadi admin tidak dibuka demi keamanan kas.</p>
        <a className="demo-link" href="?demo=1">Lihat tampilan mode demo</a>
      </form>
    </div>
  );
}

function Dashboard({ ctx }: { ctx: Ctx }) {
  const d = ctx.data!;
  const summary = useMemo(() => computeSummary(d.config, d.transactions, d.pending), [d]);
  const nextEvent = [...d.events].filter((e) => e.isActive && new Date(e.startsAt) >= new Date()).sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
  const pendingCount = d.pending.filter((p) => p.status === 'pending').length;
  return (
    <div className="page">
      <section className={`hero-card ${d.config.profile.photoUrl ? 'has-photo' : ''}`}>
        <div className="dashboard-identity">
          {d.config.profile.logoUrl && <img className="hero-logo" src={d.config.profile.logoUrl} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
          <span className="eyebrow">Assalamu’alaikum, pengurus</span>
          <h2>{d.config.profile.name}</h2>
          <p>{d.config.isExampleData ? 'Masih memakai data contoh. Lengkapi identitas, rekening, dan QRIS lewat Pengaturan Masjid.' : d.config.profile.tagline}</p>
        </div>
        {d.config.profile.photoUrl && <img className="dashboard-photo" src={d.config.profile.photoUrl} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
        <div className="hero-balance"><span>Total saldo kas</span><strong>{rupiah(summary.totalBalance)}</strong><small>Bulan ini masuk {rupiah(summary.monthIncome)} · keluar {rupiah(summary.monthExpense)}</small></div>
      </section>

      <section className="grid cards-3">
        {d.config.finance.funds.map((f) => (
          <article className="card stat" key={f.id}><span>Pos {f.name}</span><strong>{rupiah(summary.balances[f.id] || 0)}</strong><small>Saldo awal {rupiah(f.openingBalance)}</small></article>
        ))}
      </section>

      <section className="grid cards-3">
        <article className="card">
          <h3>Infaq menunggu verifikasi</h3>
          <p className="big-num">{pendingCount}</p>
          {(ctx.role === 'admin' || ctx.role === 'bendahara')
            ? <button className="btn primary" onClick={() => ctx.go('kas')}>Periksa infaq</button>
            : <p className="muted">Diverifikasi bendahara/admin.</p>}
        </article>
        <article className="card">
          <h3>Agenda terdekat</h3>
          {nextEvent ? <><strong>{nextEvent.title}</strong><p className="muted">{fmtDate(nextEvent.startsAt)} · {nextEvent.location || '-'}</p></> : <p className="muted">Belum ada agenda aktif berikutnya.</p>}
          {(ctx.role !== 'bendahara') && <button className="btn ghost" onClick={() => ctx.go('jadwal')}>Kelola jadwal</button>}
        </article>
        <article className="card">
          <h3>Jalan pintas</h3>
          <div className="stack">
            {(ctx.role === 'admin' || ctx.role === 'humas') && <button className="btn ghost" onClick={() => ctx.go('config')}>Pengaturan masjid</button>}
            {(ctx.role !== 'bendahara') && <button className="btn ghost" onClick={() => ctx.go('poster')}>Poster & TV</button>}
            {(ctx.role === 'admin' || ctx.role === 'bendahara') && <button className="btn ghost" onClick={() => ctx.go('kas')}>Catat transaksi</button>}
            {ctx.role === 'admin' && <button className="btn ghost" onClick={() => ctx.go('akun')}>Akun & backup</button>}
          </div>
        </article>
      </section>
    </div>
  );
}

const FEATURE_LABELS: Record<string, string> = {
  poster: 'Poster pengumuman', cashReport: 'Laporan kas publik', fridayOfficers: 'Petugas Jumat',
  studySchedule: 'Jadwal kajian', infaq: 'Infaq online', tvMode: 'Mode TV',
  youtube: 'YouTube', dailyHadith: 'Hadis harian', services: 'Layanan jamaah',
  lostAndFound: 'Barang tertinggal', feedback: 'Kotak saran',
};
const PRAYER_LABELS: Record<string, string> = { imsak: 'Imsak', fajr: 'Subuh', sunrise: 'Syuruq', dhuhr: 'Dzuhur', asr: 'Ashar', maghrib: 'Maghrib', isha: 'Isya' };

function ConfigPage({ ctx }: { ctx: Ctx }) {
  const [form, setForm] = useState<MosqueConfig>(() => withPortalContent(structuredClone(ctx.data!.config)));
  const [youtubeText, setYoutubeText] = useState(() => serializeYoutubeVideos(normalizePortalContent(ctx.data!.config.content).youtubeVideos));
  const [servicesText, setServicesText] = useState(() => serializeServices(normalizePortalContent(ctx.data!.config.content).services));
  const [lostItemsText, setLostItemsText] = useState(() => serializeLostItems(normalizePortalContent(ctx.data!.config.content).lostItems));
  const [donationItemsText, setDonationItemsText] = useState(() => serializeDonationItems(normalizePortalContent(ctx.data!.config.content).donationItems));
  const [busy, setBusy] = useState(false);
  const [heroPreviewError, setHeroPreviewError] = useState(false);
  const [logoPreviewError, setLogoPreviewError] = useState(false);
  const [qrisPreviewError, setQrisPreviewError] = useState(false);
  const readOnly = ctx.role === 'bendahara';
  useEffect(() => {
    const next = withPortalContent(structuredClone(ctx.data!.config));
    const content = normalizePortalContent(next.content);
    setForm(next);
    setYoutubeText(serializeYoutubeVideos(content.youtubeVideos));
    setServicesText(serializeServices(content.services));
    setLostItemsText(serializeLostItems(content.lostItems));
    setDonationItemsText(serializeDonationItems(content.donationItems));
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
    if (form.location.latitude < -90 || form.location.latitude > 90) return ctx.fail(new Error('Latitude harus antara -90 dan 90.'));
    if (form.location.longitude < -180 || form.location.longitude > 180) return ctx.fail(new Error('Longitude harus antara -180 dan 180.'));
    if (!validUrl(form.profile.mapsUrl)) return ctx.fail(new Error('Link Google Maps tidak valid. Gunakan alamat diawali http:// atau https://.'));
    if (!validImageSource(form.profile.photoUrl, IMAGE_LIMITS.hero)
      || !validImageSource(form.profile.logoUrl, IMAGE_LIMITS.logo)
      || !validImageSource(form.finance.qrisImageUrl, IMAGE_LIMITS.qris)) {
      return ctx.fail(new Error('Ada gambar yang tidak valid atau terlalu besar. Upload ulang dari HP atau gunakan URL gambar https://.'));
    }
    let nextForm: MosqueConfig;
    try {
      const content = normalizePortalContent(form.content);
      checkLength('Pengumuman portal', content.announcement, 500);
      checkLength('Hadis Arab', content.hadith.arabic, 1000);
      checkLength('Terjemahan hadis', content.hadith.text, 1000);
      checkLength('Sumber hadis', content.hadith.source, 160);
      const hadithParts = [content.hadith.arabic, content.hadith.text, content.hadith.source].filter((v) => v.trim()).length;
      if (hadithParts > 0 && hadithParts < 3) throw new Error('Hadis harian isi lengkap: teks Arab, terjemahan, dan sumber; atau kosongkan semuanya.');
      checkLength('Judul target renovasi', content.renovation.title, 180);
      if (!Number.isInteger(content.renovation.current) || !Number.isInteger(content.renovation.target)
        || content.renovation.current < 0 || content.renovation.target < 0
        || content.renovation.current > 100000000000 || content.renovation.target > 100000000000) {
        throw new Error('Target renovasi: terkumpul dan target harus bilangan bulat 0 atau lebih.');
      }
      nextForm = {
        ...form,
        mosqueId: MOSQUE_ID,
        content: {
          announcement: content.announcement.trim(),
          hadith: {
            arabic: content.hadith.arabic.trim(),
            text: content.hadith.text.trim(),
            source: content.hadith.source.trim(),
          },
          youtubeVideos: parseYoutubeVideos(youtubeText),
          services: parseServices(servicesText),
          lostItems: parseLostItems(lostItemsText),
          donationItems: parseDonationItems(donationItemsText),
          renovation: {
            title: content.renovation.title.trim(),
            current: content.renovation.current,
            target: content.renovation.target,
          },
          ambulancePhone: cleanPhone(content.ambulancePhone),
        },
      };
    } catch (err) { return ctx.fail(err); }
    setBusy(true);
    try { await ctx.saveConfig(nextForm); }
    catch (err) { ctx.fail(err); } finally { setBusy(false); }
  };

  return (
    <form className="page" onSubmit={submit}>
      {readOnly && <div className="notice"><Info size={16} /> Peran bendahara dapat membaca pengaturan. Perubahan identitas dilakukan admin/humas.</div>}
      <fieldset disabled={readOnly || busy} className="fieldset">
        <section className="card">
          <h3>Profil masjid</h3>
          <div className="form-grid">
            <label>Nama masjid<input value={form.profile.name} onChange={(e) => set('profile.name', e.target.value)} required /></label>
            <label>Tagline<input value={form.profile.tagline} onChange={(e) => set('profile.tagline', e.target.value)} /></label>
            <label className="wide">Alamat<input value={form.profile.address} onChange={(e) => set('profile.address', e.target.value)} /></label>
            <label>Kota/kabupaten<input value={form.profile.city} onChange={(e) => set('profile.city', e.target.value)} /></label>
            <label>Provinsi<input value={form.profile.province} onChange={(e) => set('profile.province', e.target.value)} /></label>
            <label>WhatsApp humas<input value={form.profile.whatsappHumas} onChange={(e) => set('profile.whatsappHumas', e.target.value)} placeholder="62812…" /></label>
            <label>Link Google Maps<input value={form.profile.mapsUrl} onChange={(e) => set('profile.mapsUrl', e.target.value)} placeholder="https://maps.google.com/…" /></label>
            <div className="wide hero-setting">
              <div className="row-between">
                <div>
                  <strong>Foto Hero Masjid</strong>
                  <p className="muted small">Foto utama yang tampil besar di beranda portal jamaah. Upload langsung dari HP atau tempel URL gambar.</p>
                </div>
                {form.profile.photoUrl && <button type="button" className="btn ghost small danger-text" onClick={() => { set('profile.photoUrl', ''); setHeroPreviewError(false); }}><Trash2 size={15} /> Hapus foto</button>}
              </div>
              <div className="hero-preview">
                {form.profile.photoUrl && validImageSource(form.profile.photoUrl, IMAGE_LIMITS.hero) && !heroPreviewError
                  ? <img src={form.profile.photoUrl} alt="Pratinjau foto hero masjid" onError={() => setHeroPreviewError(true)} />
                  : <div className="hero-preview-empty"><ImageIcon size={34} /><span>{form.profile.photoUrl ? 'Gambar belum bisa dimuat. Upload ulang atau periksa URL-nya.' : 'Belum ada foto hero'}</span></div>}
                <div className="hero-preview-overlay">
                  <span>Portal Jamaah</span>
                  <strong>{form.profile.name || 'Nama Masjid'}</strong>
                  <small>{form.profile.tagline || 'Foto hero tampil di sini'}</small>
                </div>
              </div>
              <div className="row-actions">
                <ImageUploadButton
                  label="Upload foto dari HP"
                  options={{ maxWidth: 1280, maxHeight: 720, maxLength: IMAGE_LIMITS.hero }}
                  onChange={(dataUrl) => { set('profile.photoUrl', dataUrl); setHeroPreviewError(false); }}
                  onError={ctx.fail}
                />
                {isUploadedImage(form.profile.photoUrl) && <span className="pill on">Foto dari HP terpasang</span>}
              </div>
              <label>Atau URL Foto Hero Masjid
                <input type="url" inputMode="url" value={isUploadedImage(form.profile.photoUrl) ? '' : form.profile.photoUrl} onChange={(e) => { set('profile.photoUrl', e.target.value); setHeroPreviewError(false); }} placeholder={isUploadedImage(form.profile.photoUrl) ? 'Foto dari HP sudah terpasang' : 'https://…/foto-masjid.jpg'} />
              </label>
              <p className="muted small">Foto dari HP otomatis dikompres. Disarankan foto landscape/mendatar; bagian tengah foto tetap terlihat saat dipotong di HP dan TV. Jangan lupa tekan Simpan pengaturan.</p>
            </div>
            <div className="wide logo-setting">
              <div className="logo-preview">
                {form.profile.logoUrl && validImageSource(form.profile.logoUrl, IMAGE_LIMITS.logo) && !logoPreviewError
                  ? <img src={form.profile.logoUrl} alt="Pratinjau logo masjid" onError={() => setLogoPreviewError(true)} />
                  : <img src="/icon.svg" alt="" />}
              </div>
              <div className="row-actions">
                <ImageUploadButton
                  label="Upload logo dari HP"
                  options={{ maxWidth: 512, maxHeight: 512, maxLength: IMAGE_LIMITS.logo, preserveAlpha: true }}
                  onChange={(dataUrl) => { set('profile.logoUrl', dataUrl); setLogoPreviewError(false); }}
                  onError={ctx.fail}
                />
                {isUploadedImage(form.profile.logoUrl) && <span className="pill on">Logo dari HP terpasang</span>}
              </div>
              <label>Atau URL logo masjid
                <input type="url" inputMode="url" value={isUploadedImage(form.profile.logoUrl) ? '' : form.profile.logoUrl} onChange={(e) => { set('profile.logoUrl', e.target.value); setLogoPreviewError(false); }} placeholder={isUploadedImage(form.profile.logoUrl) ? 'Logo dari HP sudah terpasang' : 'https://…/logo-masjid.png'} />
              </label>
              {form.profile.logoUrl && <button type="button" className="btn ghost small danger-text" onClick={() => { set('profile.logoUrl', ''); setLogoPreviewError(false); }}><Trash2 size={15} /> Hapus logo</button>}
            </div>
            <label className="wide">Sejarah singkat<textarea rows={3} value={form.profile.history} onChange={(e) => set('profile.history', e.target.value)} /></label>
            <label className="check wide"><input type="checkbox" checked={form.isExampleData} onChange={(e) => set('isExampleData', e.target.checked)} /> Masih data contoh (hilangkan centang setelah data asli lengkap)</label>
          </div>
        </section>

        <section className="card">
          <h3>Lokasi & jadwal shalat</h3>
          <div className="form-grid">
            <label>Latitude<input type="number" step="any" value={form.location.latitude} onChange={(e) => set('location.latitude', num(e.target.value))} /></label>
            <label>Longitude<input type="number" step="any" value={form.location.longitude} onChange={(e) => set('location.longitude', num(e.target.value))} /></label>
            <label>Zona waktu<select value={form.location.timezone} onChange={(e) => set('location.timezone', e.target.value)}>
              <option value="Asia/Jakarta">Asia/Jakarta (WIB)</option><option value="Asia/Makassar">Asia/Makassar (WITA)</option><option value="Asia/Jayapura">Asia/Jayapura (WIT)</option>
            </select></label>
            <label>Kode kota jadwal (opsional)<input value={form.location.prayerCityId ?? ''} onChange={(e) => set('location.prayerCityId', e.target.value || null)} /></label>
            <label>Metode hitung<input value={form.prayer.calculationMethod} onChange={(e) => set('prayer.calculationMethod', e.target.value)} /></label>
            <label>Koreksi Hijriah (hari)<input type="number" min={-2} max={2} value={form.prayer.hijriAdjustmentDays} onChange={(e) => set('prayer.hijriAdjustmentDays', num(e.target.value))} /></label>
            <label>Layar tenang shalat (menit)<input type="number" min={0} max={60} value={form.prayer.quietScreenMinutes} onChange={(e) => set('prayer.quietScreenMinutes', num(e.target.value))} /></label>
          </div>
          <h4>Koreksi menit per waktu (ihtiyath)</h4>
          <div className="form-grid compact">
            {Object.keys(PRAYER_LABELS).map((k) => (
              <label key={k}>{PRAYER_LABELS[k]}<input type="number" min={-30} max={30} value={form.prayer.offsetsMinutes[k] ?? 0} onChange={(e) => set(`prayer.offsetsMinutes.${k}`, num(e.target.value))} /></label>
            ))}
          </div>
          <h4>Durasi iqamah (menit)</h4>
          <div className="form-grid compact">
            {['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'].map((k) => (
              <label key={k}>{PRAYER_LABELS[k]}<input type="number" min={0} max={60} value={form.prayer.iqamahMinutes[k] ?? 0} onChange={(e) => set(`prayer.iqamahMinutes.${k}`, num(e.target.value))} /></label>
            ))}
          </div>
        </section>

        <section className="card">
          <h3>Keuangan & infaq</h3>
          <div className="form-grid">
            {form.finance.funds.map((f, i) => (
              <label key={f.id}>Saldo awal {f.name} (Rp)<input type="number" min={0} value={f.openingBalance} onChange={(e) => {
                const funds = structuredClone(form.finance.funds); funds[i].openingBalance = num(e.target.value); set('finance.funds', funds);
              }} /></label>
            ))}
            <div className="wide logo-setting">
              <div className="logo-preview">
                {form.finance.qrisImageUrl && validImageSource(form.finance.qrisImageUrl, IMAGE_LIMITS.qris) && !qrisPreviewError
                  ? <img src={form.finance.qrisImageUrl} alt="Pratinjau QRIS masjid" onError={() => setQrisPreviewError(true)} />
                  : <QrCode size={42} aria-hidden="true" />}
              </div>
              <div className="row-actions">
                <ImageUploadButton
                  label="Upload QRIS dari HP"
                  options={{ maxWidth: 1000, maxHeight: 1000, maxLength: IMAGE_LIMITS.qris, preserveAlpha: true }}
                  onChange={(dataUrl) => { set('finance.qrisImageUrl', dataUrl); setQrisPreviewError(false); }}
                  onError={ctx.fail}
                />
                {isUploadedImage(form.finance.qrisImageUrl) && <span className="pill on">QRIS dari HP terpasang</span>}
                {form.finance.qrisImageUrl && <button type="button" className="btn ghost small danger-text" onClick={() => { set('finance.qrisImageUrl', ''); setQrisPreviewError(false); }}><Trash2 size={15} /> Hapus QRIS</button>}
              </div>
              <label>Atau URL gambar QRIS
                <input type="url" inputMode="url" value={isUploadedImage(form.finance.qrisImageUrl) ? '' : form.finance.qrisImageUrl} onChange={(e) => { set('finance.qrisImageUrl', e.target.value); setQrisPreviewError(false); }} placeholder={isUploadedImage(form.finance.qrisImageUrl) ? 'QRIS dari HP sudah terpasang' : 'https://…/qris-masjid.png'} />
              </label>
              <p className="muted small">Gunakan gambar QRIS resmi yang tajam dan tidak terpotong. Periksa nama merchant sebelum simpan.</p>
            </div>
            <label>Nama merchant QRIS<input value={form.finance.qrisMerchantName} onChange={(e) => set('finance.qrisMerchantName', e.target.value)} /></label>
          </div>
          <h4>Rekening bank</h4>
          {form.finance.bankAccounts.map((a, i) => (
            <div className="inline-row" key={a.id}>
              <input placeholder="Bank" value={a.bank} onChange={(e) => { const v = structuredClone(form.finance.bankAccounts); v[i].bank = e.target.value; set('finance.bankAccounts', v); }} />
              <input placeholder="Nomor rekening" value={a.accountNumber} onChange={(e) => { const v = structuredClone(form.finance.bankAccounts); v[i].accountNumber = e.target.value; set('finance.bankAccounts', v); }} />
              <input placeholder="Nama pemilik" value={a.accountName} onChange={(e) => { const v = structuredClone(form.finance.bankAccounts); v[i].accountName = e.target.value; set('finance.bankAccounts', v); }} />
              <button type="button" className="icon-btn danger" aria-label="Hapus rekening" onClick={() => set('finance.bankAccounts', form.finance.bankAccounts.filter((x) => x.id !== a.id))}><Trash2 size={17} /></button>
            </div>
          ))}
          <button type="button" className="btn ghost" onClick={() => set('finance.bankAccounts', [...form.finance.bankAccounts, { id: uid(), bank: '', accountNumber: '', accountName: '' }])}><Plus size={16} /> Tambah rekening</button>
          <p className="muted small">Pastikan rekening dan QRIS benar-benar atas nama masjid/DKM sebelum ditampilkan ke jamaah.</p>
        </section>

        <section className="card">
          <h3>Struktur DKM & fasilitas</h3>
          {form.boardMembers.map((m, i) => (
            <div className="inline-row" key={m.id}>
              <input placeholder="Nama" value={m.name} onChange={(e) => { const v = structuredClone(form.boardMembers); v[i].name = e.target.value; set('boardMembers', v); }} />
              <input placeholder="Jabatan" value={m.role} onChange={(e) => { const v = structuredClone(form.boardMembers); v[i].role = e.target.value; set('boardMembers', v); }} />
              <button type="button" className="icon-btn danger" aria-label="Hapus pengurus" onClick={() => set('boardMembers', form.boardMembers.filter((x) => x.id !== m.id))}><Trash2 size={17} /></button>
            </div>
          ))}
          <button type="button" className="btn ghost" onClick={() => set('boardMembers', [...form.boardMembers, { id: uid(), name: '', role: '' }])}><Plus size={16} /> Tambah pengurus</button>
          <label className="block-label">Fasilitas (satu per baris)
            <textarea rows={4} value={form.facilities.join('\n')} onChange={(e) => set('facilities', e.target.value.split('\n').map((s) => s.trim()).filter(Boolean))} />
          </label>
        </section>

        <section className="card">
          <h3>Konten Portal Jamaah</h3>
          <p className="muted small">Isi bagian ini untuk memperbarui portal jamaah. Kosongkan bila belum ada; portal menyembunyikan bagian kosong. Sakelar fitur di bawah mengatur tampil/sembunyi, tetapi tidak menghalangi penyimpanan isi.</p>
          <div className="form-grid">
            <label className="wide">Pengumuman portal
              <textarea rows={2} maxLength={500} value={content.announcement} onChange={(e) => set('content.announcement', e.target.value)} placeholder="Contoh: Kerja bakti Ahad pukul 06.30, sarapan bersama setelahnya" />
            </label>
            <label className="wide">Hadis harian — teks Arab
              <textarea rows={2} dir="rtl" lang="ar" value={content.hadith.arabic} onChange={(e) => set('content.hadith.arabic', e.target.value)} placeholder="Tulis teks Arab hadis" />
            </label>
            <label className="wide">Hadis harian — terjemahan
              <textarea rows={2} value={content.hadith.text} onChange={(e) => set('content.hadith.text', e.target.value)} placeholder="Terjemahan hadis" />
            </label>
            <label>Sumber hadis<input value={content.hadith.source} onChange={(e) => set('content.hadith.source', e.target.value)} placeholder="HR. Bukhari" /></label>
            <label>Nomor ambulans<input inputMode="tel" value={content.ambulancePhone} onChange={(e) => set('content.ambulancePhone', e.target.value)} placeholder="62812… atau 118" /></label>
          </div>

          <h4>Target renovasi</h4>
          <div className="form-grid">
            <label className="wide">Judul target<input value={content.renovation.title} onChange={(e) => set('content.renovation.title', e.target.value)} placeholder="Peremajaan AC & karpet ruang utama" /></label>
            <label>Terkumpul (Rp)<input type="number" min={0} step={1} value={content.renovation.current} onChange={(e) => set('content.renovation.current', num(e.target.value))} /></label>
            <label>Target (Rp)<input type="number" min={0} step={1} value={content.renovation.target} onChange={(e) => set('content.renovation.target', num(e.target.value))} /></label>
          </div>

          <label className="block-label pipe-editor">Video YouTube (satu video per baris)
            <textarea rows={5} value={youtubeText} onChange={(e) => setYoutubeText(e.target.value)} placeholder={'Judul kajian | Nama pemateri | 42 menit | https://youtube.com/watch?v=… | full\nJudul Shorts | Nama pemateri | 58 detik | https://youtube.com/shorts/… | shorts'} />
          </label>
          <p className="muted small editor-help">Format: Judul | Pemateri | Durasi | URL | full atau shorts. Maksimal 20 video.</p>

          <label className="block-label pipe-editor">Layanan jamaah (satu layanan per baris)
            <textarea rows={5} value={servicesText} onChange={(e) => setServicesText(e.target.value)} placeholder={'🚑 | Ambulans | Layanan antar jamaah & warga | https://…\n📖 | TPA / TPQ | Senin–Jumat pukul 16.00'} />
          </label>
          <p className="muted small editor-help">Format: Ikon | Judul | Deskripsi | URL (URL boleh kosong). Maksimal 30 layanan.</p>

          <label className="block-label pipe-editor">Barang tertinggal (satu barang per baris)
            <textarea rows={4} value={lostItemsText} onChange={(e) => setLostItemsText(e.target.value)} placeholder={'Kunci motor | Gantungan hitam, ditemukan di serambi depan | 2026-12-20'} />
          </label>
          <p className="muted small editor-help">Format: Nama barang | Detail/lokasi ditemukan | Tanggal YYYY-MM-DD. Maksimal 30 barang.</p>

          <label className="block-label pipe-editor">Kebutuhan donasi barang (satu kebutuhan per baris)
            <textarea rows={4} value={donationItemsText} onChange={(e) => setDonationItemsText(e.target.value)} placeholder={'Air mineral dus | 6 dus\nMushaf Al-Qur’an tajwid | 15 eksemplar'} />
          </label>
          <p className="muted small editor-help">Format: Nama kebutuhan | Jumlah. Maksimal 30 kebutuhan.</p>
        </section>

        <section className="card">
          <h3>TV & fitur aktif</h3>
          <div className="form-grid">
            <label className="wide">Running text TV<textarea rows={2} value={form.tv.runningText} onChange={(e) => set('tv.runningText', e.target.value)} /></label>
            <label>Durasi poster (detik)<input type="number" min={3} max={60} value={form.tv.posterDurationSeconds} onChange={(e) => set('tv.posterDurationSeconds', num(e.target.value))} /></label>
            <label className="check"><input type="checkbox" checked={form.tv.showCashBalance} onChange={(e) => set('tv.showCashBalance', e.target.checked)} /> Tampilkan saldo kas di TV</label>
            <label className="check"><input type="checkbox" checked={form.tv.showQrPortal} onChange={(e) => set('tv.showQrPortal', e.target.checked)} /> Tampilkan QR portal di TV</label>
          </div>
          <div className="feature-grid">
            {Object.entries(FEATURE_LABELS).map(([key, label]) => (
              <label className="check" key={key}><input type="checkbox" checked={Boolean(form.features[key])} onChange={(e) => set(`features.${key}`, e.target.checked)} /> {label}</label>
            ))}
          </div>
        </section>
      </fieldset>
      {!readOnly && <div className="sticky-actions"><button className="btn primary" disabled={busy}><Save size={17} /> {busy ? 'Menyimpan…' : 'Simpan pengaturan'}</button></div>}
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
    if (!validImageSource(form.imageUrl, IMAGE_LIMITS.poster) || !validUrl(form.linkUrl)) return ctx.fail(new Error('Gambar poster tidak valid/terlalu besar atau link tujuan tidak valid.'));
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
      {ctx.role === 'remaja' && <div className="notice"><Info size={16} /> Peran remaja membuat draft poster. Poster tampil setelah diaktifkan humas/admin.</div>}
      <section className="card">
        <h3>{editing ? 'Ubah poster' : 'Poster baru'}</h3>
        <form className="form-grid" onSubmit={submit}>
          <label>Judul<input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
          <label>Subjudul<input value={form.subtitle} onChange={(e) => setForm({ ...form, subtitle: e.target.value })} /></label>
          <div className="wide hero-setting">
            <div className="hero-preview">
              {form.imageUrl && validImageSource(form.imageUrl, IMAGE_LIMITS.poster)
                ? <img src={form.imageUrl} alt="Pratinjau poster" />
                : <div className="hero-preview-empty"><ImageIcon size={34} /><span>Belum ada gambar poster</span></div>}
            </div>
            <div className="row-actions">
              <ImageUploadButton
                label="Upload poster dari HP"
                options={{ maxWidth: 1280, maxHeight: 720, maxLength: IMAGE_LIMITS.poster }}
                onChange={(dataUrl) => setForm((current) => ({ ...current, imageUrl: dataUrl }))}
                onError={ctx.fail}
              />
              {isUploadedImage(form.imageUrl) && <span className="pill on">Poster dari HP terpasang</span>}
              {form.imageUrl && <button type="button" className="btn ghost small danger-text" onClick={() => setForm({ ...form, imageUrl: '' })}><Trash2 size={15} /> Hapus gambar</button>}
            </div>
            <label>Atau URL gambar poster
              <input type="url" inputMode="url" value={isUploadedImage(form.imageUrl) ? '' : form.imageUrl} onChange={(e) => setForm({ ...form, imageUrl: e.target.value })} placeholder={isUploadedImage(form.imageUrl) ? 'Poster dari HP sudah terpasang' : 'https://…/poster.jpg'} />
            </label>
            <p className="muted small">Poster dari HP otomatis dikompres. Foto landscape/mendatar paling pas untuk portal dan TV.</p>
          </div>
          <label>Link tujuan<input value={form.linkUrl} onChange={(e) => setForm({ ...form, linkUrl: e.target.value })} placeholder="https://…" /></label>
          <label>Mulai tampil<input type="date" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} /></label>
          <label>Berhenti tampil<input type="date" value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} /></label>
          <label>Urutan<input type="number" value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) })} /></label>
          <label className="check"><input type="checkbox" disabled={ctx.role === 'remaja'} checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} /> Aktif tampil</label>
          <div className="form-actions">
            <button className="btn primary"><Save size={16} /> {editing ? 'Simpan perubahan' : 'Tambah poster'}</button>
            {editing && <button type="button" className="btn ghost" onClick={() => setForm(empty)}>Batal</button>}
          </div>
        </form>
      </section>

      <section className="grid cards-2">
        {[...d.banners].sort((a, b) => a.sortOrder - b.sortOrder).map((b) => (
          <article className="card poster-card" key={b.id}>
            {b.imageUrl ? <img src={b.imageUrl} alt="" /> : <div className="poster-placeholder"><ImageIcon size={34} /><span>{b.title}</span></div>}
            <div className="row-between"><strong>{b.title}</strong><span className={`pill ${b.isActive ? 'on' : ''}`}>{b.isActive ? 'Aktif' : 'Draft/nonaktif'}</span></div>
            <p className="muted">{b.subtitle || '-'}<br />Urutan {b.sortOrder} · {fmtDate(b.startsAt)} s.d. {b.endsAt ? fmtDate(b.endsAt) : 'tanpa batas'}</p>
            <div className="row-actions">
              <button className="btn ghost small" onClick={() => setForm(b)}><Pencil size={15} /> Ubah</button>
              {ctx.role !== 'remaja' && <button className="btn ghost small" onClick={() => void toggle(b)}>{b.isActive ? 'Nonaktifkan' : 'Aktifkan'}</button>}
              <button className="btn ghost small danger-text" onClick={() => void remove(b)}><Trash2 size={15} /> Hapus</button>
            </div>
          </article>
        ))}
        {d.banners.length === 0 && <article className="card"><p className="muted">Belum ada poster.</p></article>}
      </section>

      <section className="card">
        <h3>Pengaturan layar TV</h3>
        <form className="form-grid" onSubmit={async (e) => {
          e.preventDefault();
          try { await ctx.saveConfig({ ...d.config, tv }); } catch (err) { ctx.fail(err); }
        }}>
          <label className="wide">Running text<textarea rows={2} value={tv.runningText} onChange={(e) => setTv({ ...tv, runningText: e.target.value })} /></label>
          <label>Durasi poster (detik)<input type="number" min={3} max={60} value={tv.posterDurationSeconds} onChange={(e) => setTv({ ...tv, posterDurationSeconds: Number(e.target.value) })} /></label>
          <label className="check"><input type="checkbox" checked={tv.showCashBalance} onChange={(e) => setTv({ ...tv, showCashBalance: e.target.checked })} /> Tampilkan saldo</label>
          <label className="check"><input type="checkbox" checked={tv.showQrPortal} onChange={(e) => setTv({ ...tv, showQrPortal: e.target.checked })} /> Tampilkan QR portal</label>
          <div className="form-actions"><button className="btn primary"><Save size={16} /> Simpan TV</button></div>
        </form>
      </section>
    </div>
  );
}

function JadwalPage({ ctx }: { ctx: Ctx }) {
  const d = ctx.data!;
  const emptyEvent: MosqueEvent = { id: '', mosqueId: MOSQUE_ID, title: '', speaker: '', description: '', location: 'Ruang utama', startsAt: `${todayIso()}T18:30`, endsAt: `${todayIso()}T20:00`, recurrence: 'none', category: 'kajian', isActive: ctx.role !== 'remaja' };
  const [ev, setEv] = useState<MosqueEvent>(emptyEvent);
  const emptyOfficer: FridayOfficer = { id: '', mosqueId: MOSQUE_ID, date: todayIso(), khatib: '', imam: '', muadzin: '', bilal: '', notes: '' };
  const [off, setOff] = useState<FridayOfficer>(emptyOfficer);

  const submitEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ev.endsAt && ev.endsAt < ev.startsAt) return ctx.fail(new Error('Waktu selesai tidak boleh sebelum mulai.'));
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
      {ctx.role === 'remaja' && <div className="notice"><Info size={16} /> Agenda dari remaja tersimpan sebagai draft sampai diaktifkan humas/admin.</div>}
      <section className="card">
        <h3>{ev.id ? 'Ubah kajian/agenda' : 'Kajian/agenda baru'}</h3>
        <form className="form-grid" onSubmit={submitEvent}>
          <label>Judul<input required value={ev.title} onChange={(e) => setEv({ ...ev, title: e.target.value })} /></label>
          <label>Pemateri<input value={ev.speaker} onChange={(e) => setEv({ ...ev, speaker: e.target.value })} /></label>
          <label>Mulai<input type="datetime-local" required value={ev.startsAt} onChange={(e) => setEv({ ...ev, startsAt: e.target.value })} /></label>
          <label>Selesai<input type="datetime-local" value={ev.endsAt} onChange={(e) => setEv({ ...ev, endsAt: e.target.value })} /></label>
          <label>Lokasi<input value={ev.location} onChange={(e) => setEv({ ...ev, location: e.target.value })} /></label>
          <label>Kategori<select value={ev.category} onChange={(e) => setEv({ ...ev, category: e.target.value as MosqueEvent['category'] })}>
            <option value="kajian">Kajian</option><option value="agenda">Agenda</option><option value="ramadan">Ramadan</option><option value="lainnya">Lainnya</option></select></label>
          <label>Pengulangan<select value={ev.recurrence} onChange={(e) => setEv({ ...ev, recurrence: e.target.value as MosqueEvent['recurrence'] })}>
            <option value="none">Sekali</option><option value="weekly">Mingguan</option><option value="monthly">Bulanan</option></select></label>
          <label className="check"><input type="checkbox" disabled={ctx.role === 'remaja'} checked={ev.isActive} onChange={(e) => setEv({ ...ev, isActive: e.target.checked })} /> Aktif tampil</label>
          <label className="wide">Deskripsi<textarea rows={2} value={ev.description} onChange={(e) => setEv({ ...ev, description: e.target.value })} /></label>
          <div className="form-actions"><button className="btn primary"><Save size={16} /> Simpan agenda</button>{ev.id && <button type="button" className="btn ghost" onClick={() => setEv(emptyEvent)}>Batal</button>}</div>
        </form>
      </section>

      <section className="card">
        <h3>Daftar kajian/agenda</h3>
        <div className="list">
          {[...d.events].sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map((e) => (
            <div className="list-item" key={e.id}>
              <div><strong>{e.title}</strong><span className={`pill ${e.isActive ? 'on' : ''}`}>{e.isActive ? 'Aktif' : 'Draft'}</span>
                <p className="muted">{fmtDate(e.startsAt)} · {e.speaker || '-'} · {e.location} · {e.recurrence}</p></div>
              <div className="row-actions">
                <button className="btn ghost small" onClick={() => setEv(e)}><Pencil size={15} /></button>
                {ctx.role !== 'remaja' && <button className="btn ghost small" onClick={async () => {
                  const item = { ...e, isActive: !e.isActive };
                  try { await ctx.saveItem('events', item, false, `Agenda “${e.title}”`); ctx.setData((p) => p ? { ...p, events: p.events.map((x) => x.id === e.id ? item : x) } : p); } catch (err) { ctx.fail(err); }
                }}>{e.isActive ? 'Nonaktifkan' : 'Aktifkan'}</button>}
                <button className="btn ghost small danger-text" onClick={async () => {
                  try { if (await ctx.deleteItem('events', e.id, `agenda “${e.title}”`)) ctx.setData((p) => p ? { ...p, events: p.events.filter((x) => x.id !== e.id) } : p); } catch (err) { ctx.fail(err); }
                }}><Trash2 size={15} /></button>
              </div>
            </div>
          ))}
          {d.events.length === 0 && <p className="muted">Belum ada agenda.</p>}
        </div>
      </section>

      <section className="card">
        <h3>{off.id ? 'Ubah petugas Jumat' : 'Petugas Jumat baru'}</h3>
        <form className="form-grid" onSubmit={submitOfficer}>
          <label>Tanggal Jumat<input type="date" required value={off.date} onChange={(e) => setOff({ ...off, date: e.target.value })} /></label>
          <label>Khatib<input value={off.khatib} onChange={(e) => setOff({ ...off, khatib: e.target.value })} /></label>
          <label>Imam<input value={off.imam} onChange={(e) => setOff({ ...off, imam: e.target.value })} /></label>
          <label>Muadzin<input value={off.muadzin} onChange={(e) => setOff({ ...off, muadzin: e.target.value })} /></label>
          <label>Bilal<input value={off.bilal} onChange={(e) => setOff({ ...off, bilal: e.target.value })} /></label>
          <label>Catatan<input value={off.notes} onChange={(e) => setOff({ ...off, notes: e.target.value })} /></label>
          <div className="form-actions"><button className="btn primary"><Save size={16} /> Simpan petugas</button>{off.id && <button type="button" className="btn ghost" onClick={() => setOff(emptyOfficer)}>Batal</button>}</div>
        </form>
        <div className="list">
          {[...d.officers].sort((a, b) => a.date.localeCompare(b.date)).map((o) => (
            <div className="list-item" key={o.id}>
              <div><strong>{fmtDate(o.date)}</strong><p className="muted">Khatib {o.khatib || '-'} · Imam {o.imam || '-'} · Muadzin {o.muadzin || '-'} · Bilal {o.bilal || '-'}{o.notes ? ` · ${o.notes}` : ''}</p></div>
              <div className="row-actions">
                <button className="btn ghost small" onClick={() => setOff(o)}><Pencil size={15} /></button>
                <button className="btn ghost small danger-text" onClick={async () => {
                  try { if (await ctx.deleteItem('friday_officers', o.id, `petugas Jumat ${o.date}`)) ctx.setData((p) => p ? { ...p, officers: p.officers.filter((x) => x.id !== o.id) } : p); } catch (err) { ctx.fail(err); }
                }}><Trash2 size={15} /></button>
              </div>
            </div>
          ))}
          {d.officers.length === 0 && <p className="muted">Belum ada petugas Jumat.</p>}
        </div>
      </section>
    </div>
  );
}

function KasPage({ ctx }: { ctx: Ctx }) {
  const d = ctx.data!;
  const summary = useMemo(() => computeSummary(d.config, d.transactions, d.pending), [d]);
  const emptyTx: Transaction = { id: '', mosqueId: MOSQUE_ID, type: 'income', fundId: 'operasional', amount: 0, category: '', description: '', date: todayIso(), method: 'cash', source: 'manual', status: 'posted' };
  const [form, setForm] = useState<Transaction>(emptyTx);
  const [filterFund, setFilterFund] = useState('all');
  const [busyId, setBusyId] = useState('');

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
    if (form.proofUrl && !validUrl(form.proofUrl)) return ctx.fail(new Error('URL bukti tidak valid.'));
    const item: Transaction = { ...form, id: uid(), amount: Math.round(form.amount), status: 'posted', source: 'manual' };
    const nextTxs = [item, ...d.transactions];
    try {
      if (ctx.demo) { applyLocal(nextTxs, d.pending); ctx.pushAuditLocal('create', 'transactions', item.id, item.description); ctx.notify('Transaksi tercatat (demo).'); }
      else {
        if (!db) throw new Error('Firestore belum siap.');
        const batch = writeBatch(db);
        const { id: _id, ...payload } = item;
        batch.set(doc(db, `mosques/${MOSQUE_ID}/transactions`, item.id), { ...payload, mosqueId: MOSQUE_ID, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: ctx.actorUid });
        batch.set(doc(db, `mosques/${MOSQUE_ID}/public_transactions`, item.id), { ...publicTx(item), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
        await writeSummaryAndAudit(batch, nextTxs, d.pending, 'create', item.id, `${item.type} ${rupiah(item.amount)} — ${item.description}`);
        await batch.commit();
        applyLocal(nextTxs, d.pending); ctx.notify('Transaksi tercatat dan ringkasan kas diperbarui.');
      }
      setForm(emptyTx);
    } catch (err) { ctx.fail(err); }
  };

  const voidTx = async (t: Transaction) => {
    const reason = window.prompt(`Alasan membatalkan transaksi “${t.description}” (${rupiah(t.amount)})? Transaksi tidak dihapus, hanya ditandai void.`);
    if (!reason?.trim()) return;
    const voided = { ...t, status: 'void' as const, voidReason: reason.trim() };
    const nextTxs = d.transactions.map((x) => x.id === t.id ? voided : x);
    try {
      if (ctx.demo) { applyLocal(nextTxs, d.pending); ctx.pushAuditLocal('void', 'transactions', t.id, reason); ctx.notify('Transaksi di-void (demo).'); return; }
      if (!db) throw new Error('Firestore belum siap.');
      const batch = writeBatch(db);
      batch.update(doc(db, `mosques/${MOSQUE_ID}/transactions`, t.id), { status: 'void', voidReason: reason.trim(), updatedAt: serverTimestamp() });
      batch.set(doc(db, `mosques/${MOSQUE_ID}/public_transactions`, t.id), { ...publicTx(voided), updatedAt: serverTimestamp() }, { merge: true });
      await writeSummaryAndAudit(batch, nextTxs, d.pending, 'void', t.id, reason.trim());
      await batch.commit();
      applyLocal(nextTxs, d.pending); ctx.notify('Transaksi di-void, saldo diperbarui.');
    } catch (err) { ctx.fail(err); }
  };

  const approve = async (p: PendingInfaq) => {
    if (p.status !== 'pending') return;
    if (!window.confirm(`Setujui infaq ${rupiah(p.amount)} dari ${p.donorName || 'donatur'} ke pos ${p.fundId}?`)) return;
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
        ctx.notify(already ? 'Infaq sudah pernah disetujui, tidak didobel (demo).' : 'Infaq disetujui dan masuk kas (demo).');
        return;
      }
      if (!db) throw new Error('Firestore belum siap.');
      const s = computeSummary(d.config, nextTxs, nextPending);
      await runTransaction(db, async (trx) => {
        const pendingRef = doc(db!, `mosques/${MOSQUE_ID}/pending_infaq`, p.id);
        const txRef = doc(db!, `mosques/${MOSQUE_ID}/transactions`, txId);
        const [pendingSnap, txSnap] = await Promise.all([trx.get(pendingRef), trx.get(txRef)]);
        if (!pendingSnap.exists()) throw new Error('Data infaq tidak ditemukan.');
        const current = pendingSnap.data() as PendingInfaq;
        if (current.status === 'approved' && txSnap.exists()) return; // idempoten: sudah beres
        if (current.status === 'rejected') throw new Error('Infaq ini sudah ditolak sebelumnya.');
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
      ctx.notify('Infaq disetujui secara idempoten dan masuk kas.');
    } catch (err) { ctx.fail(err); } finally { setBusyId(''); }
  };

  const reject = async (p: PendingInfaq) => {
    const reason = window.prompt(`Alasan menolak infaq ${rupiah(p.amount)} dari ${p.donorName || 'donatur'}?`);
    if (!reason?.trim()) return;
    const nextPending = d.pending.map((x) => x.id === p.id ? { ...x, status: 'rejected' as const, rejectionReason: reason.trim(), reviewedBy: ctx.actorUid } : x);
    try {
      if (ctx.demo) { applyLocal(d.transactions, nextPending); ctx.pushAuditLocal('reject_infaq', 'pending_infaq', p.id, reason); ctx.notify('Infaq ditolak (demo).'); return; }
      if (!db) throw new Error('Firestore belum siap.');
      const batch = writeBatch(db);
      batch.update(doc(db, `mosques/${MOSQUE_ID}/pending_infaq`, p.id), { status: 'rejected', rejectionReason: reason.trim(), reviewedBy: ctx.actorUid, reviewedAt: serverTimestamp(), updatedAt: serverTimestamp() });
      batch.set(doc(db, `mosques/${MOSQUE_ID}/meta/dashboard_summary`), { ...computeSummary(d.config, d.transactions, nextPending), updatedAt: serverTimestamp() });
      batch.set(doc(collection(db, `mosques/${MOSQUE_ID}/audit_logs`)), { ...ctx.auditPayload('reject_infaq', 'pending_infaq', p.id, reason.trim()), createdAt: serverTimestamp() });
      await batch.commit();
      applyLocal(d.transactions, nextPending); ctx.notify('Infaq ditolak dengan alasan tercatat.');
    } catch (err) { ctx.fail(err); }
  };

  const exportCsv = () => {
    const rows = [['tanggal', 'jenis', 'pos', 'kategori', 'keterangan', 'metode', 'sumber', 'status', 'nominal'],
      ...d.transactions.map((t) => [t.date, t.type, t.fundId, t.category, t.description, t.method, t.source, t.status, String(t.amount)])];
    const csv = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    download(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }), `transaksi-kas-${todayIso()}.csv`);
    ctx.notify('CSV transaksi diunduh.');
  };

  const shown = d.transactions.filter((t) => filterFund === 'all' || t.fundId === filterFund)
    .sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div className="page">
      <section className="grid cards-3">
        {d.config.finance.funds.map((f) => (
          <article className="card stat" key={f.id}><span>Pos {f.name}</span><strong>{rupiah(summary.balances[f.id] || 0)}</strong></article>
        ))}
      </section>

      <section className="card">
        <div className="row-between"><h3>Konfirmasi infaq menunggu verifikasi</h3><span className="pill on">{d.pending.filter((p) => p.status === 'pending').length} pending</span></div>
        <div className="list">
          {d.pending.filter((p) => p.status === 'pending').map((p) => (
            <div className="list-item" key={p.id}>
              <div>
                <strong>{rupiah(p.amount)}</strong> · {p.donorName || 'Tanpa nama'}
                <p className="muted">Pos {p.fundId} · {p.method} · {fmtDate(p.transferDate)}{p.note ? ` · ${p.note}` : ''}</p>
                {p.proofUrl && validUrl(p.proofUrl) && <a href={p.proofUrl} target="_blank" rel="noreferrer">Lihat bukti transfer</a>}
              </div>
              <div className="row-actions">
                <button className="btn primary small" disabled={busyId === p.id} onClick={() => void approve(p)}><Check size={15} /> Setujui</button>
                <button className="btn ghost small danger-text" disabled={busyId === p.id} onClick={() => void reject(p)}><Ban size={15} /> Tolak</button>
              </div>
            </div>
          ))}
          {d.pending.every((p) => p.status !== 'pending') && <p className="muted">Tidak ada infaq yang menunggu verifikasi.</p>}
        </div>
        {d.pending.some((p) => p.status !== 'pending') && (
          <details><summary>Riwayat verifikasi</summary>
            <div className="list">{d.pending.filter((p) => p.status !== 'pending').map((p) => (
              <div className="list-item" key={p.id}><div><strong>{rupiah(p.amount)}</strong> · {p.donorName}
                <p className="muted">{p.status === 'approved' ? 'Disetujui' : `Ditolak: ${p.rejectionReason || '-'}`} · pos {p.fundId}</p></div></div>
            ))}</div>
          </details>
        )}
      </section>

      <section className="card">
        <h3>Catat transaksi manual</h3>
        <form className="form-grid" onSubmit={submitTx}>
          <label>Jenis<select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as Transaction['type'] })}>
            <option value="income">Pemasukan</option><option value="expense">Pengeluaran</option></select></label>
          <label>Pos dana<select value={form.fundId} onChange={(e) => setForm({ ...form, fundId: e.target.value as Transaction['fundId'] })}>
            {d.config.finance.funds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
          <label>Nominal (Rp)<input type="number" min={1} required value={form.amount || ''} onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })} /></label>
          <label>Tanggal<input type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
          <label>Kategori<input required value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="Infaq Jumat / listrik / …" /></label>
          <label>Metode<select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value as Transaction['method'] })}>
            <option value="cash">Tunai</option><option value="transfer">Transfer</option><option value="qris">QRIS</option><option value="other">Lainnya</option></select></label>
          <label className="wide">Keterangan<input required value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
          <label>Nama donatur (rahasia, opsional)<input value={form.donorName || ''} onChange={(e) => setForm({ ...form, donorName: e.target.value })} /></label>
          <label>URL bukti/nota (rahasia, opsional)<input value={form.proofUrl || ''} onChange={(e) => setForm({ ...form, proofUrl: e.target.value })} placeholder="https://…" /></label>
          <div className="form-actions"><button className="btn primary"><Plus size={16} /> Catat transaksi</button></div>
        </form>
        <p className="muted small">Versi publik otomatis dibuat tanpa nama donatur dan bukti. Transaksi salah tidak dihapus — gunakan Void beralasan.</p>
      </section>

      <section className="card">
        <div className="row-between">
          <h3>Transaksi asli</h3>
          <div className="row-actions">
            <select value={filterFund} onChange={(e) => setFilterFund(e.target.value)} aria-label="Saring pos dana">
              <option value="all">Semua pos</option>
              {d.config.finance.funds.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
            <button className="btn ghost small" onClick={exportCsv}><Download size={15} /> Export CSV</button>
          </div>
        </div>
        <div className="table-wrap"><table>
          <thead><tr><th>Tanggal</th><th>Keterangan</th><th>Pos</th><th>Metode</th><th>Status</th><th className="right">Nominal</th><th /></tr></thead>
          <tbody>
            {shown.map((t) => (
              <tr key={t.id} className={t.status === 'void' ? 'void-row' : ''}>
                <td>{fmtDate(t.date)}</td>
                <td><strong>{t.description}</strong><br /><small className="muted">{t.category}{t.source === 'infaq' ? ' · dari infaq' : ''}{t.voidReason ? ` · void: ${t.voidReason}` : ''}</small></td>
                <td>{t.fundId}</td><td>{t.method}</td>
                <td><span className={`pill ${t.status === 'posted' ? 'on' : ''}`}>{t.status}</span></td>
                <td className={`right ${t.type === 'income' ? 'income' : 'expense'}`}>{t.type === 'income' ? '+' : '−'}{rupiah(t.amount)}</td>
                <td>{t.status === 'posted' && <button className="btn ghost small danger-text" onClick={() => void voidTx(t)}>Void</button>}</td>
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

function AkunPage({ ctx }: { ctx: Ctx }) {
  const d = ctx.data!;
  const [form, setForm] = useState({ uid: '', email: '', displayName: '', role: 'humas' as Role });
  const fileRef = useRef<HTMLInputElement>(null);

  const saveMembership = async (m: Membership, isNew: boolean) => {
    try {
      if (ctx.demo) {
        ctx.setData((p) => p ? { ...p, memberships: isNew ? [...p.memberships, m] : p.memberships.map((x) => x.id === m.id ? m : x) } : p);
        ctx.pushAuditLocal(isNew ? 'create' : 'update', 'memberships', m.id, `${m.email} ${m.role}`);
        ctx.notify('Membership tersimpan (demo).');
        return;
      }
      if (!db) throw new Error('Firestore belum siap.');
      const batch = writeBatch(db);
      const { id: _id, ...payload } = m;
      batch.set(doc(db, 'memberships', m.id), { ...payload, mosqueId: MOSQUE_ID, updatedAt: serverTimestamp(), ...(isNew ? { createdAt: serverTimestamp() } : {}) }, { merge: true });
      batch.set(doc(collection(db, `mosques/${MOSQUE_ID}/audit_logs`)), { ...ctx.auditPayload(isNew ? 'create' : 'update', 'memberships', m.id, `${m.email} role ${m.role} aktif ${m.isActive}`), createdAt: serverTimestamp() });
      await batch.commit();
      ctx.setData((p) => p ? { ...p, memberships: isNew ? [...p.memberships, m] : p.memberships.map((x) => x.id === m.id ? m : x) } : p);
      ctx.notify('Membership pengurus tersimpan.');
    } catch (err) { ctx.fail(err); }
  };

  const submitInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.uid.trim() || !form.email.includes('@')) return ctx.fail(new Error('UID dan email pengurus wajib benar.'));
    const m: Membership = {
      id: `${form.uid.trim()}_${MOSQUE_ID}`, uid: form.uid.trim(), mosqueId: MOSQUE_ID,
      email: form.email.trim(), displayName: form.displayName.trim() || form.email.trim(),
      role: form.role, isActive: true,
    };
    await saveMembership(m, !d.memberships.some((x) => x.id === m.id));
    setForm({ uid: '', email: '', displayName: '', role: 'humas' });
  };

  const backup = () => {
    const payload = {
      exportedAt: new Date().toISOString(), mosqueId: MOSQUE_ID, version: 1,
      config: d.config, summary: d.summary, banners: d.banners, events: d.events,
      officers: d.officers, transactions: d.transactions, pending: d.pending,
      memberships: d.memberships, auditLogs: d.auditLogs,
    };
    download(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), `backup-masjid-${todayIso()}.json`);
    ctx.notify('Backup JSON diunduh. Simpan di tempat aman karena berisi data kas asli.');
  };

  const restoreConfig = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as { config?: MosqueConfig } & Partial<MosqueConfig>;
      const config = (parsed.config || parsed) as MosqueConfig;
      if (!config?.profile?.name || !config?.finance?.funds) throw new Error('File tidak berisi konfigurasi masjid yang valid.');
      if (config.mosqueId && config.mosqueId !== MOSQUE_ID) throw new Error(`Backup untuk mosqueId ${config.mosqueId}, bukan ${MOSQUE_ID}.`);
      if (!window.confirm(`Pulihkan konfigurasi “${config.profile.name}” dari backup? Pengaturan saat ini akan diganti. Transaksi tidak diubah.`)) return;
      await ctx.saveConfig(withPortalContent({ ...structuredClone(exampleConfig), ...config, mosqueId: MOSQUE_ID }));
    } catch (err) { ctx.fail(err); }
  };

  return (
    <div className="page">
      <section className="card">
        <h3>Pengurus & role</h3>
        <div className="list">
          {d.memberships.map((m) => (
            <div className="list-item" key={m.id}>
              <div><strong>{m.displayName || m.email}</strong><p className="muted">{m.email} · UID {m.uid}</p></div>
              <div className="row-actions">
                <select value={m.role} aria-label="Role" onChange={(e) => void saveMembership({ ...m, role: e.target.value as Role }, false)}>
                  <option value="admin">admin</option><option value="bendahara">bendahara</option>
                  <option value="humas">humas</option><option value="remaja">remaja</option>
                </select>
                <button className="btn ghost small" onClick={() => void saveMembership({ ...m, isActive: !m.isActive }, false)}>
                  {m.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                </button>
                <span className={`pill ${m.isActive ? 'on' : ''}`}>{m.isActive ? 'Aktif' : 'Nonaktif'}</span>
              </div>
            </div>
          ))}
          {d.memberships.length === 0 && <p className="muted">Belum ada membership terbaca. Bootstrap admin pertama dibuat koordinator di Firestore.</p>}
        </div>
      </section>

      <section className="card">
        <h3>Hubungkan pengurus yang akunnya sudah ada</h3>
        <div className="notice"><Info size={16} /> Demi keamanan, aplikasi ini tidak membuat user Firebase Auth baru dari browser dan tidak meminta password pengurus. Akun login dibuat admin/koordinator lewat Firebase Console (Authentication → Add user), lalu UID-nya dihubungkan di sini.</div>
        <form className="form-grid" onSubmit={submitInvite}>
          <label>UID Firebase Auth<input required value={form.uid} onChange={(e) => setForm({ ...form, uid: e.target.value })} placeholder="UID dari Firebase Console" /></label>
          <label>Email<input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
          <label>Nama tampil<input value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} /></label>
          <label>Role<select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
            <option value="admin">admin</option><option value="bendahara">bendahara</option>
            <option value="humas">humas</option><option value="remaja">remaja</option></select></label>
          <div className="form-actions"><button className="btn primary"><Plus size={16} /> Hubungkan pengurus</button></div>
        </form>
      </section>

      <section className="card">
        <h3>Backup & restore konfigurasi</h3>
        <p className="muted">Backup berisi config dan data yang terbaca admin, termasuk transaksi asli. Restore dari halaman ini hanya memulihkan konfigurasi agar kas tidak tertimpa tanpa sengaja.</p>
        <div className="row-actions">
          <button className="btn primary" onClick={backup}><Download size={16} /> Unduh backup JSON</button>
          <button className="btn ghost" onClick={() => fileRef.current?.click()}><Upload size={16} /> Restore config dari JSON</button>
          <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void restoreConfig(f); e.target.value = ''; }} />
        </div>
      </section>

      <section className="card">
        <h3>Audit log</h3>
        <div className="list">
          {[...d.auditLogs].slice(0, 60).map((log) => (
            <div className="list-item" key={log.id}>
              <div><strong>{log.action}</strong> · {log.entity}<p className="muted">{log.detail} — {log.actorEmail || log.actorUid}</p></div>
            </div>
          ))}
          {d.auditLogs.length === 0 && <p className="muted">Belum ada audit log terbaca.</p>}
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
        <h3>Poster QR A4 untuk mading</h3>
        <label className="block-label">Link portal jamaah
          <input value={portalUrl} onChange={(e) => setPortalUrl(e.target.value)} placeholder="https://portal-masjid.pages.dev" />
        </label>
        <p className="muted">Isi setelah portal dideploy. QR dibuat lokal di browser, tidak dikirim ke layanan luar.</p>
        <button className="btn primary" disabled={!qr} onClick={() => window.print()}><Printer size={16} /> Cetak / simpan PDF A4</button>
      </section>

      <section className="a4-poster">
        <div className="a4-head">
          {d.config.profile.logoUrl ? <img src={d.config.profile.logoUrl} alt="" /> : <img src="/icon.svg" alt="" />}
          <div><span>Portal Jamaah</span><h2>{d.config.profile.name}</h2><p>{d.config.profile.address}</p></div>
        </div>
        <h3>Jadwal shalat, kajian, kas, dan infaq<br />dalam satu genggaman</h3>
        {qr ? <img className="a4-qr" src={qr} alt="QR portal jamaah" /> : <div className="a4-qr placeholder"><QrCode size={120} /><span>Isi link portal untuk membuat QR</span></div>}
        <p className="a4-url">{portalUrl || 'link portal akan tampil di sini'}</p>
        <ol>
          <li>Buka kamera HP dan arahkan ke QR.</li>
          <li>Lihat jadwal shalat, poster, kajian, dan laporan kas.</li>
          <li>Untuk infaq, gunakan QRIS/rekening resmi di portal lalu kirim konfirmasi.</li>
        </ol>
        <p className="a4-foot">Pastikan nama merchant QRIS dan pemilik rekening sesuai nama masjid/DKM sebelum berdonasi.</p>
      </section>
    </div>
  );
}
