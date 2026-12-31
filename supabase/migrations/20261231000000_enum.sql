-- Nilai enum notifikasi untuk alur pendaftaran/verifikasi tanpa admin.
ALTER TYPE jenis_notifikasi ADD VALUE IF NOT EXISTS 'tautan_konsulen';
ALTER TYPE jenis_notifikasi ADD VALUE IF NOT EXISTS 'tautan_konsulen_disetujui';
ALTER TYPE jenis_notifikasi ADD VALUE IF NOT EXISTS 'tautan_konsulen_ditolak';
ALTER TYPE jenis_notifikasi ADD VALUE IF NOT EXISTS 'akun_diverifikasi';
ALTER TYPE jenis_notifikasi ADD VALUE IF NOT EXISTS 'kader_baru';
