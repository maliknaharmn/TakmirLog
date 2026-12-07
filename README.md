# TakmirLog

> Aplikasi web manajemen jadwal ibadah, pencatatan log pelaksanaan sholat lima waktu, evaluasi pekanan takmir masjid, dan pembaruan jadwal terstruktur berbasis JSON & Gen AI.

![License: MIT](https://img.shields.io/badge/License-MIT-0f766e.svg)
![React](https://img.shields.io/badge/React-19-149eca.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178c6.svg)
![Vite](https://img.shields.io/badge/Vite-8-646cff.svg)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06b6d4.svg)
![Firebase Firestore](https://img.shields.io/badge/Cloud_Firestore-Admin_SDK-ffca28.svg)

---

## Deskripsi Proyek & Tujuan

**TakmirLog** adalah aplikasi operasional masjid (dikembangkan untuk kebutuhan manajemen harian Takmir Masjid Pogung Raya dan mudah diadaptasi untuk masjid lainnya) guna menggantikan pencatatan manual di spreadsheet yang rawan kesalahan rekap.

### Tujuan Utama

1. **Pencatatan Harian yang Cepat**: Memudahkan Ketua Takmir atau pengurus piket mencatat realisasi **Muadzin** (termasuk pembagian *Adzan / Iqomah*) dan **Imam Sholat** (*Imam Utama*, *Badal Terjadwal*, atau *Pengganti / Cover*) langsung sesuai waktu sholat yang sedang berjalan.
2. **Evaluasi Pekanan yang Transparan & Adil**: Menghitung papan skor kedisiplinan anggota Takmir Muda secara otomatis per siklus pekanan (**Jumat–Kamis**) dengan bobot penuh (`±1`) maupun parsial (*split Adzan/Iqomah*, `±0.5`), sambil memisahkan peran Imam Utama/tamu (non-skor) dari petugas Takmir Muda.
3. **Pembaruan Jadwal Induk Tanpa Ketergantungan API AI Berbayar**: Menyediakan *prompt* siap salin untuk Gen AI pilihan pengguna (ChatGPT, Gemini, atau Claude) serta impor berkas/teks **JSON** dengan pratinjau tabel yang dapat disunting sebelum disimpan ke Cloud Firestore.
4. **Keamanan Data Backend-Only**: Seluruh operasi baca/tulis Cloud Firestore dijalankan secara eksklusif dari server/serverless melalui `firebase-admin` dengan aturan *default-deny* di sisi klien (`firestore.rules`) dan autentikasi perangkat berbasis PIN ber-cookie HMAC-SHA256.

### Fitur Utama

- **Deteksi Waktu Sholat Otomatis**: Menentukan hari dan waktu sholat aktif berdasarkan rentang jam yang dapat dikustomisasi, dilengkapi fitur **Uji Jam** untuk simulasi.
- **Rotasi Subuh K1 / K2**: Mendukung pergantian jadwal muadzin Subuh pekan ganjil (`K1`) dan pekan genap (`K2`).
- **Matriks Pekanan Dua Mode**: Tampilan *Matriks Log Harian (Aktual vs Terjadwal)* berkode warna (Hijau, Kuning, Pink, Cyan) yang bisa langsung diklik untuk diedit, serta tampilan *Jadwal Induk & Tugas Tambahan* (*Hadits Subuh*, *MC*, *Poster*, *Streamer*, *Piket*).
- **Dashboard Evaluasi Pekanan**: Rekap skor otomatis dengan formula:
  ```text
  Hasil Akhir = Cover (+1 penuh / +0.5 Adzan atau Iqomah) − (Absen (−1) + Izin/Tuker (−1) + Parsial (−0.5))
  ```
  Dilengkapi mini-tabel *Rincian Parsial (Hanya Adzan / Iqomah)*, *Rincian Cover Pengganti*, dan panel detail riwayat shift per anggota.
- **Update Jadwal via Prompt Gen AI & JSON**: Mendukung impor file `.json` (*drag & drop*) maupun *copy-paste* langsung (termasuk pembersihan otomatis blok kode markdown) dalam format ringkas maupun lengkap.

---

## Demo Proyek & Preview Isi

> **Live Demo:** `[Tambahkan URL Deploy Vercel Anda di sini, mis. https://takmirlog.vercel.app]`  
> Untuk mencoba secara lokal, jalankan `npm run dev` lalu akses `http://localhost:3000` (PIN akses perangkat dapat diatur melalui variabel lingkungan `ACCESS_PIN` di `.env`).

### 1. Layar Muat Aplikasi (Splash Screen)

Tampilan awal saat aplikasi memverifikasi sesi perangkat dan memuat workspace dari Cloud Firestore.

![Layar Muat Aplikasi TakmirLog](docs/assets/01-loading-screen.png)

### 2. Log Hari Ini (Pencatatan Realisasi Sholat & Tugas Tambahan)

Halaman utama untuk mencatat pelaksanaan sholat aktif secara cepat, lengkap dengan tombol *Semua Sesuai Jadwal*, pemilih hari/waktu sholat, rotasi Subuh `K1`/`K2`, mode bagi *Adzan / Iqomah*, status *Imam Utama / Badal / Cover*, serta ringkasan tugas tambahan harian.

![Halaman Log Hari Ini TakmirLog](docs/assets/02-log-hari-ini.png)

### 3. Matriks Pekanan (Aktual vs Terjadwal)

Rekap mingguan 35 slot sholat (7 hari × 5 waktu) dengan kode warna status (**Hijau**: Terlaksana, **Kuning**: Parsial, **Pink**: Absen, **Cyan**: Izin/Tuker). Setiap sel dapat diklik untuk koreksi langsung, dilengkapi sub-tab *Jadwal Induk & Tugas Tambahan*.

![Matriks Pekanan TakmirLog](docs/assets/03-matriks-pekanan.png)

### 4. Dashboard Evaluasi Takmir

Papan skor pekanan untuk 12 Takmir Muda beserta ringkasan shift tercatat, tugas terlaksana, pengurangan skor (*Absen*, *Izin*, *Parsial −0.5*), *Total Cover (+1 / +0.5)*, rincian parsial & cover Adzan/Iqomah, serta detail riwayat per anggota saat baris diklik.

![Dashboard Evaluasi TakmirLog](docs/assets/04-evaluasi-takmir.png)

---

## Struktur Folder & Teknologi

### Struktur Direktori

```text
TakmirLog/
├── api/
│   └── index.ts                    # Entrypoint Vercel Serverless Functions
├── docs/
│   └── assets/                     # Tangkapan layar preview untuk dokumentasi README
│       ├── 01-loading-screen.png
│       ├── 02-log-hari-ini.png
│       ├── 03-matriks-pekanan.png
│       └── 04-evaluasi-takmir.png
├── public/
│   └── assets/
│       └── mpr-logo-green.png      # Logo masjid untuk layar muat (dapat diganti)
├── python/                         # Utilitas opsional ekstraksi foto jadwal via OpenCV + EasyOCR
│   ├── README.md
│   ├── extract_schedule.py
│   └── requirements.txt
├── server/
│   ├── app.ts                      # Express API routes, autentikasi PIN & HMAC cookie
│   ├── firebaseAdmin.ts            # Inisialisasi Firebase Admin SDK & koneksi Firestore
│   └── store.ts                    # Logika baca/tulis workspace, jadwal induk & log pekanan
├── src/
│   ├── components/
│   │   ├── EvaluationView.tsx      # Dashboard evaluasi skor pekanan Takmir Muda
│   │   ├── PersonSelect.tsx        # Dropdown terkelompok (Takmir Muda & Imam/Tamu)
│   │   ├── PinGateView.tsx         # Halaman gerbang verifikasi PIN perangkat
│   │   ├── ScheduleUpdateView.tsx  # Alur 3 langkah Update Jadwal (Prompt Gen AI + JSON + Review)
│   │   ├── SettingsModal.tsx       # Pengaturan rentang jam sholat, roster tamu & kunci perangkat
│   │   ├── TakmirLoadingScreen.tsx # Splash screen animasi memuat aplikasi
│   │   ├── TextShimmerWave.tsx     # Efek teks shimmer untuk layar muat
│   │   ├── TodayQuickLogView.tsx   # Form pencatatan cepat log harian
│   │   └── WeeklyMatrixView.tsx    # Matriks log pekanan & tampilan jadwal induk cetak
│   ├── shared/
│   │   ├── authClient.ts           # Helper fetch API & penyimpanan token perangkat
│   │   ├── evaluation.ts           # Mesin deteksi waktu sholat & kalkulasi skor evaluasi (±1 / ±0.5)
│   │   └── types.ts                # Definisi tipe TypeScript & daftar roster default
│   ├── utils/
│   │   └── scheduleJsonImport.ts   # Generator prompt Gen AI & normalizer JSON dual-format
│   ├── App.tsx                     # Root komponen, navigasi 4 tab & orkestrasi state
│   ├── index.css                   # Konfigurasi Tailwind CSS v4 & tipografi
│   └── main.tsx                    # Entrypoint React DOM
├── .env.example                    # Template variabel lingkungan (tanpa rahasia)
├── eslint.config.js                # Konfigurasi ESLint untuk Firestore Security Rules
├── firestore.rules                 # Aturan keamanan Firestore (default-deny akses klien)
├── index.html                      # Dokumen HTML utama & metadata
├── LICENSE                         # Lisensi MIT
├── package.json                    # Daftar dependensi & skrip NPM
├── server.ts                       # Server pengembangan lokal (Express + Vite middleware)
├── tsconfig.json                   # Konfigurasi TypeScript
├── vercel.json                     # Konfigurasi build & rewrite serverless Vercel
└── vite.config.ts                  # Konfigurasi bundler Vite
```

### Teknologi yang Digunakan

| Lapisan | Teknologi | Peran |
| :--- | :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite 8 | SPA interaktif dengan *type-safety* penuh |
| **Styling & Animasi** | Tailwind CSS 4, Lucide React, Motion | Desain antarmuka bersih, ikon, dan animasi loading |
| **Backend & API** | Express 4, Node.js (`tsx`), Vercel Functions | REST API (`/api/*`), manajemen sesi PIN & bisnis logika |
| **Database** | Cloud Firestore (`firebase-admin`) | Penyimpanan persisten workspace, jadwal induk, dan log pekanan |
| **Keamanan** | HMAC-SHA256 `HttpOnly` Cookie, `firestore.rules` | Akses backend-only & *default-deny* direct client access |
| **Ekstraktor Opsional** | Python, OpenCV, EasyOCR, FastAPI (`python/`) | Ekstraksi jadwal cetak lokal berbasis warna HSV & OCR ke JSON |

---

## Cara Reproduksi dengan Jadwal Sendiri

Anda dapat menjalankan **TakmirLog** untuk masjid atau komunitas Anda sendiri dalam beberapa langkah berikut.

### Prasyarat

- **Node.js** versi `20` atau lebih baru & **npm**
- Akun **Firebase** dengan **Cloud Firestore** aktif
- **Service Account Key** dari Firebase Console (*Project Settings → Service Accounts → Generate New Private Key*)

### 1. Clone Repositori & Pasang Dependensi

```bash
git clone https://github.com/maliknaharmn/TakmirLog.git
cd TakmirLog
npm install --legacy-peer-deps
```

### 2. Siapkan Firebase Firestore & Security Rules

1. Buat proyek baru di [Firebase Console](https://console.firebase.google.com/) dan aktifkan **Cloud Firestore**.
2. Pastikan Service Account memiliki peran **Cloud Datastore User** (`roles/datastore.user`) atau **Firebase Admin SDK Administrator Service Agent**.
3. Terapkan aturan keamanan dari [`firestore.rules`](firestore.rules) di Firebase Console (tab **Firestore Database → Rules**) agar akses langsung dari client SDK diblokir (*default-deny*), sementara backend tetap dapat mengakses via `firebase-admin`.

### 3. Konfigurasi Environment Variables

Salin `.env.example` menjadi `.env`:

```bash
cp .env.example .env
```

Isi variabel berikut di dalam `.env`:

```env
# PIN masuk perangkat Ketua Takmir (ubah sesuai kebutuhan masjid Anda)
ACCESS_PIN="PIN-MASJID-ANDA"

# String acak panjang untuk menandatangani cookie sesi
SESSION_SECRET="ganti-dengan-string-acak-panjang-minimal-32-karakter"

# Proyek & database Cloud Firestore
FIREBASE_PROJECT_ID="id-proyek-firebase-anda"
FIREBASE_DATABASE_ID="(default)"

# Kredensial Firebase Admin Service Account
FIREBASE_CLIENT_EMAIL="firebase-adminsdk-xxxxx@id-proyek-firebase-anda.iam.gserviceaccount.com"
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
```

> **Tips:** Alternatifnya, Anda juga dapat memakai satu variabel `FIREBASE_SERVICE_ACCOUNT_JSON` berisi seluruh JSON Service Account dalam satu baris.

### 4. Jalankan Aplikasi Secara Lokal

```bash
# Mode pengembangan (Express API + Vite HMR di http://localhost:3000)
npm run dev

# Cek tipe TypeScript
npm run lint

# Build produksi
npm run build

# Jalankan hasil build produksi secara lokal
npm start
```

Buka `http://localhost:3000`, lalu masukkan `ACCESS_PIN` yang telah Anda atur di `.env`.

### 5. Mengisi Jadwal & Roster Masjid Anda Sendiri

Tersedia dua cara untuk menyesuaikan jadwal dengan kebutuhan masjid Anda:

#### Opsi A — Langsung dari UI Aplikasi (Direkomendasikan, Tanpa Ubah Kode)

1. Klik tombol **Atur Jam & Roster** pada halaman **Log Hari Ini** untuk menyesuaikan rentang waktu 5 sholat dan daftar Imam/Tamu non-evaluasi.
2. Buka tab **Update Jadwal**:
   - **Dari Foto Jadwal Cetak:** Klik **Salin Prompt Gen AI**, buka ChatGPT / Gemini / Claude, lampirkan foto jadwal cetak masjid Anda lalu tempel *prompt* tersebut untuk mendapatkan output JSON. *(Atau gunakan skrip lokal `python/extract_schedule.py` bila ingin ekstraksi offline.)*
   - **Dari Template JSON Manual:** Klik **Unduh Contoh JSON**, lalu ubah nama petugas di setiap hari (`Senin`–`Ahad`) sesuai jadwal masjid Anda.
3. Unggah berkas `.json` atau tempel langsung teks JSON pada **Langkah 02**, lalu klik **Muat & Tinjau JSON**.
4. Periksa dan koreksi sel jika diperlukan pada tabel pratinjau **Langkah 03**, isi **Label Periode**, pilih rotasi **Subuh K1 / K2**, lalu klik **Terapkan Perubahan Jadwal**.

<details>
<summary>Contoh Struktur JSON Jadwal Ringkas (klik untuk melihat)</summary>

```json
{
  "detectedPeriodLabel": "Jadwal Induk Masjid — Periode Bulan Ini",
  "detectedDates": [],
  "detectedRotationHint": "K1",
  "warnings": [],
  "days": {
    "Senin": {
      "Subuh": { "muadzinK1": "Ahmad", "muadzinK2": "Budi", "imam": "Ust. Hasan", "badal": "Candra" },
      "Dzuhur": { "muadzin": "Dedi", "imam": "Bpk-bpk", "badal": "Eko" },
      "Ashar": { "muadzin": "Ahmad", "imam": "Bpk-bpk", "badal": "Dedi" },
      "Maghrib": { "muadzin": "Budi", "imam": "Ust. Farid", "badal": "Candra" },
      "Isya": { "muadzin": "Eko", "imam": "Ust. Hasan", "badal": "Budi" },
      "extraTasks": {
        "haditsSubuh": "Dedi",
        "mc": [{ "label": "s", "name": "Dedi" }],
        "poster": [{ "label": "", "name": "Eko" }],
        "streamer": [{ "label": "m", "name": "Candra" }],
        "piket": ["Ahmad", "Budi"]
      }
    }
  }
}
```
*(Lengkapi kunci `Selasa`, `Rabu`, `Kamis`, `Jumat`, `Sabtu`, dan `Ahad` dengan struktur yang sama.)*

</details>

#### Opsi B — Kustomisasi Roster Awal & Branding di Source Code

Jika Anda melakukan *fork* untuk inisialisasi awal masjid baru sebelum dokumen pertama dibuat di Firestore:

1. **Daftar Anggota Takmir Muda & Imam/Tamu Default**: Edit `CORE_TAKMIR_DEFAULT` dan `GUEST_IMAMS_DEFAULT` pada [`src/shared/types.ts`](src/shared/types.ts).
2. **Rentang Waktu Sholat & Jadwal Awal**: Edit `DEFAULT_PRAYER_WINDOWS`, `INITIAL_MASTER_SCHEDULE`, dan fungsi inisialisasi `createInitialWorkspace` (hapus `buildSampleNov13Week` jika ingin memulai dari pekan kosong) pada [`server/store.ts`](server/store.ts).
3. **Logo & Branding Masjid**:
   - Ganti gambar logo di `public/assets/mpr-logo-green.png`.
   - Sesuaikan teks muat pada [`src/components/TakmirLoadingScreen.tsx`](src/components/TakmirLoadingScreen.tsx) dan nama masjid pada template *prompt* di [`src/utils/scheduleJsonImport.ts`](src/utils/scheduleJsonImport.ts).

### 6. Deploy ke Vercel

Repositori ini sudah dilengkapi [`vercel.json`](vercel.json) dan entrypoint [`api/index.ts`](api/index.ts):

1. Impor repositori GitHub Anda ke [Vercel](https://vercel.com/).
2. Masukkan seluruh variabel lingkungan dari `.env.example` ke **Project Settings → Environment Variables** di Vercel (`ACCESS_PIN`, `SESSION_SECRET`, `FIREBASE_PROJECT_ID`, `FIREBASE_DATABASE_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`).
3. Deploy — seluruh rute `/api/*` otomatis diarahkan ke Serverless Function dan rute lainnya disajikan sebagai SPA React.

---

## Kontribusi & Lisensi

### Cara Berkontribusi

Kontribusi untuk meningkatkan fitur operasional masjid, dokumentasi, maupun perbaikan bug sangat terbuka:

1. **Fork** repositori ini.
2. Buat branch fitur baru: `git checkout -b feat/nama-fitur`.
3. Lakukan perubahan dan pastikan pemeriksaan lolos:
   ```bash
   npm run lint
   npm run build
   ```
4. Commit perubahan Anda dengan pesan yang jelas: `git commit -m "feat: deskripsi singkat perubahan"`.
5. Push ke branch fork Anda lalu buat **Pull Request**.

Jika menemukan bug atau memiliki saran fitur, silakan buka **GitHub Issue** beserta langkah reproduksinya.

### Lisensi

Proyek ini dilisensikan di bawah **Lisensi MIT** — lihat berkas [`LICENSE`](LICENSE) untuk detail lengkap. Anda bebas menggunakan, memodifikasi, dan mendistribusikan ulang proyek ini untuk masjid maupun komunitas Anda dengan tetap menyertakan pemberitahuan hak cipta dan lisensi.

---

## Catatan Rilis

### `v1.1.0` — Pembersihan Repositori & Dokumentasi Publik
- Penghapusan sisa artefak & konfigurasi bawaan Google AI Studio (`firebase-applet-config.json`, `eng.traineddata`, `bun.lock`, komentar boilerplate `vite.config.ts`).
- Dukungan konfigurasi PIN melalui variabel lingkungan `ACCESS_PIN` serta pembacaan penuh konfigurasi Firebase Admin dari `.env`.
- Penambahan dokumentasi lengkap `README.md`, preview antarmuka (`docs/assets/`), panduan reproduksi jadwal mandiri, dan lisensi MIT (`LICENSE`).

### `v1.0.0` — Rilis Inti TakmirLog
- Migrasi penyimpanan ke **Cloud Firestore** (backend-only via `firebase-admin` + *default-deny* `firestore.rules`) dan dukungan deploy **Vercel Serverless**.
- Pencatatan **Log Hari Ini**, **Matriks Pekanan** (siklus Jumat–Kamis & rotasi Subuh `K1`/`K2`), serta **Dashboard Evaluasi Takmir** dengan skema skor parsial **−0.5** dan cover **+0.5 / +1** untuk pembagian *Adzan / Iqomah*.
- Alur **Update Jadwal** berbasis *prompt* Gen AI dinamis, impor/copy-paste JSON dual-format, dan pratinjau tabel editable.
