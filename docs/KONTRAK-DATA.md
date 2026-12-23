# Kontrak Data Aplikasi Masjid Pilot

Status: dikunci koordinator, 23 Desember 2026 WITA.

## Prinsip

- Pilot satu masjid, tetapi semua data utama memakai `mosqueId`.
- ID pilot: `masjid-pilot`.
- Konfigurasi dan konten diganti lewat admin, bukan hardcode.
- Data contoh dipakai sampai data asli dimasukkan admin.
- Jamaah tidak login. Admin login Email/Password.
- Firebase project: `aplikasi-masjid-pilot`.
- Konfigurasi web Firebase dibaca dari file lokal koordinator `~/workspace/goals/aplikasi-dan-web-masjid/hidden_files/firebase-web-config.json`; jangan tampilkan nilainya di laporan/chat. Nilai web config boleh masuk `.env.example` sebagai placeholder dan `.env.local` tidak dipush. Untuk build publik, gunakan environment variables `VITE_FIREBASE_*`.
- Jangan commit password, token, API secret, service-account key, atau `.env.local`.

## Stack kedua aplikasi

- React + Vite + TypeScript.
- CSS biasa/modern tanpa Tailwind agar build ringan dan tidak bentrok versi.
- `firebase` SDK modular.
- `lucide-react` untuk ikon.
- PWA manifest + service worker sederhana buatan sendiri; jangan tambah plugin berat.
- Routing ringan berbasis hash/state sendiri; jangan tambah react-router kecuali benar-benar perlu.
- Bahasa UI Indonesia.
- Tema emerald + gold, bersih, mobile-first portal; admin desktop/mobile responsif.
- Aplikasi harus tetap tampil dengan data contoh bila Firestore kosong, offline, atau Rules belum dideploy.

## Struktur Firestore

```text
mosques/{mosqueId}
mosques/{mosqueId}/meta/config
mosques/{mosqueId}/meta/dashboard_summary
mosques/{mosqueId}/banners/{bannerId}
mosques/{mosqueId}/events/{eventId}
mosques/{mosqueId}/friday_officers/{officerId}
mosques/{mosqueId}/public_transactions/{transactionId}
mosques/{mosqueId}/transactions/{transactionId}
mosques/{mosqueId}/pending_infaq/{pendingId}
mosques/{mosqueId}/audit_logs/{logId}
users/{uid}
memberships/{uid}_{mosqueId}
```

## Dokumen config

Path: `mosques/masjid-pilot/meta/config`

Bentuk mengikuti `config-contoh-masjid.json` dengan tambahan:

```ts
{
  mosqueId: string
  isExampleData: boolean
  profile: { name, tagline, address, city, province, mapsUrl, logoUrl, photoUrl, whatsappHumas, history }
  location: { latitude, longitude, timezone, prayerCityId }
  prayer: { calculationMethod, hijriAdjustmentDays, offsetsMinutes, iqamahMinutes, quietScreenMinutes }
  finance: { funds: [{id,name,openingBalance}], bankAccounts: [{id,bank,accountNumber,accountName}], qrisImageUrl, qrisMerchantName }
  features: Record<string, boolean>
  tv: { runningText, posterDurationSeconds, showCashBalance, showQrPortal }
  theme: { preset, defaultMode }
  boardMembers: [{id,name,role}]
  facilities: string[]
  updatedAt?: Timestamp
  updatedBy?: string
}
```

## Dashboard summary

Path: `mosques/{mosqueId}/meta/dashboard_summary`

```ts
{
  mosqueId: string
  balances: { operasional: number, pembangunan: number, sosial: number }
  totalBalance: number
  monthIncome: number
  monthExpense: number
  pendingInfaqCount: number
  updatedAt?: Timestamp
}
```

Summary adalah cache tampilan. Transaksi asli tetap sumber kebenaran.

## Banner

```ts
{
  mosqueId, title, subtitle, imageUrl, linkUrl,
  startsAt, endsAt, sortOrder, isActive,
  createdAt, updatedAt, createdBy
}
```

## Event/kajian

```ts
{
  mosqueId, title, speaker, description, location,
  startsAt, endsAt, recurrence: 'none'|'weekly'|'monthly',
  category: 'kajian'|'agenda'|'ramadan'|'lainnya',
  isActive, createdAt, updatedAt, createdBy
}
```

## Petugas Jumat

```ts
{
  mosqueId, date: 'YYYY-MM-DD', khatib, imam, muadzin, bilal,
  notes, createdAt, updatedAt, createdBy
}
```

## Transaksi asli (admin saja)

```ts
{
  mosqueId,
  type: 'income'|'expense',
  fundId: 'operasional'|'pembangunan'|'sosial',
  amount: number,
  category: string,
  description: string,
  date: 'YYYY-MM-DD',
  method: 'cash'|'transfer'|'qris'|'other',
  source: 'manual'|'infaq',
  referenceId?: string,
  donorName?: string,
  proofUrl?: string,
  status: 'posted'|'void',
  voidReason?: string,
  createdAt, updatedAt, createdBy
}
```

## Transaksi publik (aman)

```ts
{
  mosqueId, type, fundId, amount, category,
  description, date, status: 'posted'|'void',
  createdAt, updatedAt
}
```

Tidak boleh ada donorName, proofUrl, createdBy, rekening pribadi, atau penerima bantuan.

## Pending infaq

Jamaah membuat dokumen dengan ID acak dari client. Admin menyetujui secara idempoten: transaksi hasil persetujuan memakai ID deterministik `infaq_{pendingId}`.

```ts
{
  mosqueId, donorName, amount, fundId, method,
  transferDate, proofUrl, note,
  status: 'pending'|'approved'|'rejected',
  reviewedBy?, reviewedAt?, rejectionReason?,
  createdAt
}
```

## Membership dan role

Path: `memberships/{uid}_{mosqueId}`

```ts
{
  uid, mosqueId, email, displayName,
  role: 'admin'|'bendahara'|'humas'|'remaja',
  isActive, createdAt, updatedAt
}
```

- `admin`: semua modul dan akun.
- `bendahara`: kas, infaq, laporan; baca config.
- `humas`: config profil, banner, event, petugas, TV; baca kas publik.
- `remaja`: draft banner/event; tidak mengubah kas/config sensitif.

Bootstrap admin pertama belum otomatis. Admin app harus menampilkan layar “akun belum terhubung” bila membership belum ada, plus instruksi singkat untuk koordinator membuat membership pertama. Jangan membuat aturan yang mengizinkan siapa pun menjadi admin sendiri.

## Jadwal shalat

- Gunakan perhitungan lokal sederhana berbasis koordinat dan metode Kemenag bila memungkinkan tanpa paket besar, atau API myQuran dengan cache dan fallback data contoh.
- Koreksi menit per waktu dari config wajib diterapkan.
- Countdown shalat berikutnya dan iqamah dihitung dari jadwal hari ini.
- Tanggal Hijriah memakai `Intl.DateTimeFormat` kalender islamic bila tersedia, dengan `hijriAdjustmentDays`.

## Batas agen

- Agen Portal hanya menulis `~/workspace/aplikasi-masjid/portal`.
- Agen Admin hanya menulis `~/workspace/aplikasi-masjid/admin`.
- Agen Firebase/QA hanya menulis `~/workspace/aplikasi-masjid/firebase`.
- Tidak ada agen yang push GitHub atau deploy Firebase. Koordinator yang integrasi dan push.
- Setiap agen menjalankan build/test di foldernya dan melaporkan file, hasil, serta batas yang belum terbukti.
