export type Indikator = 'bbu' | 'tbu' | 'bbtb';
export type JenisKelamin = 'L' | 'P';
export type AlertLevel = 'aman' | 'pemantauan' | 'konsultasi';
export type StatusToken = 'ok' | 'warn' | 'danger' | 'over';

// Data LMS: rows[i] = [L, M, S] untuk x = start + i * step.
export interface LmsTable {
  xAxis: 'day' | 'length' | 'height';
  start: number;
  step: number;
  rows: number[][];
}

export interface LmsTables {
  versi: string;
  tabel: Record<string, LmsTable>; // kunci: `${indikator}:${jenisKelamin}:${xAxis}`
}

export interface IndeksHasil {
  kunci: Indikator;
  label: string;
  z: number;
  zTeks: string;
  kategori: string;
  status: StatusToken;
  statusLabel: string;
  tingkat: AlertLevel;
}

export interface HasilZScore {
  versiTabel: string;
  usiaHari: number;
  usiaBulan: number;
  zBbu: number;
  zTbu: number;
  zBbtb: number;
  kategoriBbu: string;
  kategoriTbu: string;
  kategoriBbtb: string;
  statusBbu: StatusToken;
  statusTbu: StatusToken;
  statusBbtb: StatusToken;
  alert: AlertLevel;
  alertLabel: string;
  kalimat: string;
  langkahBerikutnya: string;
  indeks: IndeksHasil[];
}

export interface InputHitungZScore {
  jenisKelamin: JenisKelamin;
  tanggalLahir: string;
  tanggalUkur: string;
  beratKg: number;
  tinggiCm: number;
  caraUkur: 'telentang' | 'berdiri';
  username?: string;
}

export interface GrafikBbu {
  indikator: 'bbu';
  label: string;
  satuan: string;
  xLabel?: string;
  xMin?: number;
  xMaks: number;
  xTicks?: number[];
  yMaks: number;
  yTicks?: number[];
  seri: GrafikSeri;
  titik: {
    x: number;
    y: number;
    /** Nilai sumbu x dalam satuan asli (usia dalam bulan). */
    xValue: number;
    usiaBulan: number;
    beratKg: number;
    nilai: number;
    median: number;
    z: number;
    zTeks: string;
    status: StatusToken;
    statusLabel: string;
    tanggalUkur: string;
  }[];
}

export interface GrafikSeri {
  median: [number, number][];
  plus2: [number, number][];
  minus2: [number, number][];
  plus3: [number, number][];
  minus3: [number, number][];
}

export interface GrafikIndikator {
  indikator: Indikator;
  label: string;
  satuan: string;
  xLabel: string;
  xMin: number;
  xMaks: number;
  xTicks: number[];
  yMaks: number;
  yTicks: number[];
  seri: GrafikSeri;
  titik: {
    x: number;
    y: number;
    /** Nilai sumbu x dalam satuan asli: usia (bulan) atau tinggi (cm) untuk BB/TB. */
    xValue: number;
    usiaBulan: number | null;
    nilai: number;
    median: number;
    z: number;
    zTeks: string;
    status: StatusToken;
    statusLabel: string;
    tanggalUkur: string;
  }[];
}

export interface GrafikLengkap {
  bbu: GrafikBbu;
  tbu: GrafikIndikator;
  bbtb: GrafikIndikator;
}
