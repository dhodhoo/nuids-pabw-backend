export type Peran = 'kader' | 'konsulen' | 'orang_tua';

// Isi token JWT (dan objek request.user setelah JwtAuthGuard memverifikasi).
// Guard membaca ulang status akun dari basis data, jadi perubahan peran/posyandu
// dan pencabutan sesi berlaku tanpa menunggu token kedaluwarsa.
export interface AuthUser {
  id: string;
  email: string;
  nama: string;
  peran: Peran;
  idPosyandu: string | null;
  namaPosyandu?: string | null;
  nomorSip?: string | null;
  nip?: string | null;
  username?: string | null;
  kontak?: string | null;
  statusKader?: string | null;
  statusKonsulen?: string | null;
  masaBerlakuSip?: string | null;
  institusi?: string | null;
  spesialisasi?: string | null;
}

export interface JwtPayload {
  sub: string;
  email: string;
  nama: string;
  peran: Peran;
  idPosyandu: string | null;
  namaPosyandu?: string | null;
  nomorSip?: string | null;
  nip?: string | null;
  // Versi token; dinaikkan saat logout atau reset sandi untuk mencabut sesi lama.
  ver?: number;
}
