# Admin Baiturrahman

Aplikasi admin DKM untuk Aplikasi Masjid Pilot. Terpisah dari portal jamaah: halaman ini `noindex`, wajib login Email/Password, dan akses modul disaring berdasarkan membership role (`admin`, `bendahara`, `humas`, `remaja`).

## Menjalankan lokal

```bash
npm install
cp .env.example .env.local   # isi VITE_FIREBASE_* dari Firebase Console
npm run dev
```

Mode demo tanpa login/Firestore (data contoh, tidak menulis apa pun):

```text
http://localhost:5173/?demo=1
```

Di mode demo peran bisa diganti dari sidebar untuk melihat penyaringan menu.

## Test dan build

```bash
npm test          # logika murni: summary delta, URL, YouTube, featuresVersion
npm run typecheck
npm run build
```

Hasil build di `dist/`. Environment `VITE_FIREBASE_*` harus diisi saat build/deploy (mis. Cloudflare Pages). `.env.local` tidak boleh dipush.

## Bootstrap admin pertama

1. Buat user di Firebase Console → Authentication → Add user (email/password pengurus).
2. Buat dokumen Firestore `memberships/{uid}_masjid-pilot` berisi `uid`, `mosqueId: "masjid-pilot"`, `email`, `displayName`, `role: "admin"`, `isActive: true`.
3. Login di aplikasi ini. Pengurus berikutnya dibuat admin utama dari menu
   **Akun** (app Firebase sekunder, sesi admin utama utuh; password awal
   ditampilkan sekali + email ganti password), atau hubungkan UID yang sudah
   ada. Pendaftaran mandiri menjadi admin tetap tidak dibuka.

## Catatan

- Konfigurasi masjid disimpan di `mosques/masjid-pilot/meta/config` dan diganti lewat menu Pengaturan Masjid.
- Persetujuan infaq idempoten memakai ID transaksi `infaq_{pendingId}`; transaksi salah di-void beralasan, tidak dihapus.
- Transaksi publik dipisah dari transaksi asli (tanpa nama donatur/bukti).
- Upload gambar dari HP sudah jalan: foto masjid, logo, QRIS, poster, dan
  bukti kas dikompres di browser lalu disimpan sebagai data URI di Firestore
  (batas per gambar; link https tetap bisa dipakai). Cloudinary/Storage belum
  dipakai; rencana pindah di `docs/MIGRASI-STORAGE.md`.
- Batas formulir sama dengan Firestore Rules (nama maks 120, rekening maks 5,
  pengurus maks 30, alasan void/tolak maks 500, angka menit bilangan bulat,
  link https). Simpan config parsial; summary digeser delta dalam transaksi
  dengan `updatedAt: serverTimestamp()` + `updatedBy` UID penulis.
- Urutan deploy koordinator: indexes (tunggu Ready) → rules → admin/portal →
  uji foto/video. Admin baru menulis `featuresVersion`/`monthKey`/
  `publicDescription` yang hanya diterima rules baru.
- App Check belum dipasang portal dan belum ditegakkan rules untuk
  `pending_infaq`; jangan menegakkannya sebelum portal mengirim token.
