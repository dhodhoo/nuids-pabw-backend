-- Pisahkan pembuatan akun wali dari tambah anak.
-- 1) Akun wali terdaftar pada satu Posyandu (agar dapat dikelola & dipilih Kader).
ALTER TABLE orang_tua ADD COLUMN IF NOT EXISTS id_posyandu uuid REFERENCES posyandu(id_posyandu) ON DELETE SET NULL;

UPDATE orang_tua ot
   SET id_posyandu = sub.id_posyandu
  FROM (
    SELECT DISTINCT ON (id_wali) id_wali, id_posyandu
      FROM anak
     WHERE id_wali IS NOT NULL
     ORDER BY id_wali, dibuat_pada ASC
  ) sub
 WHERE ot.id_pengguna = sub.id_wali
   AND ot.id_posyandu IS NULL;

CREATE INDEX IF NOT EXISTS idx_orang_tua_posyandu ON orang_tua (id_posyandu);

-- 2) Undangan aktivasi wali tidak lagi wajib terikat ke satu anak
--    (akun wali dapat dibuat lebih dulu, anak ditautkan kemudian).
ALTER TABLE undangan_wali ALTER COLUMN id_anak DROP NOT NULL;
CREATE INDEX IF NOT EXISTS idx_undangan_wali_wali ON undangan_wali (id_wali, dibuat_pada DESC);

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'nuids_app') THEN
    GRANT ALL PRIVILEGES ON TABLE orang_tua, undangan_wali TO nuids_app;
  END IF;
END $$;
