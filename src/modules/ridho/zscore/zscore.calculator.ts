import { diffDays, formatZ } from '../../../core/common/date.util';
import type {
  AlertLevel,
  HasilZScore,
  Indikator,
  IndeksHasil,
  InputHitungZScore,
  JenisKelamin,
  LmsTable,
  LmsTables,
  GrafikBbu,
  GrafikIndikator,
  GrafikLengkap,
  StatusToken,
} from './zscore.types';

export const ALERT_LABEL: Record<AlertLevel, string> = {
  aman: 'Aman',
  pemantauan: 'Perlu Pemantauan',
  konsultasi: 'Perlu Konsultasi',
};

export const KALIMAT_ALERT: Record<AlertLevel, string> = {
  aman: 'Berat dan tinggi anak sesuai perkiraan umurnya. Lanjutkan pemantauan rutin.',
  pemantauan: 'Ada indeks yang perlu dipantau. Berikan saran gizi dan periksa lagi bulan depan.',
  konsultasi:
    'Ada indeks di bawah −3 SD atau di atas +3 SD. Kasus ini perlu dieskalasi ke Konsulen hari ini.',
};

export const LANGKAH_ALERT: Record<AlertLevel, string> = {
  aman: 'Lanjutkan pemantauan rutin bulan depan.',
  pemantauan:
    'Berikan saran gizi dan jadwalkan pengukuran ulang bulan depan. Anak masuk daftar pemantauan.',
  konsultasi:
    'Eskalasi kasus ini ke Konsulen hari ini agar hasil ukur diverifikasi.',
};

const LABEL_INDIKATOR: Record<Indikator, string> = {
  bbu: 'BB/U',
  tbu: 'TB/U',
  bbtb: 'BB/TB',
};

const STATUS_LABEL: Record<StatusToken, string> = {
  ok: 'Aman',
  warn: 'Perlu Pemantauan',
  danger: 'Perlu Konsultasi',
  over: 'Perlu Pemantauan',
};

// ---------------------------------------------------------------------------
// Matematika LMS (WHO Child Growth Standards)
// ---------------------------------------------------------------------------

/** Cari baris LMS pada x dengan interpolasi linier antar baris tabel. */
export function cariLms(table: LmsTable, x: number): [number, number, number] {
  const indeks = (x - table.start) / table.step;
  const terakhir = table.rows.length - 1;
  if (indeks < 0 || indeks > terakhir + 1e-9) {
    throw new RangeError(
      `Nilai ukur (${x}) di luar rentang tabel rujukan (${table.start}–${table.start + terakhir * table.step}).`,
    );
  }
  const i = Math.min(Math.floor(indeks), terakhir - 1 < 0 ? 0 : terakhir - 1);
  const pecahan = Math.max(0, Math.min(1, indeks - i));
  const a = table.rows[i];
  const b = table.rows[Math.min(i + 1, terakhir)];
  return [
    a[0] + (b[0] - a[0]) * pecahan,
    a[1] + (b[1] - a[1]) * pecahan,
    a[2] + (b[2] - a[2]) * pecahan,
  ];
}

/** z-score LMS: z = ((X/M)^L − 1) / (L·S), atau ln(X/M)/S bila L = 0. */
export function lmsToZ(x: number, l: number, m: number, s: number): number {
  if (x <= 0 || m <= 0 || s <= 0) return NaN;
  if (Math.abs(l) < 1e-9) return Math.log(x / m) / s;
  return (Math.pow(x / m, l) - 1) / (l * s);
}

/** Kebalikan lmsToZ: nilai antropometri pada z tertentu (untuk kurva grafik). */
export function nilaiPadaZ(z: number, l: number, m: number, s: number): number {
  if (Math.abs(l) < 1e-9) return m * Math.exp(s * z);
  return m * Math.pow(1 + l * s * z, 1 / l);
}

/**
 * z-score dengan penyesuaian WHO untuk nilai di luar ±3 SD (indikator berbasis berat).
 * Di luar ±3 SD dipakai ekstrapolasi linier memakai jarak SD2–SD3 agar tidak meledak.
 */
export function hitungZWho(
  x: number,
  l: number,
  m: number,
  s: number,
  sesuaikanEkstrem: boolean,
): number {
  const z = lmsToZ(x, l, m, s);
  if (!Number.isFinite(z) || !sesuaikanEkstrem || Math.abs(z) <= 3) return z;
  if (z > 3) {
    const sd3 = nilaiPadaZ(3, l, m, s);
    const sd2 = nilaiPadaZ(2, l, m, s);
    return 3 + (x - sd3) / (sd3 - sd2);
  }
  const sd3neg = nilaiPadaZ(-3, l, m, s);
  const sd2neg = nilaiPadaZ(-2, l, m, s);
  return -3 + (x - sd3neg) / (sd2neg - sd3neg);
}

// ---------------------------------------------------------------------------
// Aturan Growth Alert — Tabel 2.1 Template Tubes PABW (Permenkes 2/2020)
// ---------------------------------------------------------------------------

export interface KlasifikasiIndeks {
  kategori: string;
  status: StatusToken;
  tingkat: AlertLevel;
}

export function klasifikasiIndeks(indikator: Indikator, z: number): KlasifikasiIndeks {
  if (indikator === 'bbu') {
    if (z < -3) return { kategori: 'Berat badan sangat kurang', status: 'danger', tingkat: 'konsultasi' };
    if (z < -2) return { kategori: 'Berat badan kurang', status: 'warn', tingkat: 'pemantauan' };
    if (z <= 1) return { kategori: 'Berat badan normal', status: 'ok', tingkat: 'aman' };
    // risiko berat lebih z > +1 SD dinilai melalui BB/TB (Tabel 2.1)
    return { kategori: 'Risiko berat badan lebih', status: 'warn', tingkat: 'aman' };
  }
  if (indikator === 'tbu') {
    if (z < -3) return { kategori: 'Sangat pendek', status: 'danger', tingkat: 'konsultasi' };
    if (z < -2) return { kategori: 'Pendek', status: 'warn', tingkat: 'pemantauan' };
    if (z <= 3) return { kategori: 'Normal', status: 'ok', tingkat: 'aman' };
    return { kategori: 'Tinggi', status: 'warn', tingkat: 'pemantauan' };
  }
  // bbtb
  if (z < -3) return { kategori: 'Gizi buruk', status: 'danger', tingkat: 'konsultasi' };
  if (z < -2) return { kategori: 'Gizi kurang', status: 'warn', tingkat: 'pemantauan' };
  if (z <= 1) return { kategori: 'Gizi baik', status: 'ok', tingkat: 'aman' };
  if (z <= 2) return { kategori: 'Berisiko gizi lebih', status: 'warn', tingkat: 'pemantauan' };
  if (z <= 3) return { kategori: 'Gizi lebih', status: 'warn', tingkat: 'pemantauan' };
  return { kategori: 'Obesitas', status: 'danger', tingkat: 'konsultasi' };
}

const URUTAN_TINGKAT: AlertLevel[] = ['aman', 'pemantauan', 'konsultasi'];

export function tentukanAlert(tingkat: AlertLevel[]): AlertLevel {
  let hasil: AlertLevel = 'aman';
  for (const t of tingkat) {
    if (URUTAN_TINGKAT.indexOf(t) > URUTAN_TINGKAT.indexOf(hasil)) hasil = t;
  }
  return hasil;
}

// WHO: anak < 24 bulan diukur berbaring (panjang badan); >= 24 bulan berdiri (tinggi badan).
// Bila cara ukur berbeda, koreksi 0,7 cm (WHO Child Growth Standards).
export function sesuaikanTinggi(tinggiCm: number, caraUkur: 'telentang' | 'berdiri', usiaHari: number): number {
  const BATAS_24_BULAN = 730;
  if (usiaHari < BATAS_24_BULAN && caraUkur === 'berdiri') return tinggiCm + 0.7;
  if (usiaHari >= BATAS_24_BULAN && caraUkur === 'telentang') return tinggiCm - 0.7;
  return tinggiCm;
}

export function hitungZScore(input: InputHitungZScore, tables: LmsTables): HasilZScore {
  const usiaHari = diffDays(input.tanggalLahir, input.tanggalUkur);
  if (usiaHari < 0) throw new RangeError('Tanggal ukur tidak boleh sebelum tanggal lahir.');
  if (usiaHari > 1856) {
    throw new RangeError('Usia anak di luar rentang tabel rujukan (0–60 bulan).');
  }

  const jk: JenisKelamin = input.jenisKelamin;
  const tinggi = sesuaikanTinggi(input.tinggiCm, input.caraUkur, usiaHari);

  const tabelBbu = tables.tabel[`bbu:${jk}:day`];
  const tabelTbu = tables.tabel[`tbu:${jk}:day`];
  const pakaiPanjang = usiaHari < 730;
  const tabelBbtb = tables.tabel[`bbtb:${jk}:${pakaiPanjang ? 'length' : 'height'}`];
  if (!tabelBbu || !tabelTbu || !tabelBbtb) {
    throw new Error('Tabel rujukan z-score belum lengkap di basis data.');
  }

  const zBbuMentah = hitungZWho(input.beratKg, ...cariLms(tabelBbu, usiaHari), true);
  const zTbuMentah = hitungZWho(tinggi, ...cariLms(tabelTbu, usiaHari), false);
  const zBbtbMentah = hitungZWho(input.beratKg, ...cariLms(tabelBbtb, tinggi), true);

  const zBbu = bulat2(zBbuMentah);
  const zTbu = bulat2(zTbuMentah);
  const zBbtb = bulat2(zBbtbMentah);

  const kBbu = klasifikasiIndeks('bbu', zBbuMentah);
  const kTbu = klasifikasiIndeks('tbu', zTbuMentah);
  const kBbtb = klasifikasiIndeks('bbtb', zBbtbMentah);

  // Tabel 2.1: bila indeks berbeda tingkat, pakai tingkat tertinggi.
  const alert = tentukanAlert([kBbu.tingkat, kTbu.tingkat, kBbtb.tingkat]);

  const buatIndeks = (kunci: Indikator, z: number, k: KlasifikasiIndeks): IndeksHasil => ({
    kunci,
    label: LABEL_INDIKATOR[kunci],
    z,
    zTeks: formatZ(z),
    kategori: k.kategori,
    status: k.status,
    statusLabel: STATUS_LABEL[k.status],
    tingkat: k.tingkat,
  });

  const indeks: IndeksHasil[] = [
    buatIndeks('bbu', zBbu, kBbu),
    buatIndeks('tbu', zTbu, kTbu),
    buatIndeks('bbtb', zBbtb, kBbtb),
  ];

  return {
    versiTabel: tables.versi,
    usiaHari,
    usiaBulan: bulat2(usiaHari / 30.4375),
    zBbu,
    zTbu,
    zBbtb,
    kategoriBbu: kBbu.kategori,
    kategoriTbu: kTbu.kategori,
    kategoriBbtb: kBbtb.kategori,
    statusBbu: kBbu.status,
    statusTbu: kTbu.status,
    statusBbtb: kBbtb.status,
    alert,
    alertLabel: ALERT_LABEL[alert],
    kalimat: KALIMAT_ALERT[alert],
    langkahBerikutnya: LANGKAH_ALERT[alert],
    indeks,
  };
}

function bulat2(nilai: number): number {
  return Math.round((nilai + Number.EPSILON) * 100) / 100;
}

// ---------------------------------------------------------------------------
// Grafik BB/U (0–24 bulan) dalam koordinat SVG viewBox 0 0 326 176
// ---------------------------------------------------------------------------
export const GRAFIK = {
  xMin: 32,
  xMax: 316,
  yAtas: 8,
  yBawah: 138,
  bulanMaks: 24,
  kgMaks: 18,
};

export function koordinatX(bulan: number): number {
  const b = Math.max(0, Math.min(GRAFIK.bulanMaks, bulan));
  return GRAFIK.xMin + (b / GRAFIK.bulanMaks) * (GRAFIK.xMax - GRAFIK.xMin);
}

export function koordinatY(kg: number): number {
  const w = Math.max(0, Math.min(GRAFIK.kgMaks, kg));
  return GRAFIK.yBawah - (w / GRAFIK.kgMaks) * (GRAFIK.yBawah - GRAFIK.yAtas);
}

export function buatGrafikBbu(
  jenisKelamin: JenisKelamin,
  tabelWfa: LmsTable,
  versi: string,
  kunjungan: { tanggalUkur: string; beratKg: number; usiaHari: number }[],
): GrafikBbu {
  const seri = { median: [], plus2: [], minus2: [], plus3: [], minus3: [] } as GrafikBbu['seri'];
  for (let bulan = 0; bulan <= GRAFIK.bulanMaks; bulan++) {
    const hari = Math.min(1856, Math.round(bulan * 30.4375));
    const [l, m, s] = cariLms(tabelWfa, hari);
    const x = koordinatX(bulan);
    seri.median.push([x, koordinatY(nilaiPadaZ(0, l, m, s))]);
    seri.plus2.push([x, koordinatY(nilaiPadaZ(2, l, m, s))]);
    seri.minus2.push([x, koordinatY(nilaiPadaZ(-2, l, m, s))]);
    seri.plus3.push([x, koordinatY(nilaiPadaZ(3, l, m, s))]);
    seri.minus3.push([x, koordinatY(nilaiPadaZ(-3, l, m, s))]);
  }
  const titik = kunjungan
    .map((k) => ({ k, bulan: k.usiaHari / 30.4375 }))
    .filter(({ bulan }) => bulan <= GRAFIK.bulanMaks + 0.01)
    .map(({ k, bulan }) => {
      const [l, m, s] = cariLms(tabelWfa, k.usiaHari);
      const z = bulat2(hitungZWho(k.beratKg, l, m, s, true));
      const klas = klasifikasiIndeks('bbu', z);
      return {
        x: koordinatX(bulan),
        y: koordinatY(k.beratKg),
        xValue: bulat2(bulan),
        usiaBulan: bulat2(bulan),
        beratKg: k.beratKg,
        nilai: k.beratKg,
        median: bulat2(m),
        z,
        zTeks: formatZ(z),
        status: klas.status,
        statusLabel: labelStatus(klas.status),
        tanggalUkur: k.tanggalUkur,
      };
    })
    .sort((a, b) => a.tanggalUkur.localeCompare(b.tanggalUkur));

  return {
    indikator: 'bbu',
    label: 'Berat badan menurut umur (BB/U)',
    satuan: 'kg',
    xMaks: GRAFIK.bulanMaks,
    yMaks: GRAFIK.kgMaks,
    seri,
    titik,
  };
}


// ---------------------------------------------------------------------------
// Grafik multi-indikator (BB/U, TB/U, BB/TB) untuk dashboard Wali/Konsulen.
// Semua koordinat memakai viewBox 0 0 326 176 (x 32..316, y 8..138).
// ---------------------------------------------------------------------------
const GRAFIK_KIRI = 32;
const GRAFIK_KANAN = 316;
const GRAFIK_ATAS = 8;
const GRAFIK_BAWAH = 138;

function koordinatIndikator(x: number, nilai: number, xMin: number, xMaks: number, yMaks: number): [number, number] {
  const xTerbatas = Math.max(xMin, Math.min(xMaks, x));
  const yTerbatas = Math.max(0, Math.min(yMaks, nilai));
  return [
    GRAFIK_KIRI + ((xTerbatas - xMin) / (xMaks - xMin)) * (GRAFIK_KANAN - GRAFIK_KIRI),
    GRAFIK_BAWAH - (yTerbatas / yMaks) * (GRAFIK_BAWAH - GRAFIK_ATAS),
  ];
}

export interface InputGrafikKunjungan {
  tanggalUkur: string;
  beratKg: number;
  tinggiCm: number;
  usiaHari: number;
  zBbu: number;
  zTbu: number;
  zBbtb: number;
  statusBbu: StatusToken;
  statusTbu: StatusToken;
  statusBbtb: StatusToken;
}

function labelStatus(status: StatusToken): string {
  return STATUS_LABEL[status];
}

/**
 * Bangun grafik BB/U, TB/U, dan BB/TB lengkap (kurva WHO/Permenkes + titik anak)
 * untuk endpoint monitoring Wali. Kunjungan boleh dalam urutan apa pun.
 */
export function buatGrafikLengkap(jenisKelamin: JenisKelamin, tables: LmsTables, kunjungan: InputGrafikKunjungan[]): GrafikLengkap {
  const urut = [...kunjungan].sort((a, b) => a.tanggalUkur.localeCompare(b.tanggalUkur));

  // --- BB/U (0-24 bln, 0-18 kg) ---
  const tabelBbu = tables.tabel[`bbu:${jenisKelamin}:day`];
  if (!tabelBbu) throw new Error('Tabel BB/U belum tersedia.');
  const grafikBbu = buatGrafikBbu(
    jenisKelamin,
    tabelBbu,
    tables.versi,
    urut.map((k) => ({ tanggalUkur: k.tanggalUkur, beratKg: k.beratKg, usiaHari: k.usiaHari })),
  );
  const bbu: GrafikBbu = {
    ...grafikBbu,
    xLabel: 'umur (bulan)',
    xMin: 0,
    xTicks: [0, 6, 12, 18, 24],
    yTicks: [0, 3, 6, 9, 12, 15, 18],
  };

  // --- TB/U (0-24 bln, 0-130 cm) ---
  const tabelTbu = tables.tabel[`tbu:${jenisKelamin}:day`];
  if (!tabelTbu) throw new Error('Tabel TB/U belum tersedia.');
  const seriTbu: GrafikIndikator['seri'] = { median: [], plus2: [], minus2: [], plus3: [], minus3: [] };
  for (let bulan = 0; bulan <= 24; bulan++) {
    const hari = Math.min(1856, Math.round(bulan * 30.4375));
    const [l, m, s] = cariLms(tabelTbu, hari);
    const [x] = koordinatIndikator(bulan, 0, 0, 24, 130);
    seriTbu.median.push([x, koordinatIndikator(bulan, nilaiPadaZ(0, l, m, s), 0, 24, 130)[1]]);
    seriTbu.plus2.push([x, koordinatIndikator(bulan, nilaiPadaZ(2, l, m, s), 0, 24, 130)[1]]);
    seriTbu.minus2.push([x, koordinatIndikator(bulan, nilaiPadaZ(-2, l, m, s), 0, 24, 130)[1]]);
    seriTbu.plus3.push([x, koordinatIndikator(bulan, nilaiPadaZ(3, l, m, s), 0, 24, 130)[1]]);
    seriTbu.minus3.push([x, koordinatIndikator(bulan, nilaiPadaZ(-3, l, m, s), 0, 24, 130)[1]]);
  }
  const titikTbu = urut
    .filter((k) => k.usiaHari / 30.4375 <= 24.01)
    .map((k) => {
      const bulan = k.usiaHari / 30.4375;
      const [l, m] = cariLms(tabelTbu, k.usiaHari);
      const [x, y] = koordinatIndikator(bulan, k.tinggiCm, 0, 24, 130);
      return {
        x,
        y,
        xValue: bulat2(bulan),
        usiaBulan: bulat2(bulan),
        nilai: k.tinggiCm,
        median: bulat2(m),
        z: k.zTbu,
        zTeks: formatZ(k.zTbu),
        status: k.statusTbu,
        statusLabel: labelStatus(k.statusTbu),
        tanggalUkur: k.tanggalUkur,
      };
    })
    .sort((a, b) => a.tanggalUkur.localeCompare(b.tanggalUkur));
  const tbu: GrafikIndikator = {
    indikator: 'tbu',
    label: 'Tinggi badan menurut umur (TB/U)',
    satuan: 'cm',
    xLabel: 'umur (bulan)',
    xMin: 0,
    xMaks: 24,
    xTicks: [0, 6, 12, 18, 24],
    yMaks: 130,
    yTicks: [0, 30, 60, 90, 120],
    seri: seriTbu,
    titik: titikTbu,
  };

  // --- BB/TB (panjang 45-110 cm untuk <24 bln; tinggi 65-120 cm untuk >=24 bln) ---
  const tabelBbtbL = tables.tabel[`bbtb:${jenisKelamin}:length`];
  const tabelBbtbT = tables.tabel[`bbtb:${jenisKelamin}:height`];
  if (!tabelBbtbL || !tabelBbtbT) throw new Error('Tabel BB/TB belum tersedia.');
  const xMinBbtb = 45;
  const xMaksBbtb = 110;
  const yMaksBbtb = 25;
  const seriBbtb: GrafikIndikator['seri'] = { median: [], plus2: [], minus2: [], plus3: [], minus3: [] };
  for (let cm = xMinBbtb; cm <= xMaksBbtb; cm += 2) {
    const tabel = cm < 65 ? tabelBbtbL : tabelBbtbT;
    const [min, max] = cm < 65 ? [tabel.start, tabel.start + (tabel.rows.length - 1) * tabel.step] : [tabel.start, tabel.start + (tabel.rows.length - 1) * tabel.step];
    const nilaiCm = Math.max(min, Math.min(max, cm));
    const [l, m, s] = cariLms(tabel, nilaiCm);
    const [x] = koordinatIndikator(cm, 0, xMinBbtb, xMaksBbtb, yMaksBbtb);
    seriBbtb.median.push([x, koordinatIndikator(cm, nilaiPadaZ(0, l, m, s), xMinBbtb, xMaksBbtb, yMaksBbtb)[1]]);
    seriBbtb.plus2.push([x, koordinatIndikator(cm, nilaiPadaZ(2, l, m, s), xMinBbtb, xMaksBbtb, yMaksBbtb)[1]]);
    seriBbtb.minus2.push([x, koordinatIndikator(cm, nilaiPadaZ(-2, l, m, s), xMinBbtb, xMaksBbtb, yMaksBbtb)[1]]);
    seriBbtb.plus3.push([x, koordinatIndikator(cm, nilaiPadaZ(3, l, m, s), xMinBbtb, xMaksBbtb, yMaksBbtb)[1]]);
    seriBbtb.minus3.push([x, koordinatIndikator(cm, nilaiPadaZ(-3, l, m, s), xMinBbtb, xMaksBbtb, yMaksBbtb)[1]]);
  }
  const titikBbtb = urut
    .map((k) => {
      const tinggiDisesuaikan = sesuaikanTinggi(k.tinggiCm, k.usiaHari < 730 ? 'telentang' : 'berdiri', k.usiaHari);
      const tabel = k.usiaHari < 730 ? tabelBbtbL : tabelBbtbT;
      const min = tabel.start;
      const max = tabel.start + (tabel.rows.length - 1) * tabel.step;
      const tinggiTerbatas = Math.max(min, Math.min(max, tinggiDisesuaikan));
      const [, m] = cariLms(tabel, tinggiTerbatas);
      const [x, y] = koordinatIndikator(tinggiDisesuaikan, k.beratKg, xMinBbtb, xMaksBbtb, yMaksBbtb);
      return {
        x,
        y,
        xValue: bulat2(tinggiDisesuaikan),
        usiaBulan: bulat2(k.usiaHari / 30.4375),
        nilai: k.beratKg,
        median: bulat2(m),
        z: k.zBbtb,
        zTeks: formatZ(k.zBbtb),
        status: k.statusBbtb,
        statusLabel: labelStatus(k.statusBbtb),
        tanggalUkur: k.tanggalUkur,
      };
    })
    .filter((t) => t.nilai > 0)
    .sort((a, b) => a.tanggalUkur.localeCompare(b.tanggalUkur));
  const bbtb: GrafikIndikator = {
    indikator: 'bbtb',
    label: 'Berat badan menurut tinggi (BB/TB)',
    satuan: 'kg',
    xLabel: 'tinggi (cm)',
    xMin: xMinBbtb,
    xMaks: xMaksBbtb,
    xTicks: [45, 60, 75, 90, 105],
    yMaks: yMaksBbtb,
    yTicks: [0, 5, 10, 15, 20, 25],
    seri: seriBbtb,
    titik: titikBbtb,
  };

  return { bbu, tbu, bbtb };
}
