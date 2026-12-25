export type Role = 'admin' | 'bendahara' | 'humas' | 'remaja';
export type FundId = 'operasional' | 'pembangunan' | 'sosial';

export interface PortalContent {
  announcement?: string;
  hadith?: { arabic: string; text: string; source: string };
  youtubeVideos?: { id: string; title: string; speaker: string; duration: string; url: string; kind: 'full' | 'shorts' }[];
  services?: { id: string; icon: string; title: string; description: string; url: string }[];
  lostItems?: { id: string; title: string; detail: string; date: string }[];
  donationItems?: { id: string; name: string; qty: string }[];
  renovation?: { title: string; current: number; target: number };
  ambulancePhone?: string;
}

export interface MosqueConfig {
  mosqueId: string;
  isExampleData: boolean;
  profile: { name: string; tagline: string; address: string; city: string; province: string; mapsUrl: string; logoUrl: string; photoUrl: string; whatsappHumas: string; history: string };
  location: { latitude: number; longitude: number; timezone: string; prayerCityId: string | number | null };
  prayer: {
    calculationMethod: string;
    hijriAdjustmentDays: number;
    offsetsMinutes: Record<string, number>;
    iqamahMinutes: Record<string, number>;
    quietScreenMinutes: number;
  };
  finance: {
    funds: { id: string; name: string; openingBalance: number }[];
    bankAccounts: { id: string; bank: string; accountNumber: string; accountName: string }[];
    qrisImageUrl: string;
    qrisMerchantName: string;
  };
  features: Record<string, boolean>;
  /** 1 = flag features eksplisit pilihan admin. Kosong/0 = config lama, false bisa sisa contoh. */
  featuresVersion?: number;
  tv: { runningText: string; posterDurationSeconds: number; showCashBalance: boolean; showQrPortal: boolean };
  theme: { preset: string; defaultMode: string };
  boardMembers: { id: string; name: string; role: string }[];
  facilities: string[];
  content?: PortalContent;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface DashboardSummary {
  mosqueId: string;
  balances: Record<string, number>;
  totalBalance: number;
  monthIncome: number;
  monthExpense: number;
  pendingInfaqCount: number;
  /** Bulan (YYYY-MM) milik monthIncome/monthExpense. Field baru, data lama boleh kosong. */
  monthKey?: string;
  /** Saldo awal per pos saat terakhir dicatat. Field baru, data lama boleh kosong. */
  openingBalances?: Record<string, number>;
  version?: number;
  updatedAt?: unknown;
  /** UID penulis terakhir; wajib UID penulis bila ditulis (rules). */
  updatedBy?: string;
}

export interface Banner { id: string; mosqueId: string; title: string; subtitle: string; imageUrl: string; linkUrl: string; startsAt: string; endsAt: string; sortOrder: number; isActive: boolean; createdAt?: unknown; updatedAt?: unknown; createdBy?: string }
export interface MosqueEvent { id: string; mosqueId: string; title: string; speaker: string; description: string; location: string; startsAt: string; endsAt: string; recurrence: 'none' | 'weekly' | 'monthly'; category: 'kajian' | 'agenda' | 'ramadan' | 'lainnya'; isActive: boolean; createdAt?: unknown; updatedAt?: unknown; createdBy?: string }
export interface FridayOfficer { id: string; mosqueId: string; date: string; khatib: string; imam: string; muadzin: string; bilal: string; notes: string; createdAt?: unknown; updatedAt?: unknown; createdBy?: string }
export interface Transaction { id: string; mosqueId: string; type: 'income' | 'expense'; fundId: FundId; amount: number; category: string; description: string; publicDescription?: string; date: string; method: 'cash' | 'transfer' | 'qris' | 'other'; source: 'manual' | 'infaq'; referenceId?: string; donorName?: string; proofUrl?: string; status: 'posted' | 'void'; voidReason?: string; createdAt?: unknown; updatedAt?: unknown; createdBy?: string; updatedBy?: string }
export interface PendingInfaq { id: string; mosqueId: string; donorName: string; amount: number; fundId: FundId; method: string; transferDate: string; proofUrl: string; note: string; status: 'pending' | 'approved' | 'rejected'; reviewedBy?: string; reviewedAt?: unknown; rejectionReason?: string; createdAt?: unknown }
export interface Membership { id: string; uid: string; mosqueId: string; email: string; displayName: string; role: Role; isActive: boolean; createdAt?: unknown; updatedAt?: unknown }
export interface AuditLog { id: string; mosqueId: string; action: string; entity: string; entityId: string; detail: string; actorUid: string; actorEmail: string; createdAt?: unknown }

export type CollectionLoadState = 'ok' | 'error' | 'truncated';
export interface CollectionLoadStatus { state: CollectionLoadState; count: number }

export interface AdminData {
  /** Status muat per koleksi: 'error' = gagal (jangan simpan kas), 'truncated' = masih ada halaman berikut. */
  loadStatus?: Record<string, CollectionLoadStatus>;
  hasMore?: { transactions: boolean; pending: boolean; auditLogs: boolean };
  /** Summary benar-benar dari server (bukan hitungan lokal dari daftar parsial). */
  summaryFromServer?: boolean;
  config: MosqueConfig;
  summary: DashboardSummary;
  banners: Banner[];
  events: MosqueEvent[];
  officers: FridayOfficer[];
  transactions: Transaction[];
  pending: PendingInfaq[];
  memberships: Membership[];
  auditLogs: AuditLog[];
}
