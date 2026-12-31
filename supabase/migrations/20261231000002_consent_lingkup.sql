-- Rincian lingkup consent per anak:
--   * consent menyimpan daftar lingkup yang disetujui (kode katalog di consent-katalog.ts).
--   * Baris lama yang sudah aktif/dicabut/diajukan dianggap menyetujui seluruh lingkup
--     (sebelumnya consent berlaku untuk semua pemrosesan); baris menunggu belum memilih.

ALTER TABLE consent ADD COLUMN IF NOT EXISTS lingkup text[];

UPDATE consent
   SET lingkup = ARRAY['pemrosesan_data', 'telaah_konsulen', 'rekomendasi_gizi', 'pengingat_kunjungan']
 WHERE lingkup IS NULL
   AND status IN ('aktif', 'dicabut', 'diajukan_hapus');
