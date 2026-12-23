# Bootstrap Admin Pertama

Tujuan: membuat satu user Firebase Authentication dan membership admin pertama tanpa membuka celah siapa pun dapat mengangkat dirinya menjadi admin.

Jangan menulis password, OTP, token, atau service-account key di repo, chat, seed, atau dokumen ini.

## Prasyarat

- Project Firebase: `aplikasi-masjid-pilot`.
- Authentication Email/Password sudah aktif.
- Firestore production mode lokasi `asia-southeast2`.
- Rules dari folder ini sudah direview koordinator sebelum deploy.
- Email calon admin adalah email yang benar-benar dikuasai pengurus. Untuk pilot boleh email pribadi sementara, tetapi kepemilikan project tetap harus dipindah/ditambah ke email resmi masjid sebelum peluncuran resmi.

## Cara aman yang disarankan

1. Di Firebase Console, buka **Authentication → Users → Add user**.
2. Masukkan email calon admin. Password dibuat/diketahui calon admin sendiri melalui proses aman; jangan kirim password lewat chat.
3. Catat **User UID** yang dibuat Firebase. UID bukan password, tetapi tetap perlakukan sebagai data internal.
4. Buka **Firestore Database → Data**.
5. Buat koleksi `memberships` bila belum ada.
6. Buat dokumen dengan ID persis:

   ```text
   {uid}_masjid-pilot
   ```

7. Isi field:

   ```json
   {
     "uid": "{uid}",
     "mosqueId": "masjid-pilot",
     "email": "email-admin@example.com",
     "displayName": "Nama Admin",
     "role": "admin",
     "isActive": true,
     "createdAt": "<timestamp server/console>",
     "updatedAt": "<timestamp server/console>"
   }
   ```

8. Bila admin app memakai dokumen profil, buat `users/{uid}`:

   ```json
   {
     "uid": "{uid}",
     "email": "email-admin@example.com",
     "displayName": "Nama Admin",
     "createdAt": "<timestamp server/console>",
     "updatedAt": "<timestamp server/console>"
   }
   ```

9. Login ke admin app memakai email tersebut.
10. Pastikan dashboard terbuka dan role terbaca `admin`.
11. Buat admin cadangan kedua sesegera mungkin agar tidak terkunci bila satu akun hilang.
12. Setelah admin pertama bisa masuk, pengurus lain dibuat melalui modul akun admin. User Auth tetap dibuat terpisah, lalu membership dibuat oleh admin.

## Yang tidak boleh dilakukan

- Jangan membuat rules sementara `allow read, write: if true`.
- Jangan mengizinkan user membuat membership sendiri.
- Jangan memakai satu akun bersama untuk semua pengurus.
- Jangan menyimpan password admin di Firestore. Password dikelola Firebase Authentication.
- Jangan menaruh service-account JSON di repo portal/admin/firebase.

## Bila login berhasil tetapi dashboard menolak

Periksa berurutan:

1. UID di dokumen sama persis dengan UID Authentication.
2. ID dokumen sama persis `{uid}_masjid-pilot`.
3. `mosqueId` adalah `masjid-pilot`.
4. `role` adalah `admin`.
5. `isActive` boolean `true`, bukan string `"true"`.
6. Rules yang terdeploy adalah versi dari folder ini.
7. Admin app membaca path `memberships/{uid}_masjid-pilot`, bukan koleksi lain.
