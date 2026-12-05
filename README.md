# Dashboard Administrasi & Portal PAK

Aplikasi web statis satu file (HTML, CSS, dan JavaScript) untuk Dashboard Administrasi dan Portal Pendidikan Agama Kristen.

## File utama

- `index.html` — aplikasi lengkap.

## Menjalankan dan deploy

Aplikasi dapat dijalankan sebagai situs statis. Untuk Netlify, gunakan pengaturan berikut:

- **Build command:** kosongkan
- **Publish directory:** `.`

Hubungkan repository GitHub ke Netlify dengan branch `main` sebagai production branch. Setiap push baru ke `main` akan memicu deployment otomatis.

## Integrasi backend

Aplikasi menggunakan konfigurasi Firebase dan integrasi Gemini yang sudah ada di `index.html`. Pertahankan konfigurasi tersebut saat memindahkan project. Pastikan keamanan data siswa tetap diatur melalui Firebase Authentication, Firestore Rules, dan RTDB Rules.

Jangan menambahkan API key rahasia, service-account JSON, kredensial admin, atau ekspor data siswa ke repository.
