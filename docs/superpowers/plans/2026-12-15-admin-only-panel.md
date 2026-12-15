# Admin-Only Panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sembunyikan seluruh fitur kiosk (Presensi, Pendaftaran, Monitoring) selama sesi admin aktif, sehingga panel admin tampil sendiri.

**Architecture:** Satu class `admin-mode` pada `<body>` mengendalikan visibilitas lewat CSS. Fungsi `applyAdminMode(active)` menyalakan/mematikan class dan visibilitas tombol Panel Admin. `switchTab()` menolak tab kiosk saat `isAdminAuthenticated` true, dan titik masuk/keluar sesi admin memanggil `applyAdminMode()`.

**Tech Stack:** HTML + vanilla JS + CSS di `public/index.html` (Express menyajikan file statis, tanpa build step).

**Spec:** `docs/superpowers/specs/2026-12-15-admin-only-panel-design.md`

## Global Constraints

- Hanya ubah `public/index.html`. Jangan ubah server, API, model, atau sub-tab admin.
- Pertahankan teks, id, dan gaya yang sudah ada; jangan hapus komentar yang tidak terkait.
- Tanpa dependency atau framework baru.
- Login admin tetap tersembunyi: klik 3x logo "Absensuy".

## Review Focus

- Refresh halaman saat token admin masih ada di `sessionStorage`: harus masuk Panel Admin, bukan tetap di kiosk.
- `switchTab()` dipanggil dari elemen tersembunyi (pencarian topbar, quick action, klik logo): tidak boleh membuka tab kiosk selama sesi admin.
- Logout admin: tab kiosk dan quick action kembali terlihat, halaman Presensi aktif.
- Token admin kedaluwarsa (401): mode admin mati dan kembali ke login admin.
- Login dengan akun non-admin: mode admin tidak aktif.

---

### Task 1: CSS dan `applyAdminMode()`

**Files:**
- Modify: `public/index.html` (blok `<style>` sekitar baris 1146; fungsi baru setelah `handleAdminUnauthorized` sekitar baris 1755)

**Interfaces:**
- Produces: `applyAdminMode(active: boolean) -> void` — menyalakan `body.admin-mode` dan mengatur `#nav-admin.style.display` (`flex` saat true, `none` saat false).

- [ ] **Step 1: Tambah aturan CSS sebelum komentar `/* Compatibility Shim for Modal */`**

```css
        /* Mode Admin: sembunyikan seluruh fitur kiosk */
        body.admin-mode #nav-login,
        body.admin-mode #nav-register,
        body.admin-mode #nav-monitor,
        body.admin-mode .welcome-row,
        body.admin-mode .topbar-search {
            display: none !important;
        }
```

- [ ] **Step 2: Tambah fungsi setelah `handleAdminUnauthorized()`**

```js
        // Aktifkan/matikan tampilan khusus admin (kiosk disembunyikan)
        function applyAdminMode(active) {
            document.body.classList.toggle('admin-mode', active);
            const navAdmin = document.getElementById('nav-admin');
            if (navAdmin) navAdmin.style.display = active ? 'flex' : 'none';
        }
```

- [ ] **Step 3: Pakai `applyAdminMode()` di `handleAdminUnauthorized()`**

Ganti dua baris yang menonaktifkan `#nav-admin` dengan satu panggilan, dengan urutan: token dihapus, flag false, `applyAdminMode(false)`, `showNotice(...)`, `switchTab('admin-login')`.

- [ ] **Step 4: Cek sintaks**

Run: `node -e "const fs=require('fs');const h=fs.readFileSync('public/index.html','utf8');const m=[...h.matchAll(/<script>([\s\S]*?)<\/script>/g)].pop();new Function(m[1]);console.log('OK')"`

Expected: `OK`

- [ ] **Step 5: Commit**

```bash
git add public/index.html docs/superpowers/specs/2026-12-15-admin-only-panel-design.md docs/superpowers/plans/2026-12-15-admin-only-panel.md
git commit -m "feat: add admin-only display mode"
```

### Task 2: Guard `switchTab()` dan titik masuk/keluar sesi admin

**Files:**
- Modify: `public/index.html` (fungsi `switchTab` sekitar baris 1873; `restoreAdminSession` baris 1758; `submitAdminLogin` baris 1808; `logoutAdmin` baris 1850)

**Interfaces:**
- Consumes: `applyAdminMode(active)` dari Task 1.
- Produces: perilaku navigasi admin-only; tidak ada fungsi baru.

- [ ] **Step 1: Tambah guard di awal `switchTab()`**

Setelah pengecekan `if (tabId === 'admin' && !isAdminAuthenticated)`, tambahkan:

```js
            if (isAdminAuthenticated && tabId !== 'admin' && tabId !== 'admin-login') {
                tabId = 'admin';
            }
```

- [ ] **Step 2: Update `restoreAdminSession()`**

Di cabang sukses (`data.data.role === 'admin'`), ganti dua baris visibilitas `#nav-admin` dengan `applyAdminMode(true);` lalu `switchTab('admin');`. Cabang gagal dan `catch` tidak berubah.

- [ ] **Step 3: Update `submitAdminLogin()`**

Di cabang sukses, ganti dua baris visibilitas `#nav-admin` dengan `applyAdminMode(true);`. `switchTab('admin')` yang sudah ada tetap.

- [ ] **Step 4: Update `logoutAdmin()`**

Ganti dua baris visibilitas `#nav-admin` dengan `applyAdminMode(false);`, tetap sebelum `switchTab('login')`.

- [ ] **Step 5: Cek sintaks**

Run: `node -e "const fs=require('fs');const h=fs.readFileSync('public/index.html','utf8');const m=[...h.matchAll(/<script>([\s\S]*?)<\/script>/g)].pop();new Function(m[1]);console.log('OK')"`

Expected: `OK`

- [ ] **Step 6: Commit**

```bash
git add public/index.html
git commit -m "feat: restrict kiosk tabs during admin session"
```

### Task 3: Verifikasi manual di browser

**Files:**
- Tidak ada perubahan file.

- [ ] **Step 1: Jalankan server**

Run: `npm start` (dari `C:\Users\Yoga 2 in 1\Documents\attendance_system\attendance_system`)

- [ ] **Step 2: Cek alur admin**

Buka `http://localhost:3000`, klik logo 3x, login admin. Periksa: sidebar hanya Panel Admin, tidak ada Presensi/Pendaftaran/Monitoring, welcome dan quick action hilang, kolom pencarian topbar hilang, sub-tab admin tetap berfungsi.

- [ ] **Step 3: Cek refresh dan logout**

Refresh halaman: tetap di Panel Admin. Klik "Kunci / Keluar Admin": sidebar kiosk, welcome, pencarian, dan tab Presensi kembali.

- [ ] **Step 4: Cek akun non-admin**

Logout, login dengan akun karyawan lewat form admin: ditolak dan mode admin tidak aktif.
