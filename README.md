# 9Router & Antigravity Auto-Starter

<p align="center">
  <img src="./social-preview.png" alt="9Router & Antigravity Auto-Starter Preview Banner" width="100%" />
</p>

Otomatisasi one-click (**Start / Stop Toggle**) untuk menjalankan maupun menghentikan **9Router**, melakukan bypass login password dashboard, mengaktifkan/menonaktifkan **MITM Proxy** (Port 443), memastikan DNS redirection untuk **Google Antigravity** aktif, serta mengubah ikon shortcut Desktop secara otomatis menjadi indikator **Stop** saat layanan menyala.

---

## 🚀 Latar Belakang Masalah & Solusi

### Masalah Sebelumnya
1. Pengguna harus menjalankan shortcut 9Router dan menyetujui prompt Administrator (UAC).
2. CMD langsung tertutup sebelum layanan MITM siap.
3. Pengguna terpaksa membuka browser ke `http://localhost:20128/dashboard/mitm`.
4. Harus mengetik password login dashboard secara manual.
5. Harus menunggu indikator MITM Proxy dan DNS Antigravity menyala hijau (*Running*), serta tidak ada indikator visual langsung di Desktop apakah MITM sedang aktif atau mati.

### Solusi Otomatisasi
* **Tanpa Buka Browser**: Semua komunikasi dilakukan via API internal lokal 9Router.
* **Bypass Password**: Menggunakan token internal CLI (`x-9r-cli-token`) serta mengatur `requireLogin: false` sehingga dashboard bebas diakses kapan saja tanpa prompt login.
* **Aktivasi MITM Otomatis**: Menjalankan MITM Server di port 443 dengan API Key aktif dan flag `forceKillPort443: true` untuk membebaskan port jika sebelumnya tertahan.
* **Verifikasi DNS & Sertifikat**: Mengaktifkan redirection `cloudcode-pa.googleapis.com -> 127.0.0.1` dan memverifikasi sertifikat Root CA.
* **Ikon Desktop Dinamis (Start / Stop Toggle)**:
  * Saat MITM Proxy & DNS berhasil menyala, ikon shortcut di Desktop otomatis berubah menjadi **ikon Stop** ([`icon-stop.ico`](icon-stop.ico)) disertai refresh Windows Shell (`SHChangeNotify`).
  * Saat shortcut ber-ikon Stop diklik kembali, program otomatis menonaktifkan DNS Antigravity, mematikan MITM Proxy, menghentikan proses background 9Router (web server & tray), dan mengembalikan ikon Desktop ke ikon normal ([`icon.ico`](icon.ico)).
* **Auto-Close CMD**: CMD menampilkan progres langkah demi langkah (1/4 hingga 4/4), lalu otomatis menutup sendiri dalam 3 detik setelah selesai.

---

## 📁 Struktur File

| File | Deskripsi |
| :--- | :--- |
| [`9Router.cmd`](9Router.cmd) | Batch script launcher utama dengan auto-elevation Administrator dan pendeteksi Node.js di sistem. |
| [`auto-mitm.js`](auto-mitm.js) | Engine otomatisasi Node.js untuk toggle Start/Stop 9Router & MITM, autentikasi CLI, bypass password, health check, dan update ikon shortcut Desktop. |
| [`social-preview.png`](social-preview.png) | Banner social preview resmi (Open Graph / GitHub 1280x640). |
| [`generate_social_preview.py`](generate_social_preview.py) | Script generator otomatis untuk membuat gambar og:image via Microsoft Edge Headless. |
| [`9Router.lnk`](9Router.lnk) | Shortcut Windows praktis siap pakai untuk disalin ke Desktop atau Taskbar. |
| [`icon.ico`](icon.ico) / [`icon.png`](icon.png) | Aset ikon normal saat 9Router / MITM dalam keadaan mati (siap dijalankan). |
| [`icon-stop.ico`](icon-stop.ico) / [`icon-stop.png`](icon-stop.png) | Aset ikon Stop saat 9Router & MITM sedang aktif berjalan (klik lagi untuk mematikan). |
| [`.gitignore`](.gitignore) | Mengabaikan file sistem sementara dan log runtime. |

---

## ⚙️ Tahapan Kerja Otomatisasi

```text
[Double-Click 9Router.cmd / Shortcut Desktop]
          │
          ▼
[Auto-Elevate Administrator (UAC)]
          │
          ▼
[1/4] Cek Status Live 9Router (Port 20128) & MITM Proxy
          │
          ├──► Jika MITM MATI (Mode START):
          │      ├── Start 9router.cmd --tray (jika belum aktif)
          │      ├── [2/4] Bypass Password (PATCH requireLogin: false)
          │      ├── [3/4] Start MITM (Port 443), Trust CA, & Enable DNS Antigravity
          │      └── [4/4] Verifikasi MITM Siap ──► Ubah Ikon Desktop jadi STOP
          │
          └──► Jika MITM AKTIF (Mode STOP):
                 ├── [2/4] Disable DNS Antigravity & Stop MITM Proxy (Bebaskan Port 443)
                 ├── [3/4] Matikan Proses 9Router (Web Server & Tray)
                 └── [4/4] Kembalikan Ikon Desktop ke Normal
          │
          ▼
[SUKSES] CMD otomatis tertutup dalam 3 detik!
```

---

## 📋 Prasyarat

1. **Sistem Operasi**: Windows 10 / 11 dengan hak Administrator.
2. **Node.js**: Terinstal di sistem (dapat diakses via PATH / command prompt).
3. **9Router CLI**: Terinstal secara global (`npm i -g 9router`).

---

## 💻 Cara Penggunaan

1. Salin atau gunakan shortcut [`9Router.lnk`](9Router.lnk) di **Desktop**, lalu double-klik.
2. Klik **Yes** pada dialog User Account Control (UAC) Windows.
3. Perhatikan status progres di jendela terminal (sekitar 2–4 detik) hingga muncul `[SUKSES]` dan jendela menutup otomatis.
4. Ikon shortcut di Desktop akan berubah menjadi **ikon Stop** menandakan MITM Proxy aktif dan **Google Antigravity** siap digunakan!
5. Jika sudah selesai menggunakan dan ingin mematikan MITM + 9Router, cukup double-klik kembali shortcut **ikon Stop** di Desktop — layanan akan dimatikan dan ikon akan kembali normal.

---

## 👨‍💻 Pengembang

Dikembangkan dengan ❤️ oleh [ADR Programming](https://www.instagram.com/adr_programming/)
