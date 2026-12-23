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

## Build

```bash
npm run build
```

Hasil build di `dist/`. Environment `VITE_FIREBASE_*` harus diisi saat build/deploy (mis. Cloudflare Pages). `.env.local` tidak boleh dipush.

## Bootstrap admin pertama

1. Buat user di Firebase Console → Authentication → Add user (email/password pengurus).
2. Buat dokumen Firestore `memberships/{uid}_masjid-pilot` berisi `uid`, `mosqueId: "masjid-pilot"`, `email`, `displayName`, `role: "admin"`, `isActive: true`.
3. Login di aplikasi ini. Pengurus berikutnya: buat user Auth oleh admin/koordinator, lalu hubungkan UID-nya di menu **Akun & Log**. Aplikasi sengaja tidak membuat user Auth dari browser dan tidak membuka pendaftaran mandiri menjadi admin.

## Catatan

- Konfigurasi masjid disimpan di `mosques/masjid-pilot/meta/config` dan diganti lewat menu Pengaturan Masjid.
- Persetujuan infaq idempoten memakai ID transaksi `infaq_{pendingId}`; transaksi salah di-void beralasan, tidak dihapus.
- Transaksi publik dipisah dari transaksi asli (tanpa nama donatur/bukti).
- Upload gambar belum tersambung (Cloudinary belum terdaftar): poster, logo, foto, QRIS, dan bukti memakai URL manual untuk sekarang.
- Firestore Rules harus dideploy koordinator; tanpa Rules yang benar aplikasi menampilkan pesan permission-denied.
