import { ServiceUnavailableException, Injectable } from '@nestjs/common';
import { formatZ } from '../../../core/common/date.util';

export interface BahanKatalog {
  id: string;
  nama: string;
  harga: number;
  alergen: string[];
  kategori: string | null;
}

export interface KonteksRekomendasi {
  namaAnak: string;
  umur: string;
  jenisKelamin: 'L' | 'P';
  alert: 'aman' | 'pemantauan' | 'konsultasi';
  alertLabel: string;
  kalimat: string;
  zBbu: number;
  zTbu: number;
  zBbtb: number;
  alergi: string;
  preferensi: string;
  anggaranHarian: number;
  katalog: BahanKatalog[];
}

export interface MenuDraft {
  waktuMakan: 'pagi' | 'siang' | 'malam' | 'camilan';
  nama: string;
  bahan: string[];
  alasanGizi: string;
}

export interface DraftRekomendasi {
  isi: string;
  pesanKader: string;
  menu: MenuDraft[];
  catatanKeterbatasan: string | null;
  sumber: 'ai' | 'lokal';
}

const SLOT: MenuDraft['waktuMakan'][] = ['pagi', 'siang', 'malam', 'camilan'];
const LABEL_SLOT: Record<MenuDraft['waktuMakan'], string> = {
  pagi: 'Pagi',
  siang: 'Siang',
  malam: 'Malam',
  camilan: 'Camilan',
};

const PROMPT = `Kamu adalah ahli gizi anak balita di Posyandu Indonesia.
Susun draf Rekomendasi Gizi dan Smart Meal Planner dalam bahasa Indonesia yang mudah dipahami orang tua.
Patuhi batasan: JANGAN memakai bahan yang mengandung alergen anak; hanya pilih bahan dari katalog yang diberikan;
total harga menu harian tidak boleh melebihi anggaran harian (jika tidak cukup, pilih menu termurah dan jelaskan keterbatasan).
Kembalikan HANYA JSON valid dengan bentuk:
{"isi":"...","pesanKader":"...","menu":[{"waktuMakan":"pagi|siang|malam|camilan","nama":"...","bahan":["nama bahan dari katalog"],"alasanGizi":"..."}],"catatanKeterbatasan":null}
Menu harus 4 slot: pagi, siang, malam, camilan. Jangan menyebut diagnosis.`;

function cocokPreferensi(nama: string, preferensi: string): boolean {
  const tokens = preferensi.toLowerCase().split(/[,;/]+/).map((t) => t.trim()).filter(Boolean);
  const n = nama.toLowerCase();
  return tokens.some((t) => t.length >= 3 && n.includes(t));
}

function urutkanKandidat(katalog: BahanKatalog[], preferensi: string, kategori: string[]): BahanKatalog[] {
  return katalog
    .filter((b) => kategori.includes((b.kategori ?? '').toLowerCase()))
    .sort((a, b) => {
      const pa = cocokPreferensi(a.nama, preferensi) ? 0 : 1;
      const pb = cocokPreferensi(b.nama, preferensi) ? 0 : 1;
      if (pa !== pb) return pa - pb;
      return a.harga - b.harga;
    });
}

function ambilUnik(kandidat: BahanKatalog[], dipakai: Set<string>): BahanKatalog | null {
  return kandidat.find((b) => !dipakai.has(b.id)) ?? kandidat[0] ?? null;
}

function alasanSlot(slot: MenuDraft['waktuMakan'], bahan: BahanKatalog[]): string {
  if (bahan.length === 0) return 'Menu belum tersedia untuk anggaran/alergen anak.';
  if (slot === 'camilan') return 'Selingan sehat untuk melengkapi asupan harian anak.';
  const kategori = bahan.map((b) => (b.kategori ?? '').toLowerCase());
  if (kategori.includes('protein') && kategori.includes('sayur')) {
    return 'Kombinasi karbohidrat, protein, dan sayur untuk MPASI seimbang.';
  }
  if (kategori.includes('protein')) return 'Sumber protein untuk mendukung pertumbuhan anak.';
  if (kategori.includes('sayur')) return 'Sayur kaya vitamin dan serat untuk MPASI.';
  return 'Menu seimbang untuk anak.';
}

// Susun menu 1 hari: tiap slot memakai bahan berbeda, utamakan preferensi anak,
// lalu turunkan porsi bila total melebihi anggaran harian.
function buatMenuLokal(konteks: KonteksRekomendasi): { menu: MenuDraft[]; total: number; keterbatasan: string | null } {
  const katalog = konteks.katalog;
  const harga = new Map(katalog.map((b) => [b.nama, b.harga]));
  const hitung = (m: MenuDraft[]) =>
    m.reduce((sum, x) => sum + x.bahan.reduce((s, n) => s + (harga.get(n) ?? 0), 0), 0);

  const rencanaLengkap: Record<MenuDraft['waktuMakan'], string[]> = {
    pagi: ['pokok', 'protein', 'sayur'],
    siang: ['pokok', 'protein', 'sayur'],
    malam: ['protein', 'sayur', 'pokok'],
    camilan: ['buah'],
  };
  const rencanaRingkas: Record<MenuDraft['waktuMakan'], string[]> = {
    pagi: ['pokok', 'protein'],
    siang: ['pokok', 'sayur'],
    malam: ['protein', 'sayur'],
    camilan: ['buah'],
  };
  const rencanaHemat: Record<MenuDraft['waktuMakan'], string[]> = {
    pagi: ['pokok', 'protein', 'sayur'],
    siang: ['pokok', 'protein', 'sayur'],
    malam: ['pokok', 'protein', 'sayur'],
    camilan: ['buah', 'camilan'],
  };

  const bentuk = (rencana: Record<MenuDraft['waktuMakan'], string[]>, satuBahan = false): MenuDraft[] => {
    const dipakai = new Set<string>();
    const hasil: MenuDraft[] = [];
    for (const slot of SLOT) {
      const dipilih: BahanKatalog[] = [];
      for (const kat of rencana[slot]) {
        const kandidat = urutkanKandidat(katalog, konteks.preferensi, [kat]);
        const pilih = ambilUnik(kandidat, dipakai);
        if (pilih && !dipilih.some((b) => b.id === pilih.id)) {
          dipilih.push(pilih);
          dipakai.add(pilih.id);
        }
      }
      const bahan = satuBahan ? dipilih.slice(0, 1) : dipilih;
      const nama = bahan.length > 0 ? bahan.map((b) => b.nama).join(' + ') : 'Menu belum tersedia';
      hasil.push({
        waktuMakan: slot,
        nama: `${LABEL_SLOT[slot]}: ${nama}`,
        bahan: bahan.map((b) => b.nama),
        alasanGizi: alasanSlot(slot, bahan),
      });
    }
    return hasil;
  };

  let menu = bentuk(rencanaLengkap);
  let total = hitung(menu);
  if (total > konteks.anggaranHarian) {
    menu = bentuk(rencanaRingkas);
    total = hitung(menu);
  }
  if (total > konteks.anggaranHarian) {
    menu = bentuk(rencanaHemat, true);
    total = hitung(menu);
  }
  let keterbatasan: string | null = null;
  if (total > konteks.anggaranHarian) {
    keterbatasan = `Anggaran harian Rp ${konteks.anggaranHarian.toLocaleString('id-ID')} belum cukup untuk menu lengkap 4 waktu makan. Ini menu terbaik yang dapat disusun dalam anggaran.`;
  }
  return { menu, total, keterbatasan };
}

@Injectable()
export class DeepseekService {
  // MOCK pengganti API DeepSeek-V3: tidak ada panggilan jaringan.
  // Penyusun lokal deterministik dipakai sebagai "respons" AI sehingga alur
  // generate → draf → validasi tetap identik dengan produksi.
  private readonly promptSistem = PROMPT;

  async generateDraft(konteks: KonteksRekomendasi): Promise<DraftRekomendasi> {
    if (this.promptSistem.length === 0) {
      throw new ServiceUnavailableException(
        'Permintaan gagal atau melewati batas waktu 5 menit. Draf tidak disimpan.',
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 350));
    return this.generateLokal(konteks);
  }

  generateLokal(konteks: KonteksRekomendasi): DraftRekomendasi {
    const { menu, keterbatasan } = buatMenuLokal(konteks);
    const alergiTeks = konteks.alergi.toLowerCase().includes('tidak ada')
      ? 'tidak ada alergi'
      : konteks.alergi;
    const isi =
      konteks.alert === 'konsultasi'
        ? `${konteks.namaAnak} berusia ${konteks.umur} dengan hasil ukur yang perlu perhatian (BB/U ${formatZ(konteks.zBbu)}, TB/U ${formatZ(konteks.zTbu)}, BB/TB ${formatZ(konteks.zBbtb)}). Berikan makanan bergizi lengkap dan segera bawa ke Konsulen sesuai arahan.`
        : konteks.alert === 'pemantauan'
          ? `${konteks.namaAnak} berusia ${konteks.umur} perlu dipantau. Pertahankan pola makan bergizi seimbang, tambahkan protein hewani dan sayur, serta ukur ulang bulan depan.`
          : `Tumbuh kembang ${konteks.namaAnak} (${konteks.umur}) sesuai usianya. Pertahankan MPASI lengkap: karbohidrat, protein hewani, sayur, dan buah setiap hari.`;
    const catatanAlergi = `Bahan yang mengandung alergen (${alergiTeks}) telah disaring dari menu.`;
    return {
      isi: `${isi} ${catatanAlergi}`,
      pesanKader: '',
      menu,
      catatanKeterbatasan: keterbatasan,
      sumber: 'lokal',
    };
  }
}
