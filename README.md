# Nuids Backend

REST API **Nuids — Pemantauan Gizi Anak Posyandu** (NestJS 11 + PostgreSQL/Supabase).
Melayani tiga peran: Kader Posyandu, Konsulen, dan Orang Tua/Wali.

## Fitur

- **Autentikasi & RBAC** — login username/email/NIP, kunci 15 menit setelah 5 kali gagal, lupa/reset kata sandi sekali pakai, sesi JWT dengan `token_version`.
- **Pendaftaran mandiri tanpa admin** — Kader mengklaim Posyandu (klaim pertama + ajakan Kader lain) atau bergabung lewat ajakan; Konsulen mendaftar dengan data SIP/STR lalu mengajukan tautan ke Posyandu untuk disetujui Kader; Kader mengundang wali lewat username/email/HP untuk aktivasi kata sandi dan consent.
- **Data anak & consent** — daftar/tambah/ubah anak, consent per lingkup (pengolahan data, telaah Konsulen, rekomendasi gizi, pengingat kunjungan), pencabutan, permintaan hapus data, dan pemrosesan hapus oleh Kader.
- **Kunjungan & z-score** — pencatatan BB/TB, perhitungan z-score BB/U, TB/U, BB/TB (WHO/Permenkes 2/2020), Growth Alert, grafik pertumbuhan, deteksi nilai janggal.
- **Eskalasi & telaah** — Kader mengajukan eskalasi, Konsulen menerima kasus, menulis catatan, meminta data tambahan, memverifikasi hasil ukur (`valid` / `perlu_ukur_ulang`), menetapkan keputusan (`rujuk_dsa` / `tangani_posyandu`), dan dokumen rujukan PDF.
- **Rekomendasi gizi** — draf rekomendasi + Smart Meal Planner bebas alergen & dalam anggaran (mode `mock` lokal deterministik atau DeepSeek bila dikonfigurasi), alur kirim → validasi Konsulen → terbit/tolak.
- **Reminder kunjungan** — jadwal Posyandu H-3/H-0, notifikasi dalam aplikasi + email (mode `mock` atau Resend), tugas internal terjadwal.
- **Wali & laporan** — dashboard wali (grafik, riwayat, saran, dokumen), daftar anak binaan Konsulen, laporan bulanan + ekspor CSV.
- **Notifikasi & audit log** — notifikasi dalam aplikasi untuk semua peran dan catatan audit aksi penting.

## Menjalankan lokal

```bash
npm install
cp .env.example .env      # isi DATABASE_URL, JWT_SECRET, CRON_SECRET, dll.
npm run start:dev         # http://localhost:3000/api
```

Database: Supabase PostgreSQL (Session pooler) dengan role aplikasi `nuids_app`.
Migrasi SQL ada di `supabase/migrations/` (urut nama berkas) dan dapat dijalankan dengan `npm run migrate`
(butuh role pemilik) atau lewat Supabase SQL Editor.

```bash
npm run migrate           # terapkan semua migrasi
npm run seed              # isi data demo (mengosongkan tabel domain)
```

### Variabel lingkungan penting

| Variabel | Keterangan |
|---|---|
| `DATABASE_URL` | Connection string PostgreSQL/Supabase (Session pooler, user `nuids_app.<ref>`) |
| `DATABASE_SSL` | `true` untuk Supabase |
| `JWT_SECRET` | String acak panjang untuk menandatangani token JWT |
| `JWT_EXPIRES_SECONDS` | Umur token (default `43200`) |
| `CRON_SECRET` | Rahasia endpoint tugas internal (`Authorization: Bearer <secret>` dari Vercel Cron) |
| `CORS_ORIGIN` | Origin frontend yang diizinkan, pisahkan koma |
| `APP_TIMEZONE` | Zona waktu tanggal Posyandu (default `Asia/Jakarta`) |
| `DEMO_PASSWORD` | Kata sandi akun demo saat seed (default `nuids123`) |
| `FRONTEND_URL` | URL frontend untuk tautan undangan/aktivasi/reset di email |
| `EMAIL_MODE` | `mock` (default) atau `resend` |
| `RESEND_API_KEY`, `EMAIL_FROM` | Dipakai bila `EMAIL_MODE=resend` |
| `DEEPSEEK_MODE` | `mock` (default) atau `api` |
| `DEEPSEEK_API_KEY`, `DEEPSEEK_MODEL`, `DEEPSEEK_TIMEOUT_MS` | Dipakai bila `DEEPSEEK_MODE=api` |
| `ALLOW_DEV_RESET_TOKEN` | `true` hanya untuk demo lokal; jangan aktif di produksi |

### Akun demo (setelah `npm run seed`)

Kata sandi semua akun demo: `nuids123`.

| Peran | Username | Email |
|---|---|---|
| Kader Posyandu Melati | `rina.kader` | `kader@nuids.test` |
| Kader Posyandu Mawar | `budi.kader` | `kader2@nuids.test` |
| Konsulen Posyandu Melati | `ratna.konsulen` | `konsulen@nuids.test` |
| Konsulen Posyandu Mawar | `andi.konsulen` | `konsulen2@nuids.test` |
| Wali Aisyah | `sari.wali` | `wali.aisyah@nuids.test` |
| Wali Rizky | `rizky.wali` | `wali.rizky@nuids.test` |
| Kader menunggu ajakan | `dina.kader` | `kader3@nuids.test` |
| Konsulen menunggu tautan | `bayu.konsulen` | `konsulen3@nuids.test` |

## Script

- `npm run start:dev` — server pengembangan NestJS.
- `npm run build` — kompilasi TypeScript ke `dist/`.
- `npm run start:prod` — jalankan hasil build (`node dist/src/main.js`).
- `npm test` — unit test kalkulator z-score.
- `npm run test:e2e` — e2e test HTTP dengan PGlite (menjalankan semua migrasi).
- `npm run migrate` — terapkan migrasi SQL ke `DATABASE_URL`.
- `npm run seed` — seed data demo.

## Deploy ke Vercel

Repo ini siap di-import langsung ke Vercel (root directory = root repo).

1. Import repo `nuids-pabw-backend` di Vercel.
2. Framework preset: **Other** (tanpa build command khusus; `vercel.json` sudah menunjuk `api/index.ts` dengan `@vercel/node`).
3. Isi environment variables: `DATABASE_URL`, `DATABASE_SSL=true`, `JWT_SECRET`, `CRON_SECRET`, `CORS_ORIGIN=https://<domain-frontend>`, `FRONTEND_URL=https://<domain-frontend>`, `APP_TIMEZONE=Asia/Jakarta`, `EMAIL_MODE=mock`, `DEEPSEEK_MODE=mock` (atau isi kunci Resend/DeepSeek bila ingin nyata), `ALLOW_DEV_RESET_TOKEN=false`.
4. Deploy. Semua request diteruskan ke `api/index.ts`; endpoint health: `GET https://<domain>/api/health`.
5. Cron di `vercel.json` memanggil `/api/internal/tasks/reminder-kunjungan` dan `/api/internal/tasks/eskalasi-tertunda` setiap hari pukul 23.00 UTC (06.00 WIB). Vercel mengirim `Authorization: Bearer <CRON_SECRET>`.

Catatan:
- `vercel.json` menyertakan berkas font & data `pdfkit` (`includeFiles`) agar pembuatan PDF rujukan tetap berfungsi di fungsi serverless.
- Jangan jalankan `npm run seed` pada database produksi.

## Struktur

```
api/index.ts            entry point serverless Vercel
src/
  main.ts, bootstrap.ts, app.module.ts
  core/                 common, auth, database, audit, notifications, email
  modules/
    azka/               auth, anak, keputusan
    fasya/              rekomendasi, wali
    hekal/              reminder, telaah, konsulen
    ridho/              zscore, kunjungan, kader, eskalasi
scripts/                migrate.ts, seed-demo.ts, generate-lms.py
supabase/migrations/    skema SQL + seed LMS WHO
test/                   unit/e2e test
```
