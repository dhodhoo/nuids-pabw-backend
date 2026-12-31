-- Tambahan nilai enum notifikasi untuk fitur lengkap (SD-02/04/05/07/08).
-- Dipisah dari migrasi lain agar nilai enum baru tidak dipakai dalam transaksi yang sama.
ALTER TYPE jenis_notifikasi ADD VALUE IF NOT EXISTS 'consent_request';
ALTER TYPE jenis_notifikasi ADD VALUE IF NOT EXISTS 'consent_aktif';
ALTER TYPE jenis_notifikasi ADD VALUE IF NOT EXISTS 'consent_dicabut';
ALTER TYPE jenis_notifikasi ADD VALUE IF NOT EXISTS 'permintaan_hapus';
ALTER TYPE jenis_notifikasi ADD VALUE IF NOT EXISTS 'rekomendasi_diajukan';
ALTER TYPE jenis_notifikasi ADD VALUE IF NOT EXISTS 'rekomendasi_terbit';
ALTER TYPE jenis_notifikasi ADD VALUE IF NOT EXISTS 'rekomendasi_ditolak';
ALTER TYPE jenis_notifikasi ADD VALUE IF NOT EXISTS 'ukur_ulang';
ALTER TYPE jenis_notifikasi ADD VALUE IF NOT EXISTS 'keputusan_rujukan';
