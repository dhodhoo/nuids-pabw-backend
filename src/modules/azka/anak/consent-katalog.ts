// Katalog lingkup (cakupan) consent yang diberikan Orang Tua/Wali untuk anak.
// Dipakai backend untuk menyimpan pilihan (`consent.lingkup`) dan untuk
// menjelaskan rincian consent di halaman /wali/consent serta detail anak Kader.

export interface LingkupConsent {
  kode: string;
  judul: string;
  deskripsi: string;
  dataPribadi: string[];
  penerima: string;
  wajib: boolean;
  tanpaConsent: string;
}

export const KATALOG_CONSENT: LingkupConsent[] = [
  {
    kode: 'pemrosesan_data',
    judul: 'Pengolahan data pertumbuhan anak',
    deskripsi:
      'Mencatat identitas anak dan hasil pengukuran (berat badan, tinggi badan, tanggal ukur) untuk menghitung status gizi, grafik pertumbuhan, dan riwayat kunjungan.',
    dataPribadi: [
      'Nama & NIK anak',
      'Tanggal lahir & jenis kelamin',
      'Nama ibu',
      'Berat badan & tinggi badan',
      'Tanggal ukur & catatan Kader',
    ],
    penerima: 'Kader Posyandu',
    wajib: true,
    tanpaConsent:
      'Kunjungan tidak dapat dicatat, grafik dan riwayat pertumbuhan tidak dapat ditampilkan.',
  },
  {
    kode: 'telaah_konsulen',
    judul: 'Telaah Konsulen & dokumen rujukan',
    deskripsi:
      'Mengirim hasil ukur dan riwayat kunjungan ke Konsulen Posyandu bila anak memerlukan tindak lanjut, serta membuat dokumen rujukan digital ke Dokter Spesialis Anak (DSA) bila diputuskan.',
    dataPribadi: [
      'Identitas anak',
      'Hasil ukur & z-score',
      'Riwayat kunjungan',
      'Catatan Kader',
      'Keputusan & dokumen rujukan',
    ],
    penerima: 'Konsulen Posyandu (Dokter Spesialis Anak)',
    wajib: true,
    tanpaConsent:
      'Kasus yang memerlukan tindak lanjut tidak dapat ditelaah Konsulen dan rujukan tidak dapat dibuat.',
  },
  {
    kode: 'rekomendasi_gizi',
    judul: 'Rekomendasi gizi & Smart Meal Planner',
    deskripsi:
      'Menyusun saran gizi dan menu harian berdasarkan alergi, preferensi makanan, dan anggaran harian anak. Draf diperiksa Konsulen sebelum ditampilkan kepada Anda.',
    dataPribadi: ['Alergi makanan', 'Preferensi makanan', 'Anggaran harian', 'Status gizi anak'],
    penerima: 'Kader Posyandu & Konsulen Posyandu',
    wajib: false,
    tanpaConsent:
      'Kader tidak dapat menyusun rekomendasi gizi dan menu harian; saran gizi tidak ditampilkan di aplikasi.',
  },
  {
    kode: 'pengingat_kunjungan',
    judul: 'Pengingat jadwal Posyandu',
    deskripsi:
      'Mengirim pengingat jadwal Posyandu H-3 (tiga hari sebelumnya) dan H-0 (hari pelaksanaan) melalui notifikasi dalam aplikasi serta surel/nomor HP yang terdaftar.',
    dataPribadi: ['Nama wali', 'Email & nomor HP', 'Nama anak', 'Jadwal Posyandu'],
    penerima: 'Anda sendiri (Orang Tua/Wali)',
    wajib: false,
    tanpaConsent:
      'Anda tidak menerima pengingat H-3/H-0 lewat notifikasi maupun surel; jadwal Posyandu tetap tampil di beranda aplikasi.',
  },
];

export const SEMUA_KODE_CONSENT: string[] = KATALOG_CONSENT.map((item) => item.kode);
export const KODE_CONSENT_WAJIB: string[] = KATALOG_CONSENT.filter((item) => item.wajib).map((item) => item.kode);

/** Rapikan pilihan lingkup dari input: hanya kode yang dikenal, urut sesuai katalog. */
export function normalisasiLingkup(masuk: string[] | null | undefined): string[] {
  if (!masuk) return [...SEMUA_KODE_CONSENT];
  const dipilih = new Set(masuk);
  return KATALOG_CONSENT.filter((item) => dipilih.has(item.kode)).map((item) => item.kode);
}

export function lingkupLengkap(masuk: string[]): boolean {
  return KODE_CONSENT_WAJIB.every((kode) => masuk.includes(kode));
}
