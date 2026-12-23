# QA Checklist Firebase, Keamanan, dan Integrasi

Status paket ini: rules dan seed dibuat lokal. Rules **belum** diuji dengan Firebase Emulator karena lingkungan Agen 3 tidak memiliki Java dan Firebase CLI. Validasi statis bukan pengganti uji emulator.

## Validasi lokal yang dijalankan Agen 3

- [x] `node validate-static.mjs`
- [x] `node seed.mjs` dalam mode dry-run
- [x] JSON `firebase.json`, indexes, seed, dan `.firebaserc.example` valid
- [x] Tidak ada `allow read, write: if true`
- [ ] Kompilasi rules oleh Firebase CLI/emulator
- [ ] Rules unit test dengan `@firebase/rules-unit-testing`
- [ ] Uji query nyata portal/admin terhadap emulator

## Matriks uji rules wajib

Gunakan mosque `masjid-pilot` dan mosque pembanding `masjid-lain`. Setiap role dibuat sebagai user Auth + membership aktif terpisah.

### Publik anonim

- [ ] GET `meta/config` berhasil.
- [ ] GET `meta/dashboard_summary` berhasil.
- [ ] Query banner `where isActive == true` berhasil; banner draft tidak terbaca.
- [ ] Query event `where isActive == true` berhasil; event draft tidak terbaca.
- [ ] GET/list `friday_officers` berhasil.
- [ ] Query `public_transactions` status `posted` dan `void` berhasil.
- [ ] GET/list `transactions` ditolak.
- [ ] GET/list `pending_infaq` ditolak, termasuk dokumen yang baru dibuat sendiri.
- [ ] GET/list `memberships`, `users`, `audit_logs` ditolak.
- [ ] CREATE `pending_infaq` valid berhasil.
- [ ] CREATE pending ditolak bila amount 0/negatif/desimal/terlalu besar.
- [ ] CREATE pending ditolak bila status bukan `pending`.
- [ ] CREATE pending ditolak bila ada field tambahan, misalnya `reviewedBy`.
- [ ] CREATE pending ditolak bila `mosqueId` tidak sama dengan path.
- [ ] CREATE pending ditolak bila donorName kosong/terlalu panjang atau proofUrl bukan HTTPS/kosong.
- [ ] UPDATE/DELETE pending oleh publik ditolak.
- [ ] Tulis config/banner/event/transaksi oleh publik ditolak.
- [ ] Path acak dan subkoleksi tak dikenal ditolak.

### Admin

- [ ] Membaca dan mengubah config termasuk finance/rekening/QRIS.
- [ ] CRUD banner/event/petugas.
- [ ] Membaca/menulis transaksi asli dan publik.
- [ ] Void transaksi dengan alasan berhasil; delete ditolak.
- [ ] Menyetujui/menolak pending infaq.
- [ ] Mengelola membership pengurus lain.
- [ ] Tidak dapat menonaktifkan/menurunkan role dirinya sendiri.
- [ ] Membaca audit log; update/delete audit log ditolak.
- [ ] Akses ke `masjid-lain` ditolak bila bukan member di sana.

### Bendahara

- [ ] Membaca config, tetapi update config ditolak.
- [ ] Membaca/menulis transaksi asli dan publik.
- [ ] Void transaksi dengan alasan berhasil; delete ditolak.
- [ ] Mengubah dashboard summary.
- [ ] Menyetujui/menolak pending infaq.
- [ ] Mengubah banner/event/petugas ditolak.
- [ ] Membaca membership pengurus lain ditolak.
- [ ] Membaca audit log ditolak.

### Humas

- [ ] Mengubah profil/konten config, banner, event, petugas, TV.
- [ ] Mengubah `finance` pada config ditolak, termasuk rekening/QRIS/saldo awal.
- [ ] Membaca transaksi publik berhasil.
- [ ] Membaca transaksi asli dan pending infaq ditolak.
- [ ] Mengubah dashboard summary ditolak.
- [ ] Mengelola membership ditolak.

### Remaja

- [ ] Membuat banner draft `isActive=false` berhasil.
- [ ] Membuat event draft `isActive=false` berhasil.
- [ ] Mengubah draft milik sendiri tetap tidak aktif berhasil.
- [ ] Mengaktifkan draft ditolak.
- [ ] Mengubah/menghapus draft orang lain ditolak.
- [ ] Menghapus banner/event ditolak.
- [ ] Mengubah config, petugas, kas, pending, membership ditolak.
- [ ] Membaca banner/event draft milik sendiri berhasil melalui membership; publik tetap tidak bisa.

### Integritas keuangan

- [ ] Create transaksi dengan `createdBy` bukan UID sendiri ditolak.
- [ ] Create transaksi status `void` ditolak.
- [ ] Update amount/fundId/date/type transaksi ditolak.
- [ ] Koreksi kategori/deskripsi/metode saat posted berhasil.
- [ ] Void tanpa alasan ditolak.
- [ ] Update transaksi yang sudah void ditolak.
- [ ] Public transaction dengan `donorName`, `proofUrl`, atau `createdBy` ditolak.
- [ ] Public transaction amount/fund/date tidak dapat diubah.
- [ ] Dashboard summary dengan total tidak sama jumlah balances ditolak.
- [ ] Persetujuan pending tanpa transaksi `infaq_{pendingId}` dalam batch yang sama ditolak.
- [ ] Persetujuan pending dengan transaksi deterministik yang amount/fund/reference cocok berhasil.
- [ ] Persetujuan kedua atas pending yang sama ditolak karena status bukan pending.
- [ ] Penolakan pending tanpa alasan ditolak.
- [ ] Audit log dengan `actorUid` orang lain ditolak.

## Uji integrasi portal/admin

- [ ] Portal query banner selalu memakai filter `isActive == true` (saat diperiksa Agen 3 belum; hanya `limit`).
- [ ] Portal query event selalu memakai filter `isActive == true` (saat diperiksa Agen 3 belum; hanya `limit`).
- [ ] Portal query public transactions memakai filter status `posted`/`void` (saat diperiksa Agen 3 belum; hanya `limit`).
- [ ] Admin query membership memakai filter `mosqueId == masjid-pilot` (saat diperiksa Agen 3 belum; query seluruh koleksi).
- [ ] Portal tidak pernah query `transactions` atau `pending_infaq`.
- [ ] Portal menangani Firestore kosong/offline/rules belum deploy dengan data contoh.
- [ ] Admin menulis `createdBy == uid` pada banner/event/petugas/transaksi.
- [ ] Admin menulis `updatedBy == uid` pada config, dashboard summary, dan update transaksi (rules menerima ketiadaannya, tetapi akuntabilitas lebih baik bila selalu ada).
- [ ] Admin menyetujui infaq dalam satu write batch: pending approved + transaksi `infaq_{pendingId}` + public transaction + dashboard summary + audit log.
- [ ] Admin void dalam satu batch: transaksi asli void + public transaction void + dashboard summary + audit log.
- [ ] Admin tidak menawarkan delete transaksi; hanya void beralasan.
- [ ] Admin memvalidasi elemen `finance.bankAccounts`, `boardMembers`, `facilities`, dan nilai boolean `features` sebelum menulis.
- [ ] Upload bukti transfer tidak memakai URL publik permanen tanpa pertimbangan privasi.
- [ ] Form pending infaq memiliki anti-spam di luar rules, misalnya Turnstile/App Check dan batas percobaan di UI.

## Uji operasional sebelum peluncuran

- [ ] Rules dan indexes dideploy dari folder ini oleh koordinator.
- [ ] Seed contoh hanya dijalankan sebelum data asli masuk.
- [ ] Bootstrap admin pertama dan admin cadangan selesai.
- [ ] Email resmi masjid menjadi owner/backup owner project.
- [ ] API key web dibatasi ke domain portal/admin dan API yang diperlukan.
- [ ] Kuota Spark dipantau: reads, writes, deletes, storage, dan Authentication.
- [ ] Backup/export Firestore diuji, termasuk prosedur restore ke project uji.
- [ ] Cloudinary, bila nanti dipakai, memiliki preset upload terbatas dan folder terpisah untuk bukti sensitif.
- [ ] Repo admin diubah private sebelum data/kode sensitif bertambah, dengan catatan salinan publik lama tidak dapat ditarik kembali.
