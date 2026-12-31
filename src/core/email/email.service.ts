import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';

export interface KirimEmail {
  to: string;
  subject: string;
  text: string;
}

export interface HasilEmail {
  terkirim: boolean;
  // Diisi hanya pada mock (EMAIL_MODE=mock): isi pesan dan tautan/ kode yang dikirim.
  mock?: { to: string; subject: string; text: string; tautan?: string | null; token?: string | null };
}

function ekstrakTautan(text: string): string | null {
  const match = text.match(/https?:\/\/\S+/);
  return match ? match[0].replace(/[.,)]+$/, '') : null;
}

// Pengiriman surel transaksional.
// Saat ini memakai MOCK: pesan tidak dikirim ke internet, tetapi dicatat ke audit_log
// (aksi email_mock) dan dikembalikan ke pemanggil untuk ditampilkan di UI demo
// (mis. link aktivasi wali, tautan reset sandi, tautan ajakan Kader).
@Injectable()
export class EmailService {
  constructor(private readonly audit: AuditService) {}

  async kirim(entry: KirimEmail): Promise<HasilEmail> {
    const mock: HasilEmail['mock'] = {
      to: entry.to,
      subject: entry.subject,
      text: entry.text,
      tautan: ekstrakTautan(entry.text),
    };
    await this.audit.log({
      idPengguna: null,
      aksi: 'email_mock',
      objek: 'email',
      detail: { to: entry.to, subject: entry.subject },
    });
    // eslint-disable-next-line no-console
    console.log(`[email-mock] → ${entry.to} :: ${entry.subject} :: ${entry.text}`);
    return { terkirim: true, mock };
  }
}
