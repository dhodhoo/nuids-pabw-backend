export const STATUS_KASUS_LABEL: Record<string, string> = {
  menunggu_telaah: 'Menunggu Telaah',
  dalam_telaah: 'Dalam Telaah',
  menunggu_data: 'Menunggu Data',
  menunggu_ukur_ulang: 'Menunggu Ukur Ulang',
  siap_diputuskan: 'Siap Diputuskan',
  selesai: 'Selesai',
  ditolak: 'Ditolak',
};

export const STATUS_KASUS_AKTIF = [
  'menunggu_telaah',
  'dalam_telaah',
  'menunggu_data',
  'menunggu_ukur_ulang',
  'siap_diputuskan',
];

export const STATUS_ANAK_LABEL: Record<string, string> = {
  menunggu_consent: 'Menunggu Consent',
  menunggu_profil: 'Menunggu Profil',
  aktif: 'Aktif',
  ditangguhkan: 'Ditangguhkan',
};

export const STATUS_INDEKS_LABEL: Record<string, string> = {
  ok: 'Aman',
  warn: 'Perlu Pemantauan',
  danger: 'Perlu Konsultasi',
  over: 'Perlu Pemantauan',
};
