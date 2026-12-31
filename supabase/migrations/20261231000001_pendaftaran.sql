-- Pendaftaran mandiri tanpa admin:
--   * Kader mendaftarkan/klaim Posyandu (klaim pertama + ajakan Kader lain untuk verifikasi)
--   * Konsulen mendaftar mandiri lalu mengajukan tautan ke Posyandu (disetujui Kader)
--   * Kader mengundang wali (username, email, no HP) → wali menyetel sandi + consent
--   * Token aktivasi/reset disimpan sebagai hash di tindakan_pengguna.

ALTER TABLE pengguna ADD COLUMN IF NOT EXISTS token_version integer NOT NULL DEFAULT 0;
ALTER TABLE pengguna ADD COLUMN IF NOT EXISTS status_akun text NOT NULL DEFAULT 'aktif';
ALTER TABLE pengguna ADD COLUMN IF NOT EXISTS kontak text;
ALTER TABLE pengguna ALTER COLUMN kata_sandi_hash DROP NOT NULL;

ALTER TABLE posyandu ADD COLUMN IF NOT EXISTS kode_wilayah text;
ALTER TABLE posyandu ADD COLUMN IF NOT EXISTS kelurahan text;
ALTER TABLE posyandu ADD COLUMN IF NOT EXISTS kecamatan text;
ALTER TABLE posyandu ADD COLUMN IF NOT EXISTS puskesmas text;
ALTER TABLE posyandu ADD COLUMN IF NOT EXISTS bukti text;
ALTER TABLE posyandu ADD COLUMN IF NOT EXISTS diklaim_oleh uuid REFERENCES pengguna(id_pengguna) ON DELETE SET NULL;
ALTER TABLE posyandu ADD COLUMN IF NOT EXISTS diklaim_pada timestamptz;
ALTER TABLE posyandu ADD COLUMN IF NOT EXISTS diverifikasi_pada timestamptz;
ALTER TABLE posyandu ADD COLUMN IF NOT EXISTS diverifikasi_oleh uuid REFERENCES pengguna(id_pengguna) ON DELETE SET NULL;

ALTER TABLE kader ALTER COLUMN id_posyandu DROP NOT NULL;
ALTER TABLE kader ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'aktif';
ALTER TABLE kader ADD COLUMN IF NOT EXISTS nik text;
ALTER TABLE kader ADD COLUMN IF NOT EXISTS kontak text;
ALTER TABLE kader ADD COLUMN IF NOT EXISTS bukti text;
ALTER TABLE kader ADD COLUMN IF NOT EXISTS diputuskan_oleh uuid REFERENCES pengguna(id_pengguna) ON DELETE SET NULL;
ALTER TABLE kader ADD COLUMN IF NOT EXISTS diputuskan_pada timestamptz;
ALTER TABLE kader ADD COLUMN IF NOT EXISTS alasan text;
ALTER TABLE kader ADD COLUMN IF NOT EXISTS diverifikasi_pada timestamptz;

ALTER TABLE konsulen ALTER COLUMN id_posyandu DROP NOT NULL;
ALTER TABLE konsulen ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'aktif';
ALTER TABLE konsulen ADD COLUMN IF NOT EXISTS kontak text;
ALTER TABLE konsulen ADD COLUMN IF NOT EXISTS nomor_str text;
ALTER TABLE konsulen ADD COLUMN IF NOT EXISTS spesialisasi text;
ALTER TABLE konsulen ADD COLUMN IF NOT EXISTS institusi text;
ALTER TABLE konsulen ADD COLUMN IF NOT EXISTS bukti text;
ALTER TABLE konsulen ADD COLUMN IF NOT EXISTS masa_berlaku_sip date;
ALTER TABLE konsulen ADD COLUMN IF NOT EXISTS diverifikasi_pada timestamptz;

CREATE TABLE IF NOT EXISTS konsulen_posyandu (
  id_konsulen uuid NOT NULL REFERENCES pengguna(id_pengguna) ON DELETE CASCADE,
  id_posyandu uuid NOT NULL REFERENCES posyandu(id_posyandu) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'menunggu',
  diajukan_pada timestamptz NOT NULL DEFAULT now(),
  diputuskan_pada timestamptz,
  diputuskan_oleh uuid REFERENCES pengguna(id_pengguna) ON DELETE SET NULL,
  alasan text,
  PRIMARY KEY (id_konsulen, id_posyandu)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_posyandu_kode_wilayah ON posyandu (kode_wilayah) WHERE kode_wilayah IS NOT NULL;

CREATE TABLE IF NOT EXISTS kader_ajakan (
  id_ajakan uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id_posyandu uuid NOT NULL REFERENCES posyandu(id_posyandu) ON DELETE CASCADE,
  id_kader uuid NOT NULL REFERENCES pengguna(id_pengguna) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  kedaluwarsa timestamptz NOT NULL,
  dipakai boolean NOT NULL DEFAULT false,
  dibatalkan_pada timestamptz,
  dibuat_oleh uuid REFERENCES pengguna(id_pengguna) ON DELETE SET NULL,
  dibuat_pada timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS undangan_wali (
  id_undangan uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id_anak uuid NOT NULL REFERENCES anak(id_anak) ON DELETE CASCADE,
  id_wali uuid NOT NULL REFERENCES pengguna(id_pengguna) ON DELETE CASCADE,
  id_posyandu uuid NOT NULL REFERENCES posyandu(id_posyandu) ON DELETE CASCADE,
  nama text NOT NULL,
  email text NOT NULL,
  username text NOT NULL,
  kontak text,
  token_hash text NOT NULL UNIQUE,
  kedaluwarsa timestamptz NOT NULL,
  dipakai boolean NOT NULL DEFAULT false,
  dibatalkan_pada timestamptz,
  dibuat_oleh uuid REFERENCES pengguna(id_pengguna) ON DELETE SET NULL,
  dibuat_pada timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tindakan_pengguna (
  id_tindakan uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id_pengguna uuid NOT NULL REFERENCES pengguna(id_pengguna) ON DELETE CASCADE,
  jenis text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  kedaluwarsa timestamptz NOT NULL,
  dipakai boolean NOT NULL DEFAULT false,
  dibuat_pada timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_konsulen_posyandu_status ON konsulen_posyandu (id_posyandu, status);
CREATE INDEX IF NOT EXISTS idx_kader_ajakan_posyandu ON kader_ajakan (id_posyandu, dipakai);
CREATE INDEX IF NOT EXISTS idx_undangan_wali_anak ON undangan_wali (id_anak, dipakai);
CREATE INDEX IF NOT EXISTS idx_tindakan_pengguna_pengguna ON tindakan_pengguna (id_pengguna, jenis);

ALTER TABLE konsulen_posyandu ENABLE ROW LEVEL SECURITY;
ALTER TABLE kader_ajakan ENABLE ROW LEVEL SECURITY;
ALTER TABLE undangan_wali ENABLE ROW LEVEL SECURITY;
ALTER TABLE tindakan_pengguna ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'nuids_app') THEN
    GRANT ALL PRIVILEGES ON TABLE konsulen_posyandu, kader_ajakan, undangan_wali, tindakan_pengguna TO nuids_app;
  END IF;
END $$;
