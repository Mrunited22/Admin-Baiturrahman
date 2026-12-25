import type { AdminData, MosqueConfig } from './types';

export const exampleConfig: MosqueConfig = {
  mosqueId: 'masjid-pilot',
  isExampleData: true,
  profile: {
    name: 'Masjid Contoh', tagline: 'Data contoh',
    address: 'Jl. Contoh No. 1, Makassar', city: 'Makassar', province: 'Sulawesi Selatan',
    mapsUrl: '', logoUrl: '', photoUrl: '', whatsappHumas: '',
    history: 'Data contoh.',
  },
  location: { latitude: -5.1477, longitude: 119.4327, timezone: 'Asia/Makassar', prayerCityId: null },
  prayer: {
    calculationMethod: 'kemenag', hijriAdjustmentDays: 0,
    offsetsMinutes: { imsak: 0, fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 },
    iqamahMinutes: { fajr: 15, dhuhr: 10, asr: 10, maghrib: 7, isha: 10 },
    quietScreenMinutes: 12,
  },
  finance: {
    funds: [
      { id: 'operasional', name: 'Operasional', openingBalance: 0 },
      { id: 'pembangunan', name: 'Pembangunan', openingBalance: 0 },
      { id: 'sosial', name: 'Sosial', openingBalance: 0 },
    ],
    bankAccounts: [], qrisImageUrl: '', qrisMerchantName: '',
  },
  featuresVersion: 0, // belum migrasi: contoh lama, portal menampilkan semua fitur
  features: { poster: true, cashReport: true, fridayOfficers: true, studySchedule: true, infaq: true, tvMode: true, youtube: false, dailyHadith: false, services: false, lostAndFound: false, feedback: false },
  tv: { runningText: 'Selamat datang di masjid. Mohon jaga ketenangan dan kebersihan.', posterDurationSeconds: 8, showCashBalance: true, showQrPortal: true },
  theme: { preset: 'emerald-gold', defaultMode: 'light' },
  boardMembers: [
    { id: 'bm1', name: 'Nama Ketua DKM (contoh)', role: 'Ketua DKM' },
    { id: 'bm2', name: 'Nama Bendahara (contoh)', role: 'Bendahara' },
  ],
  facilities: ['Tempat wudu', 'Toilet', 'Parkir motor', 'Ruang serbaguna'],
  content: {
    announcement: '',
    hadith: { arabic: '', text: '', source: '' },
    youtubeVideos: [], services: [], lostItems: [], donationItems: [],
    renovation: { title: '', current: 0, target: 0 },
    ambulancePhone: '',
  },
};

const today = new Date();
const iso = (d: Date) => d.toISOString().slice(0, 10);
const plus = (days: number) => { const d = new Date(today); d.setDate(d.getDate() + days); return d; };

export function demoData(): AdminData {
  return {
    config: structuredClone(exampleConfig),
    summary: { mosqueId: 'masjid-pilot', balances: { operasional: 4250000, pembangunan: 12750000, sosial: 1800000 }, totalBalance: 18800000, monthIncome: 3150000, monthExpense: 940000, pendingInfaqCount: 2, monthKey: iso(today).slice(0, 7), openingBalances: { operasional: 0, pembangunan: 0, sosial: 0 }, version: 2 },
    summaryFromServer: true,
    loadStatus: {}, hasMore: { transactions: false, pending: false, auditLogs: false },
    banners: [
      { id: 'demo-banner-1', mosqueId: 'masjid-pilot', title: 'Kajian Rutin Ba’da Maghrib', subtitle: 'Terbuka untuk umum — data contoh', imageUrl: '', linkUrl: '', startsAt: iso(today), endsAt: iso(plus(30)), sortOrder: 1, isActive: true },
      { id: 'demo-banner-2', mosqueId: 'masjid-pilot', title: 'Gotong Royong Masjid', subtitle: 'Ahad pagi — data contoh', imageUrl: '', linkUrl: '', startsAt: iso(today), endsAt: iso(plus(14)), sortOrder: 2, isActive: true },
      { id: 'demo-banner-3', mosqueId: 'masjid-pilot', title: 'Draft Poster Remaja', subtitle: 'Menunggu humas — data contoh', imageUrl: '', linkUrl: '', startsAt: iso(today), endsAt: iso(plus(14)), sortOrder: 3, isActive: false, createdBy: 'demo' },
    ],
    events: [
      { id: 'demo-event-1', mosqueId: 'masjid-pilot', title: 'Kajian Fikih Shalat', speaker: 'Ust. Contoh', description: 'Pembahasan rukun dan syarat shalat.', location: 'Ruang utama', startsAt: `${iso(plus(2))}T18:30`, endsAt: `${iso(plus(2))}T20:00`, recurrence: 'weekly', category: 'kajian', isActive: true },
      { id: 'demo-event-2', mosqueId: 'masjid-pilot', title: 'Rapat DKM Bulanan', speaker: '', description: 'Evaluasi program dan kas.', location: 'Sekretariat', startsAt: `${iso(plus(5))}T20:00`, endsAt: `${iso(plus(5))}T21:30`, recurrence: 'monthly', category: 'agenda', isActive: true },
      { id: 'demo-event-3', mosqueId: 'masjid-pilot', title: 'Draft Agenda Remaja', speaker: '', description: 'Menunggu humas — data contoh.', location: 'Ruang utama', startsAt: `${iso(plus(7))}T19:30`, endsAt: `${iso(plus(7))}T21:00`, recurrence: 'none', category: 'agenda', isActive: false, createdBy: 'demo' },
    ],
    officers: [
      { id: 'demo-officer-1', mosqueId: 'masjid-pilot', date: iso(plus(3)), khatib: 'Ust. Contoh', imam: 'Ust. Contoh', muadzin: 'Nama Muadzin', bilal: 'Nama Bilal', notes: 'Data contoh' },
    ],
    transactions: [
      { id: 'demo-tx-1', mosqueId: 'masjid-pilot', type: 'income', fundId: 'operasional', amount: 2500000, category: 'Infaq Jumat', description: 'Kotak amal Jumat (contoh)', date: iso(plus(-4)), method: 'cash', source: 'manual', status: 'posted' },
      { id: 'demo-tx-2', mosqueId: 'masjid-pilot', type: 'expense', fundId: 'operasional', amount: 450000, category: 'Kebersihan', description: 'Perlengkapan kebersihan (contoh)', date: iso(plus(-2)), method: 'cash', source: 'manual', status: 'posted' },
      { id: 'demo-tx-3', mosqueId: 'masjid-pilot', type: 'income', fundId: 'pembangunan', amount: 650000, category: 'Donasi pembangunan', description: 'Donasi renovasi (contoh)', date: iso(plus(-1)), method: 'transfer', source: 'manual', status: 'posted' },
    ],
    pending: [
      { id: 'demo-pending-1', mosqueId: 'masjid-pilot', donorName: 'Hamba Allah', amount: 200000, fundId: 'operasional', method: 'qris', transferDate: iso(today), proofUrl: '', note: 'Infaq operasional (contoh)', status: 'pending' },
      { id: 'demo-pending-2', mosqueId: 'masjid-pilot', donorName: 'Keluarga Contoh', amount: 500000, fundId: 'sosial', method: 'transfer', transferDate: iso(today), proofUrl: '', note: 'Untuk santunan (contoh)', status: 'pending' },
    ],
    memberships: [
      { id: 'demo_masjid-pilot', uid: 'demo', mosqueId: 'masjid-pilot', email: 'demo@contoh.id', displayName: 'Admin Contoh', role: 'admin', isActive: true },
      { id: 'demo-bendahara_masjid-pilot', uid: 'demo-bendahara', mosqueId: 'masjid-pilot', email: 'bendahara@contoh.id', displayName: 'Bendahara Contoh', role: 'bendahara', isActive: true },
    ],
    auditLogs: [
      { id: 'demo-log-1', mosqueId: 'masjid-pilot', action: 'demo', entity: 'system', entityId: '-', detail: 'Mode demo', actorUid: 'demo', actorEmail: 'demo@contoh.id' },
    ],
  };
}
