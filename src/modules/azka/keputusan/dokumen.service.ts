import { Injectable, NotFoundException } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import { EscalationsService } from '../../ridho/eskalasi/escalations.service';
import type { AuthUser } from '../../../core/auth/auth.types';

function maskNik(nik: string): string {
  if (nik.length < 8) return nik;
  return `${nik.slice(0, 4)} •••• •••• ${nik.slice(-4)}`;
}

// SD-08 A1: dokumen rujukan digital dalam format PDF yang dapat diunduh/dicetak.
@Injectable()
export class DokumenService {
  constructor(private readonly escalations: EscalationsService) {}

  async buatPdf(user: AuthUser, idKasus: string): Promise<{ buffer: Buffer; filename: string }> {
    const detail = await this.escalations.detailKasus(user, idKasus, false);
    const dokumen = detail.keputusan?.dokumen;
    if (!dokumen) {
      throw new NotFoundException('Dokumen rujukan belum tersedia untuk kasus ini.');
    }
    const { anak, kasus, hasil, kunjungan, keputusan } = detail;
    const buffer = await new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 48 });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      doc.fontSize(16).font('Helvetica-Bold').text('RUJUKAN DOKTER SPESIALIS ANAK', { align: 'center' });
      doc.moveDown(0.3);
      doc.fontSize(10).font('Helvetica').text(`${anak.posyandu} · Kota Bandung`, { align: 'center' });
      doc.text(`Nomor ${dokumen.nomor} · Tanggal ${dokumen.tanggal}`, { align: 'center' });
      doc.moveDown(1);

      doc.fontSize(11).font('Helvetica-Bold').text('Identitas Anak');
      doc.font('Helvetica').fontSize(10);
      doc.text(`Nama: ${anak.nama} · ${anak.umur} · ${anak.jenisKelamin === 'L' ? 'Laki-laki' : 'Perempuan'}`);
      doc.text(`NIK: ${maskNik(anak.nik)}`);
      doc.text(`Wali: ${anak.namaWali ?? anak.namaIbu ?? '-'}`);
      doc.moveDown(0.7);

      doc.fontSize(11).font('Helvetica-Bold').text('Hasil Ukur');
      doc.font('Helvetica').fontSize(10);
      if (kunjungan && hasil) {
        doc.text(`Tanggal ukur: ${kunjungan.tanggalUkur}`);
        doc.text(`BB ${kunjungan.beratKg} kg · TB ${kunjungan.tinggiCm} cm`);
        doc.text(
          `TB/U ${hasil.indeks[1]?.zTeks ?? '-'} · BB/U ${hasil.indeks[0]?.zTeks ?? '-'} · BB/TB ${hasil.indeks[2]?.zTeks ?? '-'}`,
        );
        doc.text(`Growth Alert: ${hasil.alertLabel}`);
      } else {
        doc.text('Belum ada hasil ukur.');
      }
      doc.moveDown(0.7);

      doc.fontSize(11).font('Helvetica-Bold').text('Keputusan Konsulen');
      doc.font('Helvetica').fontSize(10);
      doc.text(`Jenis: ${keputusan?.jenisLabel ?? '-'}`);
      doc.text(`Alasan: ${keputusan?.alasan ?? '-'}`);
      doc.text(`Instruksi tindak lanjut: ${keputusan?.instruksi ?? '-'}`);
      doc.text(`Tujuan: ${dokumen.tujuan}`);
      doc.moveDown(1.2);

      doc.fontSize(10).text(`Konsulen: ${keputusan?.konsulen.nama ?? '-'}${keputusan?.konsulen.nomorSip ? ` (${keputusan.konsulen.nomorSip})` : ''}`);
      doc.text(`Kode kasus: ${kasus.kode}`);
      doc.moveDown(1.5);
      doc.fontSize(9).font('Helvetica-Oblique').text(
        'Dokumen ini bersifat informatif dan bukan diagnosis. Tujuan rujukan berada di luar sistem.',
      );
      doc.end();
    });
    return { buffer, filename: `${dokumen.nomor}.pdf` };
  }
}
