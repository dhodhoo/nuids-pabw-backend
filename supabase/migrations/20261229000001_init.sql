-- =====================================================================
-- Nuids — Skema basis data (Supabase PostgreSQL)
-- Modul: SD-03 (UC-04 Mencatat Kunjungan) dan SD-06 (UC-06, UC-10, UC-11)
-- Pemetaan tabel mengikuti Tabel L5.31 pada Template Tubes PABW.
-- Jalankan di Supabase: SQL Editor, atau `supabase db push`.
-- Backend NestJS terhubung lewat DATABASE_URL (TLS) sebagai role service.
-- RLS diaktifkan tanpa policy publik: client (anon/authenticated key) tidak
-- dapat membaca/menulis langsung; hanya lapis aplikasi yang boleh mengakses.
-- =====================================================================

CREATE TYPE peran_pengguna AS ENUM ('kader', 'konsulen', 'orang_tua');
CREATE TYPE status_anak AS ENUM ('menunggu_consent', 'menunggu_profil', 'aktif', 'ditangguhkan');
CREATE TYPE status_consent AS ENUM ('menunggu', 'aktif', 'dicabut', 'diajukan_hapus');
CREATE TYPE status_kasus AS ENUM (
  'menunggu_telaah', 'dalam_telaah', 'menunggu_data',
  'menunggu_ukur_ulang', 'siap_diputuskan', 'selesai', 'ditolak'
);
CREATE TYPE growth_alert AS ENUM ('aman', 'pemantauan', 'konsultasi');
CREATE TYPE jenis_kelamin AS ENUM ('L', 'P');
CREATE TYPE cara_ukur AS ENUM ('telentang', 'berdiri');
CREATE TYPE jenis_notifikasi AS ENUM (
  'eskalasi_baru', 'kasus_diterima', 'permintaan_data',
  'pengingat_kunjungan', 'data_tambahan', 'info'
);
CREATE TYPE kanal_notifikasi AS ENUM ('dalam_aplikasi', 'surel');

-- ---------------------------------------------------------------
-- Pengguna, peran, dan Posyandu
-- ---------------------------------------------------------------
CREATE TABLE posyandu (
  id_posyandu uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nama text NOT NULL,
  alamat text,
  kota text,
  dibuat_pada timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE pengguna (
  id_pengguna uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nama text NOT NULL,
  email text NOT NULL UNIQUE,
  kata_sandi_hash text NOT NULL,
  peran peran_pengguna NOT NULL,
  aktif boolean NOT NULL DEFAULT true,
  gagal_login integer NOT NULL DEFAULT 0,
  terkunci_sampai timestamptz,
  dibuat_pada timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE kader (
  id_pengguna uuid PRIMARY KEY REFERENCES pengguna(id_pengguna) ON DELETE CASCADE,
  nip text UNIQUE,
  id_posyandu uuid NOT NULL REFERENCES posyandu(id_posyandu)
);

CREATE TABLE konsulen (
  id_pengguna uuid PRIMARY KEY REFERENCES pengguna(id_pengguna) ON DELETE CASCADE,
  nomor_sip text UNIQUE,
  id_posyandu uuid NOT NULL REFERENCES posyandu(id_posyandu)
);

CREATE TABLE orang_tua (
  id_pengguna uuid PRIMARY KEY REFERENCES pengguna(id_pengguna) ON DELETE CASCADE,
  kontak text
);

-- ---------------------------------------------------------------
-- Anak dan consent
-- ---------------------------------------------------------------
CREATE TABLE anak (
  id_anak uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nik text NOT NULL UNIQUE,
  nama text NOT NULL,
  jenis_kelamin jenis_kelamin NOT NULL,
  tanggal_lahir date NOT NULL,
  nama_ibu text,
  id_posyandu uuid NOT NULL REFERENCES posyandu(id_posyandu),
  id_wali uuid REFERENCES pengguna(id_pengguna),
  alergi text,
  preferensi text,
  anggaran_harian numeric(10, 0),
  status status_anak NOT NULL DEFAULT 'menunggu_consent',
  dibuat_pada timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE consent (
  id_consent uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id_anak uuid NOT NULL REFERENCES anak(id_anak) ON DELETE CASCADE,
  id_wali uuid REFERENCES pengguna(id_pengguna),
  jenis text NOT NULL DEFAULT 'pemrosesan_data',
  status status_consent NOT NULL DEFAULT 'menunggu',
  waktu_diberikan timestamptz,
  waktu_dicabut timestamptz,
  keterangan text,
  dibuat_pada timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------
-- Tabel rujukan z-score (berversi) + kunjungan + hasil gizi
-- ---------------------------------------------------------------
CREATE TABLE tabel_z_score (
  id_versi text NOT NULL,
  indikator text NOT NULL CHECK (indikator IN ('bbu', 'tbu', 'bbtb')),
  jenis_kelamin jenis_kelamin NOT NULL,
  sumber text NOT NULL,
  x_axis text NOT NULL CHECK (x_axis IN ('day', 'length', 'height')),
  start_nilai numeric NOT NULL,
  step_nilai numeric NOT NULL,
  jumlah_baris integer NOT NULL,
  data jsonb NOT NULL,
  dibuat_pada timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id_versi, indikator, jenis_kelamin, x_axis)
);

CREATE TABLE kunjungan (
  id_kunjungan uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id_anak uuid NOT NULL REFERENCES anak(id_anak) ON DELETE CASCADE,
  tanggal_ukur date NOT NULL,
  berat_kg numeric(6, 2) NOT NULL CHECK (berat_kg > 0),
  tinggi_cm numeric(5, 1) NOT NULL CHECK (tinggi_cm > 0),
  cara_ukur cara_ukur NOT NULL DEFAULT 'telentang',
  kondisi text,
  catatan text,
  id_kader uuid REFERENCES pengguna(id_pengguna),
  nilai_dikonfirmasi boolean NOT NULL DEFAULT false,
  dibuat_pada timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_kunjungan_anak_tanggal ON kunjungan (id_anak, tanggal_ukur DESC);

CREATE TABLE hasil_gizi (
  id_hasil uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id_kunjungan uuid NOT NULL UNIQUE REFERENCES kunjungan(id_kunjungan) ON DELETE CASCADE,
  id_versi_tabel text NOT NULL,
  z_bbu numeric(6, 2) NOT NULL,
  z_tbu numeric(6, 2) NOT NULL,
  z_bbtb numeric(6, 2) NOT NULL,
  kategori_bbu text NOT NULL,
  kategori_tbu text NOT NULL,
  kategori_bbtb text NOT NULL,
  status_bbu text NOT NULL,
  status_tbu text NOT NULL,
  status_bbtb text NOT NULL,
  alert growth_alert NOT NULL,
  dihitung_pada timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_hasil_gizi_versi ON hasil_gizi (id_versi_tabel);

-- ---------------------------------------------------------------
-- Rekomendasi gizi & Smart Meal Planner (dipakai modul SD-04 / SD-09)
-- ---------------------------------------------------------------
CREATE TABLE bahan_makanan (
  id_bahan uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nama text NOT NULL,
  harga numeric(10, 0) NOT NULL DEFAULT 0,
  alergen text[] NOT NULL DEFAULT '{}'
);

CREATE TABLE rekomendasi (
  id_rekomendasi uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id_anak uuid NOT NULL REFERENCES anak(id_anak) ON DELETE CASCADE,
  id_kunjungan uuid REFERENCES kunjungan(id_kunjungan),
  isi text NOT NULL,
  sangkalan text,
  status text NOT NULL DEFAULT 'draf' CHECK (status IN ('draf', 'menunggu_validasi', 'terbit', 'ditolak')),
  id_pembuat uuid REFERENCES pengguna(id_pengguna),
  id_validator uuid REFERENCES pengguna(id_pengguna),
  waktu_validasi timestamptz,
  pesan_kader text,
  dibuat_pada timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE menu (
  id_menu uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id_rekomendasi uuid NOT NULL REFERENCES rekomendasi(id_rekomendasi) ON DELETE CASCADE,
  periode text NOT NULL DEFAULT 'harian',
  total_biaya numeric(10, 0) NOT NULL DEFAULT 0
);

CREATE TABLE menu_bahan (
  id_menu uuid NOT NULL REFERENCES menu(id_menu) ON DELETE CASCADE,
  id_bahan uuid NOT NULL REFERENCES bahan_makanan(id_bahan),
  jumlah numeric(6, 2) NOT NULL DEFAULT 1,
  PRIMARY KEY (id_menu, id_bahan)
);

-- ---------------------------------------------------------------
-- Eskalasi kasus dan telaah (SD-06 / SD-07 / SD-08)
-- ---------------------------------------------------------------
CREATE SEQUENCE kasus_eskalasi_seq START WITH 150;

CREATE TABLE kasus_eskalasi (
  id_kasus uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kode text NOT NULL UNIQUE,
  id_anak uuid NOT NULL REFERENCES anak(id_anak) ON DELETE CASCADE,
  id_kunjungan uuid NOT NULL REFERENCES kunjungan(id_kunjungan),
  catatan_klinis text NOT NULL,
  status status_kasus NOT NULL DEFAULT 'menunggu_telaah',
  id_kader uuid NOT NULL REFERENCES pengguna(id_pengguna),
  diajukan_pada timestamptz NOT NULL DEFAULT now(),
  id_konsulen uuid REFERENCES pengguna(id_pengguna),
  diterima_pada timestamptz
);

CREATE UNIQUE INDEX uq_kasus_aktif_per_anak
  ON kasus_eskalasi (id_anak)
  WHERE status NOT IN ('selesai', 'ditolak');
CREATE INDEX idx_kasus_status_masuk ON kasus_eskalasi (status, diajukan_pada);

CREATE TABLE catatan_telaah (
  id_catatan uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id_kasus uuid NOT NULL REFERENCES kasus_eskalasi(id_kasus) ON DELETE CASCADE,
  id_konsulen uuid NOT NULL REFERENCES pengguna(id_pengguna),
  isi text NOT NULL,
  waktu timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE verifikasi_ukur (
  id_verifikasi uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id_kasus uuid NOT NULL REFERENCES kasus_eskalasi(id_kasus) ON DELETE CASCADE,
  id_konsulen uuid NOT NULL REFERENCES pengguna(id_pengguna),
  status text NOT NULL CHECK (status IN ('valid', 'perlu_ukur_ulang')),
  catatan text,
  waktu timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE keputusan_rujuk (
  id_keputusan uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id_kasus uuid NOT NULL UNIQUE REFERENCES kasus_eskalasi(id_kasus) ON DELETE CASCADE,
  id_konsulen uuid NOT NULL REFERENCES pengguna(id_pengguna),
  jenis text NOT NULL CHECK (jenis IN ('rujuk_dsa', 'tangani_posyandu')),
  alasan text NOT NULL,
  instruksi text,
  waktu timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE dokumen_rujukan (
  id_dokumen uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id_keputusan uuid NOT NULL REFERENCES keputusan_rujuk(id_keputusan) ON DELETE CASCADE,
  nomor text NOT NULL UNIQUE,
  tanggal date NOT NULL DEFAULT CURRENT_DATE,
  tujuan text NOT NULL
);

-- ---------------------------------------------------------------
-- Reminder, notifikasi, dan audit log
-- ---------------------------------------------------------------
CREATE TABLE reminder (
  id_reminder uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id_posyandu uuid NOT NULL REFERENCES posyandu(id_posyandu),
  tanggal_posyandu date NOT NULL,
  jam time,
  kanal_email boolean NOT NULL DEFAULT false,
  aktif boolean NOT NULL DEFAULT true,
  dibuat_oleh uuid REFERENCES pengguna(id_pengguna),
  diperbarui_pada timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE notifikasi (
  id_notifikasi uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id_pengguna uuid NOT NULL REFERENCES pengguna(id_pengguna) ON DELETE CASCADE,
  id_kasus uuid REFERENCES kasus_eskalasi(id_kasus) ON DELETE SET NULL,
  jenis jenis_notifikasi NOT NULL DEFAULT 'info',
  kanal kanal_notifikasi NOT NULL DEFAULT 'dalam_aplikasi',
  judul text NOT NULL,
  isi text NOT NULL,
  tautan text,
  status_baca boolean NOT NULL DEFAULT false,
  kunci_dedupe text UNIQUE,
  dibuat_pada timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_notifikasi_pengguna ON notifikasi (id_pengguna, status_baca, dibuat_pada DESC);

CREATE TABLE audit_log (
  id_audit bigserial PRIMARY KEY,
  id_pengguna uuid REFERENCES pengguna(id_pengguna) ON DELETE SET NULL,
  aksi text NOT NULL,
  objek text,
  id_objek text,
  detail jsonb,
  waktu timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_pengguna_waktu ON audit_log (id_pengguna, waktu DESC);

-- ---------------------------------------------------------------
-- Row Level Security: tutup akses langsung dari client Supabase.
-- Backend NestJS memakai koneksi DATABASE_URL (role postgres) sehingga
-- tetap dapat mengakses; anon/authenticated key tidak punya policy.
-- ---------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------
-- Permintaan data tambahan (UC-11 A1): Konsulen meminta data ke Kader,
-- status kasus menjadi Menunggu Data sampai Kader melengkapi.
-- ---------------------------------------------------------------
CREATE TABLE permintaan_data (
  id_permintaan uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id_kasus uuid NOT NULL REFERENCES kasus_eskalasi(id_kasus) ON DELETE CASCADE,
  id_konsulen uuid NOT NULL REFERENCES pengguna(id_pengguna),
  isi text NOT NULL,
  status text NOT NULL DEFAULT 'menunggu' CHECK (status IN ('menunggu', 'dijawab')),
  jawaban_kader text,
  dijawab_oleh uuid REFERENCES pengguna(id_pengguna),
  waktu_dijawab timestamptz,
  dibuat_pada timestamptz NOT NULL DEFAULT now()
);
