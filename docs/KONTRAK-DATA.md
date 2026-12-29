# Kontrak Data Aplikasi Masjid Pilot

Status: dikunci koordinator 23 Desember 2026 WITA; disinkronkan integrasi
Agen A/B/C/D 24 Desember 2026 WITA. Salinan root, `admin/docs/`, dan
`portal/docs/` identik.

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
mosques/{mosqueId}/meta/letter_settings
mosques/{mosqueId}/meta/letter_counter
mosques/{mosqueId}/letters/{letterId}
mosques/{mosqueId}/letter_templates/{templateId}
mosques/{mosqueId}/inventory/{itemId}
mosques/{mosqueId}/gallery/{photoId}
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
  featuresVersion?: number // >=1: flag eksplisit pilihan admin (lihat bawah)
  content?: { announcement, hadith, youtubeVideos, services, lostItems,
              donationItems, renovation, ambulancePhone }
  tv: { runningText, posterDurationSeconds, showCashBalance, showQrPortal }
  theme: {
    // Hanya pilihan jadi (rules menolak preset bebas agar kontras aman):
    preset: 'zamrud'|'navy-emas'|'teal'|'coklat-hangat'|'ungu-lembut'
      |'emerald-gold', // legacy config/seed lama, tampil sebagai zamrud
    defaultMode: 'light'|'dark'|'system'
  }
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
  monthKey?: string // YYYY-MM, bulan milik monthIncome/monthExpense
  openingBalances?: { operasional, pembangunan, sosial }
  version?: number // 2
  updatedAt?: Timestamp // wajib serverTimestamp() dari penulis
  updatedBy?: string // bila ditulis wajib UID penulis, bukan penulis lama
}
```

Summary adalah cache tampilan. Transaksi asli tetap sumber kebenaran.
Admin menggesernya **delta** di dalam `runTransaction` (baca summary
terbaru), bukan hitung ulang dari daftar lokal; hitung penuh hanya benih
bila dokumen belum ada dan daftar utuh. Bulan berganti: total bulan
direset; portal/admin tidak menampilkan total bulan lama sebagai bulan ini.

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
  publicDescription?: string, // keterangan jamaah, maks 500
  date: 'YYYY-MM-DD',
  method: 'cash'|'transfer'|'qris'|'other',
  source: 'manual'|'infaq',
  referenceId?: string,
  donorName?: string,
  proofUrl?: string,
  status: 'posted'|'void',
  voidReason?: string, // maks 500
  createdAt, updatedAt, createdBy, updatedBy?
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

- `admin`: semua modul dan akun, termasuk `finance` config.
- `bendahara`: kas, infaq, laporan, summary; config hanya baca. Menu
  Video/Foto & Tema/Jadwal/Poster/Layanan/Pengurus tidak untuk bendahara
  dan rules menolak semua tulis config oleh bendahara.
- `humas`: config profil/tema/TV/konten (termasuk Video), banner, event,
  petugas; baca kas publik. `finance` config, transaksi asli, pending
  infaq, dan summary ditolak rules untuk humas.
- `remaja`: hanya draft banner (poster) dan event (agenda/jadwal kegiatan)
  milik sendiri dalam keadaan `isActive: false`. Remaja tidak bisa
  mengaktifkan, mengedit/menonaktifkan yang sudah tayang, mengedit draft
  orang lain, atau menghapus; admin/humas yang mengaktifkan. Jadwal
  shalat/iqamah (config `prayer`) dan petugas Jumat bukan hak remaja.

## Audit log

Skema tunggal (yang ditulis dan ditampilkan admin):

```ts
{ mosqueId, actorUid /* = UID penulis */, actorEmail?, action, entity,
  entityId /* maks 200 */, detail /* maks 500 */,
  createdAt /* serverTimestamp() */ }
```

`entityType`/`summary`/`metadata` tidak diterima rules. Update/delete ditolak.

Bootstrap admin pertama belum otomatis. Admin app harus menampilkan layar “akun belum terhubung” bila membership belum ada, plus instruksi singkat untuk koordinator membuat membership pertama. Jangan membuat aturan yang mengizinkan siapa pun menjadi admin sendiri.

## Jadwal shalat

- Gunakan perhitungan lokal sederhana berbasis koordinat dan metode Kemenag bila memungkinkan tanpa paket besar, atau API myQuran dengan cache dan fallback data contoh.
- Koreksi menit per waktu dari config wajib diterapkan.
- Countdown shalat berikutnya dan iqamah dihitung dari jadwal hari ini.
- Tanggal Hijriah memakai `Intl.DateTimeFormat` kalender islamic bila tersedia, dengan `hijriAdjustmentDays`.

## Batas agen (historis, sebelum integrasi)

- Agen Portal hanya menulis `~/workspace/aplikasi-masjid/portal`.
- Agen Admin hanya menulis `~/workspace/aplikasi-masjid/admin`.
- Agen Firebase/QA hanya menulis `~/workspace/aplikasi-masjid/firebase`.
- Tidak ada agen yang push GitHub atau deploy Firebase. Koordinator yang integrasi dan push.
- Setiap agen menjalankan build/test di foldernya dan melaporkan file, hasil, serta batas yang belum terbukti.

## Tambahan integrasi 24 Desember 2026 WITA (A/B/C/D)

### featuresVersion dan flag fitur

`config.featuresVersion: 1` + semua flag `config.features` eksplisit ditulis
admin saat simpan Pengaturan/pulihkan cadangan. Config lama tanpa versi:
false pada youtube/dailyHadith/services/lostAndFound/feedback bisa sisa
contoh sehingga portal menampilkannya hidup, false flag inti dihormati;
flag hilang selalu hidup. Sesudah migrasi false adalah pilihan admin.
Simpan tak terkait fitur sesudah migrasi tidak menulis ulang flag.

### publicDescription dan privasi infaq

`transactions.publicDescription` adalah keterangan untuk jamaah pada infaq
disetujui (default `Infaq jamaah`, atau tulisan bendahara, maks 500).
Catatan donatur (`pending_infaq.note`) hanya masuk `transactions.description`
pribadi, tidak pernah ke `public_transactions`.

### Perilaku admin

- Simpan config **parsial dot-path** dalam transaksi + audit; field tak
  berubah (termasuk foto data URI) tidak dikirim ulang. Video hanya menulis
  `content.youtubeVideos`, TV hanya `tv.*`, humas tidak bisa menulis
  `finance.*`. Config dan summary selalu `updatedAt: serverTimestamp()` dan
  `updatedBy` UID penulis.
- Tautan tersimpan wajib `https://`; gambar hasil upload HP boleh data URI
  (hero/logo/QRIS/poster/bukti kas, batas per field di rules). Bukti infaq
  jamaah di portal tetap link https maks 1000, bukan upload.
- Daftar transaksi/infaq/riwayat dimuat per 100 (`orderBy` + `limit`, tombol
  Muat Lebih Banyak). Gagal muat per koleksi ditampilkan dan memblokir kas.
- Batas formulir admin sama dengan rules: nama masjid maks 120, rekening
  maks 5 (bank 80, nomor 40, nama pemilik 120), pengurus maks 30, fasilitas
  maks 50, video maks 20, layanan/barang/donasi maks 30, angka
  prayer/iqamah/quiet/poster/hijri bilangan bulat, alasan void/tolak dan
  detail audit maks 500, URL https/data URI gambar.
- Rencana pindah gambar ke Storage: `admin/docs/MIGRASI-STORAGE.md`.

### Query publik portal dan indeks

- `banners`: mosqueId ==, isActive == true, orderBy sortOrder asc, limit 10.
- `events`: mosqueId ==, isActive == true, orderBy startsAt asc, limit 50
  (agenda weekly/monthly dikembangkan di portal dari startsAt dasar).
- `friday_officers`: mosqueId ==, date >= hari ini zona masjid,
  orderBy date asc, limit 8.
- `public_transactions`: mosqueId ==, status == 'posted' saja,
  orderBy date desc, limit 50.

Indeks komposit wajib: banners(mosqueId, isActive, sortOrder),
events(mosqueId, isActive, startsAt), friday_officers(mosqueId, date),
public_transactions(mosqueId, status, date desc). Portal membaca per bagian
`Promise.allSettled`; satu koleksi gagal tidak menggugurkan bagian lain.

### App Check dan urutan deploy

App Check **belum** dipasang portal dan **belum** ditegakkan rules
(`request.app != null` belum ada); jangan menegakkannya sebelum portal
mengirim token dan teruji emulator, atau semua infaq jamaah terblokir.

Urutan deploy koordinator: **indexes dulu (tunggu Ready) → rules →
admin/portal → uji foto/video**. Portal baru butuh composite index; admin
baru menulis field yang hanya diterima rules baru. Detail dan diagnosis
Simpan: `firebase/tests/README.md`.

## Tambahan paket update 25 Desember 2026 WITA (tema + menu per role)

### Preset tema config

`config.theme.preset` hanya boleh: `zamrud`, `navy-emas`, `teal`,
`coklat-hangat`, `ungu-lembut`, plus legacy `emerald-gold` agar config
lama/seed tetap bisa disimpan dan dipulihkan tanpa migrasi paksa.
`defaultMode` tetap `light|dark|system`. Field asing di `theme` ditolak.
Portal/TV memetakan `emerald-gold` (dan preset tak dikenal dari data lama)
ke tampilan `zamrud` sebagai fallback aman. Admin hanya menawarkan lima
pilihan baru; tidak ada pemilih warna bebas.

Update config tetap parsial per section (`validConfigUpdate` +
`affectedKeys()`): hanya section tingkat atas yang berubah divalidasi,
`finance` berubah hanya admin, field asing ditolak, `updatedAt` wajib
`serverTimestamp()`, `updatedBy` wajib UID penulis. Simpan section lain
tidak memvalidasi ulang `theme` lama yang tidak disentuh.

### Hak role terhadap menu admin baru

Menu admin dipisah per urusan (Foto & Tema/Jadwal/Poster & TV/Kas/Video/
Layanan/Pengurus/Akun/Cadangan) dan tampil sesuai role; rules adalah
penjaga terakhir, bukan sekadar menu disembunyikan:

- Bendahara: fokus Kas. Tidak perlu menu Video; tulis config apa pun
  (termasuk `content.youtubeVideos` dan `theme`) ditolak rules.
- Humas: Foto & Tema, Jadwal, Poster & TV, Video, Layanan, Pengurus.
  Tanpa finance: `finance.*`, transaksi, pending infaq, summary ditolak.
- Remaja: Poster dan Jadwal sebatas draft banner/event milik sendiri
  nonaktif. Jadwal shalat/iqamah dan petugas Jumat hanya baca bagi
  remaja; UI jangan menawarkan simpan untuk itu.
- Admin utama: semua menu, termasuk finance dan akun.

### Batas approval draft remaja

Tidak ada backend/antrean approval khusus dan tidak ada field status
baru. Draft adalah banner/event `isActive: false`; persetujuan adalah
admin/humas mengubahnya menjadi `true` (sekaligus boleh mengeditnya).
Konsekuensi yang disadari: tidak ada notifikasi otomatis ke humas, tidak
ada catatan siapa menyetujui selain audit log admin, remaja tidak bisa
mengedit sesudah tayang atau menghapus draftnya sendiri, dan remaja
sebagai member dapat membaca draft member lain (tetapi tidak mengubahnya).
Ringkasan remaja boleh menampilkan jumlah poster/agenda nonaktif sebagai
"menunggu" dari query banner/event yang sudah ada.

### Urutan deploy paket ini

Indexes tidak berubah. Deploy **rules dulu** (admin lama yang menulis
`emerald-gold` tetap diterima), lalu **portal** yang bisa me-render lima
preset baru, lalu **admin** dengan pemilih tema/menu per role — atau
portal+admin bersama sesudah rules. Jangan hidupkan pemilih preset baru
di admin sebelum portal bisa menampilkannya. Sesudah deploy, uji sekali:
simpan tema tiap preset, simpan section lain dengan config legacy, draft
remaja tidak bisa aktif sendiri, humas mengaktifkan draft.

## Tambahan Paket 1 (27 Desember 2026 WITA): surat, inventaris, galeri

Koleksi baru di bawah `mosques/{mosqueId}/`. Pola umum sama dengan koleksi
existing: exact-keys (field asing ditolak rules), `mosqueId` wajib cocok
path, `createdAt`/`updatedAt` wajib `serverTimestamp()`, `createdBy` wajib
UID penulis dan tidak berubah pada update, `updatedBy` opsional pada
koleksi tetapi bila ditulis wajib UID penulis (pada dokumen meta surat
`updatedBy` wajib). Audit memakai skema tunggal existing dengan `entity`
`letters`/`letter_templates`/`inventory`/`gallery` dan `detail` maks 500.
Admin selalu menulis `updatedBy` UID penulis pada create dan update:
update parsial tanpa `updatedBy` pada dokumen yang sudah punya `updatedBy`
penulis lain akan ditolak karena nilai lama tertinggal di dokumen hasil
merge. Query list harus membuktikan haknya di filter: admin/humas filter
`mosqueId ==`, remaja daftar draft galeri filter `mosqueId ==` +
`createdBy == UID sendiri` + `status == 'draft'`, publik galeri sesuai
query di bawah. Bendahara tidak punya akses koleksi baru ini (kecuali
membaca galeri yang memang publik, seperti jamaah).

### Surat keluar (`letters/{letterId}`) — admin+humas saja, tidak publik

```ts
{
  mosqueId,
  number: string,        // maks 60, tidak kosong, mis. hasil numberFormat
  seq: int,              // >=1, maks 999999
  year: int,             // 1900..2200
  templateId: string,    // maks 80, '' bila tanpa template
  kind: string,          // maks 40, '' boleh
  title: string,         // maks 160, tidak kosong
  subject: string,       // maks 200
  recipient: string,     // maks 160
  date: 'YYYY-MM-DD',
  body: string,          // maks 20000
  signerName: string,    // maks 120
  signerRole: string,    // maks 80
  createdBy, createdAt, updatedAt, updatedBy?
}
```

Baca/tulis/hapus hanya admin+humas aktif. Rules tidak menegakkan keunikan
`number`/`seq` antar dokumen; nomor diambil dari counter di bawah dalam
transaksi yang sama agar tidak dobel.

### Template surat (`letter_templates/{templateId}`) — admin+humas saja

```ts
{
  mosqueId,
  name: string,          // maks 120, tidak kosong
  subject: string,       // maks 200
  body: string,          // maks 20000
  builtinKey: string,    // maks 40, '' untuk template buatan pengurus
  createdBy, createdAt, updatedAt, updatedBy?
}
```

### Meta surat

`meta/letter_settings` (baca/tulis admin+humas, hapus ditolak):

```ts
{
  mosqueId,
  chairName: string,       // maks 120
  secretaryName: string,   // maks 120
  numberFormat: string,    // maks 80
  updatedAt,               // serverTimestamp()
  updatedBy                // wajib UID penulis
}
```

`meta/letter_counter` (baca/tulis admin+humas, hapus ditolak):

```ts
{
  mosqueId,
  year: int,        // 1900..2200
  lastSeq: int,     // >=0, maks 999999
  updatedAt,        // serverTimestamp()
  updatedBy         // wajib UID penulis
}
```

Counter hanya boleh naik, ditegakkan rules: buat awal `lastSeq` 0 atau 1;
update hanya `lastSeq = lama + 1` pada tahun yang sama, atau reset
`lastSeq = 1` pada tahun yang lebih baru. Turun, lompat, tidak naik, dan
tahun mundur ditolak. Koreksi manual hanya lewat Firebase Console/Admin
SDK. Pola `meta/config` dan `meta/dashboard_summary` tidak berubah;
dokumen meta lain tetap ditolak.

### Inventaris (`inventory/{itemId}`) — admin+humas saja

```ts
{
  mosqueId,
  name: string,          // maks 160, tidak kosong
  qty: int,              // 0..1000000
  condition: 'baik'|'servis'|'rusak',
  location: string,      // maks 160
  photoUrl: string,      // data URI gambar maks 200000, atau ''
  note: string,          // maks 500
  borrowedQty: int,      // 0..qty (ditegakkan rules)
  loans: [               // maks 100 elemen
    { borrower: string /* maks 120, tidak kosong */,
      qty: int /* >=1 */,
      date: 'YYYY-MM-DD',
      returnedDate: 'YYYY-MM-DD' | '' /* '' = belum kembali */ }
  ],
  createdBy, createdAt, updatedAt, updatedBy?
}
```

Foto inventaris hanya data URI hasil kompres admin atau kosong, bukan URL
https. Rules memeriksa bentuk 10 elemen `loans` pertama (tidak ada loop di
Rules; pola sama dengan `bankAccounts` 0..4) dan tidak bisa menjumlah
`loans` untuk mencocokkan `borrowedQty` — admin wajib memvalidasi seluruh
elemen dan konsistensi `borrowedQty` sebelum menulis.

### Galeri (`gallery/{photoId}`)

```ts
{
  mosqueId,
  title: string,       // maks 160, tidak kosong
  date: 'YYYY-MM-DD',
  thumbUrl: string,    // data URI gambar maks 60000, wajib ada
  photoUrl: string,    // data URI gambar maks 500000, wajib ada
  isActive: boolean,
  showOnTv: boolean,
  status: 'approved'|'draft',
  createdBy, createdAt, updatedAt, updatedBy?
}
```

Foto galeri hanya data URI hasil kompres admin, bukan URL https.

- Publik (anonim/jamaah): baca hanya `status == 'approved'` dan
  `isActive == true`.
- Admin+humas: baca/tulis/hapus semua, termasuk approve draft remaja
  (mengubah `status` menjadi `approved` dan/atau `isActive` menjadi
  `true`; `createdBy` remaja tidak berubah).
- Remaja aktif: hanya membuat draft miliknya (`createdBy` = UID sendiri,
  `status: 'draft'`, `isActive: false`, `showOnTv: false`), dan
  membaca/mengubah/menghapus draft miliknya saja. Remaja tidak bisa
  approve, mengaktifkan, menayangkan ke TV, atau menyentuh draft orang
  lain / foto yang sudah approved.
- Bendahara: tanpa akses tulis/baca internal; hanya galeri publik.

### Query galeri portal dan indeks Paket 1

Query publik portal galeri: `mosqueId ==`, `status == 'approved'`,
`isActive == true`, `orderBy date desc`, `limit` — butuh composite index
`gallery(mosqueId, status, isActive, date desc)`, sudah ditambah ke
`firestore.indexes.json`. Index ini **harus dibuat dan berstatus Ready
sebelum portal galeri live**, mengikuti urutan deploy existing: indexes
dulu → rules → admin/portal. Tanpa index, query itu gagal
`FAILED_PRECONDITION`; alternatif tanpa index gabungan (query dua equality
lalu urutkan di klien) tidak dipakai karena urutan tanggal + limit di
server adalah kontraknya. Koleksi surat/template/inventaris tidak butuh
composite index baru selama admin query per `mosqueId` saja dan mengurutkan
di klien; query admin `mosqueId + orderBy ...` akan butuh index tambahan
dan harus dikoordinasikan sebelum dipakai.

## Tambahan Paket 2 (29 Desember 2026 WITA): bacaan + notifikasi

- Portal: ikon Qur'an/Perpustakaan/Doa di Beranda + daftar Layanan, menu
  bawah tetap 4. Qur'an 114 surah Arab Utsmani (Tanzil) + terjemahan Kemenag
  nonkomersial pilot dari AlQuran Cloud saat runtime, cache IndexedDB per
  surah (offline sesudah dibuka), penanda terakhir, ukuran huruf, audio
  per ayat online. Barzanji Arab bab awal + Mahalul Qiyam offline
  (terjemahan bebas belum ketemu, jangan karang). Doa/dzikir ringkas +
  tasbih. Panduan ibadah tulisan sendiri; Arba'in tautan e-book
  nonkomersial beratribusi, tidak disalin.
- `library_items/{itemId}`: {mosqueId,title,category,url https,note,
  isActive,createdBy,createdAt,updatedAt,updatedBy?}; publik baca aktif
  saja, tulis admin/humas.
- `push_subscriptions/{hashEndpoint}`: {mosqueId,endpoint,p256dh,auth,
  createdAt,updatedAt}; jamaah anonim hanya tulis (daftar/perbarui),
  baca/hapus hanya admin/humas, endpoint tidak bocor publik.
- Pengirim: Cloudflare Worker `push-worker/` (gratis), admin membaca
  penerima lalu POST berkunci `X-Send-Secret`; VAPID private + SEND_SECRET
  di `.dev.vars` gitignored, jangan commit. Portal/admin jalan tanpa Worker.
