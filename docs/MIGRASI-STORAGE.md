# Migrasi Gambar: Data URI di Firestore → Storage

Status: rencana, belum dikerjakan. Admin saat ini menyimpan gambar hasil upload
(foto masjid, logo, QRIS, poster, bukti kas) sebagai data URI base64 di dalam
dokumen Firestore, dengan batas panjang per gambar. Cara ini jalan tanpa biaya
tambahan, tetapi ada batasnya:

- Dokumen config dibatasi 1 MiB. Admin sudah menolak simpan bila estimasi
  ukuran config mencapai 1.000.000 byte.
- Setiap pembaca config mengunduh semua gambar di dalamnya, termasuk foto besar.
- Bukti kas ikut di dokumen transaksi; tidak bisa diberi masa berlaku tautan.

## Kapan pindah

Pindah bila salah satu terjadi: foto/poster sering ditolak karena terlalu besar,
config mendekati batas, atau portal terasa berat di HP jamaah. Tidak perlu
pindah hanya karena "lebih rapi".

## Pilihan

1. **Firebase Storage** — satu project dengan Firestore. Perlu paket Blaze
   (bayar sesuai pakai; kuota gratis harian ada, tetapi kartu harus terdaftar).
   Kelebihan: Rules bisa memakai membership yang sama; bukti kas bisa dibatasi
   hanya bendahara/admin.
2. **Cloudinary** — ada paket gratis, upload dari browser memakai unsigned
   preset. Kelebihan: tanpa kartu. Kekurangan: bukti kas tidak boleh di sana
   (tautan publik), dan preset unsigned harus dibatasi folder/format/ukuran.

Saran: gambar publik (foto, logo, QRIS, poster) boleh Cloudinary atau Storage;
bukti kas tetap data URI atau Storage dengan Rules ketat, jangan tautan publik.

## Langkah migrasi (tanpa memutus data lama)

Field yang sama tetap dipakai (`photoUrl`, `logoUrl`, `qrisImageUrl`,
`imageUrl`, `proofUrl`); isinya berubah dari data URI menjadi tautan https.
Portal dan admin sudah menerima keduanya, jadi tidak ada perubahan kontrak.

1. Aktifkan storage terpilih + Rules/preset. Uji upload dari HP pengurus.
2. Admin: tombol upload mengunggah berkas, menyimpan tautan https ke field yang
   sama. Jalur data URI dipertahankan sebagai cadangan bila upload gagal.
3. Backfill sekali jalan (skrip koordinator, bukan dari browser pengurus):
   baca config/banner/transaksi, unggah data URI yang ada, ganti field dengan
   tautan, tulis audit. Jalankan per dokumen agar bisa diulang aman.
4. Setelah backfill, turunkan batas data URI di admin secara bertahap, lalu
   hapus jalur data URI bila semua gambar sudah berupa tautan.
5. Bukti kas lama: biarkan apa adanya bila memilih Cloudinary; hanya bukti baru
   yang pindah bila Storage aktif.

## Yang tidak berubah

- Nama field dan bentuk dokumen.
- Aturan tautan tersimpan wajib `https://` (data URI hanya untuk gambar upload).
- Backup JSON tetap bisa dipulihkan: tautan dan data URI sama-sama terbaca.
