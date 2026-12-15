# Panel Admin Saja (Tanpa Fitur Kiosk) — Design

## Intent dan alasan
Halaman admin sekarang berbagi shell dengan kiosk: sidebar menampilkan Presensi, Pendaftaran, dan Monitoring walaupun admin sudah login. Pemilik sistem ingin panel admin tampil bersih, hanya berisi fungsi admin, sehingga tidak ada lagi akses ke fitur pendaftaran/presensi dari sesi admin.

## Tujuan
- Saat sesi admin aktif (login sukses atau sesi dipulihkan), sidebar hanya berisi Panel Admin dan tombol keluar admin.
- Tab Presensi, Pendaftaran, dan Monitoring tidak bisa dibuka selama sesi admin.
- Baris welcome beserta quick action (Scan Wajah, Daftar Karyawan, Lihat Riwayat) dan kolom pencarian topbar yang melompat ke Monitoring ikut disembunyikan.
- Logout admin mengembalikan tampilan kiosk seperti semula.

## Non-tujuan
- Tidak membuat halaman/URL admin terpisah.
- Tidak mengubah API, sub-tab admin, atau alur login admin tersembunyi (klik 3x logo).
- Tidak mengubah halaman Pendaftaran untuk mode kiosk biasa.

## Anti-tujuan
- Panel admin tetap menampilkan tab kiosk dalam kondisi apa pun.
- Tab kiosk masih bisa dipanggil lewat `switchTab()` dari pencarian atau tombol lama.

## Batasan
- Satu file frontend: `public/index.html` (vanilla JS, tanpa build step).
- Selector dan id yang sudah ada dipakai ulang; tidak ada framework atau test runner.

## Pendekatan
Terpilih: **class mode pada `<body>`**. `applyAdminMode(active)` menyalakan `body.admin-mode`, CSS menyembunyikan elemen kiosk, dan `switchTab()` menolak tab kiosk ketika `isAdminAuthenticated` true.

Alternatif yang ditolak:
- Halaman `admin.html` terpisah: duplikasi markup panel admin dan perlu route statis baru, di luar permintaan.
- Menyembunyikan hanya tab Pendaftaran: tidak memenuhi "hanya halaman admin".

## Keputusan
- Elemen yang disembunyikan: `#nav-login`, `#nav-register`, `#nav-monitor`, `.welcome-row`, `.topbar-search`.
- `nav-admin` tetap terlihat selama mode admin.
- Sesi dipulihkan setelah refresh langsung membuka Panel Admin.
- `handleAdminUnauthorized()` dan `logoutAdmin()` mematikan mode admin.
