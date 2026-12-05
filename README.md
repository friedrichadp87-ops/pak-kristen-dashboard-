# Dashboard Administrasi & Portal PAK

Aplikasi web statis untuk Dashboard Administrasi dan Portal Pendidikan Agama Kristen.

## Struktur project

- `index.html` — struktur halaman dan komponen UI.
- `css/style.css` — stylesheet utama aplikasi.
- `js/app.js` — logika JavaScript aplikasi, integrasi Firebase, RTDB, dan Gemini.

## Deployment Netlify

- **Build command:** kosongkan.
- **Publish directory:** `.`.
- **Production branch:** `main`.

Setelah repository dihubungkan ke Netlify, setiap push ke `main` akan memicu deployment otomatis.

## Catatan pengembangan

JavaScript tetap dimuat sebagai ES module agar import Firebase dari CDN dan lingkup module tetap sama seperti versi sebelumnya. Fungsi yang dipanggil dari atribut HTML inline tetap diekspos melalui `window` seperti pada kode aplikasi semula. CSS cetak dinamis yang dibentuk oleh JavaScript tetap berada di `js/app.js`; hanya stylesheet dashboard di bagian `<head>` yang dipindahkan ke `css/style.css`.

Jangan menambahkan service-account JSON, kredensial admin, API key server-side, atau ekspor data siswa ke repository. Pastikan akses data dibatasi dengan Firebase Authentication, Firestore Rules, dan RTDB Rules.
