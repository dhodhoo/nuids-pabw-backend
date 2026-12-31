-- Nuids — migrasi aplikasi lengkap (FR-01..FR-12).
-- Tambahan kolom/tabel untuk auth username+reset, rekomendasi gizi, menu per waktu makan,
-- verifikasi/keputusan, dan sequence dokumen rujukan.

ALTER TABLE pengguna ADD COLUMN IF NOT EXISTS username text;
CREATE UNIQUE INDEX IF NOT EXISTS uq_pengguna_username
  ON pengguna (lower(username)) WHERE username IS NOT NULL;

ALTER TABLE rekomendasi ADD COLUMN IF NOT EXISTS alasan_penolakan text;
ALTER TABLE rekomendasi ADD COLUMN IF NOT EXISTS catatan_keterbatasan text;
ALTER TABLE rekomendasi ADD COLUMN IF NOT EXISTS sumber text NOT NULL DEFAULT 'ai';
ALTER TABLE rekomendasi ADD COLUMN IF NOT EXISTS diperbarui_pada timestamptz NOT NULL DEFAULT now();

ALTER TABLE menu ADD COLUMN IF NOT EXISTS waktu_makan text;
ALTER TABLE menu ADD COLUMN IF NOT EXISTS nama text;
ALTER TABLE menu ADD COLUMN IF NOT EXISTS alasan_gizi text;

ALTER TABLE bahan_makanan ADD COLUMN IF NOT EXISTS kategori text;
ALTER TABLE bahan_makanan ADD COLUMN IF NOT EXISTS satuan text;
ALTER TABLE bahan_makanan ADD COLUMN IF NOT EXISTS keterangan text;

ALTER TABLE kasus_eskalasi ADD COLUMN IF NOT EXISTS selesai_pada timestamptz;

CREATE SEQUENCE IF NOT EXISTS dokumen_rujukan_seq START WITH 87;

CREATE TABLE IF NOT EXISTS reset_kata_sandi (
  id_reset uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id_pengguna uuid NOT NULL REFERENCES pengguna(id_pengguna) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  kedaluwarsa timestamptz NOT NULL,
  dipakai boolean NOT NULL DEFAULT false,
  dibuat_pada timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reset_kata_sandi_pengguna ON reset_kata_sandi (id_pengguna);
CREATE INDEX IF NOT EXISTS idx_rekomendasi_anak_dibuat ON rekomendasi (id_anak, dibuat_pada DESC);
CREATE INDEX IF NOT EXISTS idx_menu_rekomendasi ON menu (id_rekomendasi);
CREATE INDEX IF NOT EXISTS idx_consent_anak_dibuat ON consent (id_anak, dibuat_pada DESC);
CREATE INDEX IF NOT EXISTS idx_reminder_posyandu_aktif ON reminder (id_posyandu, aktif);
CREATE INDEX IF NOT EXISTS idx_verifikasi_kasus_waktu ON verifikasi_ukur (id_kasus, waktu DESC);

ALTER TABLE reset_kata_sandi ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'nuids_app') THEN
    GRANT ALL PRIVILEGES ON TABLE reset_kata_sandi TO nuids_app;
    GRANT USAGE, SELECT ON SEQUENCE dokumen_rujukan_seq TO nuids_app;
  END IF;
END $$;
