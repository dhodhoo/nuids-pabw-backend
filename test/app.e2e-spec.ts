import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import request from 'supertest';
import { DatabaseService } from '../src/core/database/database.service';
import { seedDemo } from '../src/core/database/seed';
import { configureApp } from '../src/bootstrap';
import { addDays, todayString } from '../src/core/common/date.util';
import { AppModule } from '../src/app.module';
import { startTestDatabase, TestDatabase } from './test-database';

const ID = {
  aisyah: 'bbbbbbbb-0001-4000-8000-000000000001',
  bagas: 'bbbbbbbb-0002-4000-8000-000000000002',
  citra: 'bbbbbbbb-0003-4000-8000-000000000003',
  dina: 'bbbbbbbb-0004-4000-8000-000000000004',
  dimas: 'bbbbbbbb-0005-4000-8000-000000000005',
  siti: 'bbbbbbbb-0006-4000-8000-000000000006',
  raka: 'bbbbbbbb-0007-4000-8000-000000000007',
};

describe('Nuids — SD-03 & SD-06 (e2e dengan PostgreSQL nyata)', () => {
  let testDb: TestDatabase;
  let app: INestApplication;
  let kaderToken: string;
  let konsulenToken: string;
  let kaderMawarToken: string;
  let aisyahCaseId: string;
  let citraCaseId: string;

  beforeAll(async () => {
    testDb = await startTestDatabase();
    process.env.DATABASE_URL = testDb.url;
    process.env.DATABASE_SSL = 'false';
    process.env.JWT_SECRET = 'rahasia-uji-e2e';
    process.env.CRON_SECRET = 'rahasia-cron-uji';
    process.env.APP_TIMEZONE = 'Asia/Jakarta';

    const seeding = new DatabaseService();
    await seedDemo(seeding, { kataSandi: 'nuids123' });
    await seeding.onModuleDestroy();

    app = await NestFactory.create(AppModule);
    configureApp(app);
    await app.init();
  }, 60000);

  afterAll(async () => {
    await app?.close();
    await testDb?.stop();
  });

  const api = () => request(app.getHttpServer());

  async function login(email: string, password = 'nuids123'): Promise<string> {
    const res = await api().post('/api/auth/login').send({ email, password }).expect(201);
    return res.body.accessToken as string;
  }

  it('login kader, konsulen, dan kader Posyandu lain', async () => {
    kaderToken = await login('kader@nuids.test');
    konsulenToken = await login('konsulen@nuids.test');
    kaderMawarToken = await login('kader2@nuids.test');
    expect(kaderToken).toBeTruthy();
    expect(konsulenToken).toBeTruthy();
    expect(kaderMawarToken).toBeTruthy();

    const salah = await api()
      .post('/api/auth/login')
      .send({ email: 'kader@nuids.test', password: 'salah-sekali' })
      .expect(401);
    expect(salah.body.message).toMatch(/tidak cocok/i);
  });

  it('GET /api/kader/antrean mengembalikan anak Posyandu Melati + ringkasan (SD-03)', async () => {
    const res = await api()
      .get('/api/kader/antrean')
      .set('Authorization', `Bearer ${kaderToken}`)
      .expect(200);

    expect(res.body.posyandu.nama).toBe('Posyandu Melati');
    expect(res.body.items).toHaveLength(7);
    expect(res.body.ringkasan.sudahDiukurHariIni).toBe(1); // Citra diukur hari ini
    expect(res.body.ringkasan.belumDiukurHariIni).toBe(6);
    expect(res.body.ringkasan.belumDieskalasi).toBe(1); // Citra
    expect(res.body.ringkasan.perluTindakLanjut).toBe(6); // Aisyah, Citra, Dimas, Rizky, Siti (konsultasi) + Dina (pemantauan)
    expect(res.body.ringkasan.menungguConsent).toBe(2);
    expect(res.body.ringkasan.totalAnak).toBe(10);
    expect(res.body.ringkasan.belumAktif).toBe(3);

    const aisyah = res.body.items.find((i: { id: string }) => i.id === ID.aisyah);
    expect(aisyah.belumDieskalasi).toBe(false);
    expect(aisyah.eskalasi.status).toBe('menunggu_telaah');
    expect(aisyah.kunjunganTerakhir.alert).toBe('konsultasi');
    aisyahCaseId = aisyah.eskalasi.id;

    const citra = res.body.items.find((i: { id: string }) => i.id === ID.citra);
    expect(citra.diukurHariIni).toBe(true);
    expect(citra.belumDieskalasi).toBe(true);
    expect(citra.kunjunganTerakhir.alert).toBe('konsultasi');

    const dina = res.body.items.find((i: { id: string }) => i.id === ID.dina);
    expect(dina.masukPemantauan).toBe(true);

    const bagas = res.body.items.find((i: { id: string }) => i.id === ID.bagas);
    expect(bagas.kunjunganTerakhir.alert).toBe('aman');
  });

  it('filter antrean: cari nama dan chip Perlu tindak lanjut', async () => {
    const cari = await api()
      .get('/api/kader/antrean?q=aisyah')
      .set('Authorization', `Bearer ${kaderToken}`)
      .expect(200);
    expect(cari.body.items).toHaveLength(1);
    expect(cari.body.items[0].nama).toBe('Aisyah Putri');

    const tindak = await api()
      .get('/api/kader/antrean?filter=tindak')
      .set('Authorization', `Bearer ${kaderToken}`)
      .expect(200);
    expect(tindak.body.items).toHaveLength(6);
    expect(tindak.body.items.every((i: { perluTindakLanjut: boolean }) => i.perluTindakLanjut)).toBe(true);
  });

  it('GET hasil pertumbuhan mengembalikan z-score, alert, dan grafik BB/U', async () => {
    const res = await api()
      .get(`/api/kader/hasil/${ID.aisyah}`)
      .set('Authorization', `Bearer ${kaderToken}`)
      .expect(200);

    expect(res.body.hasil.alert).toBe('konsultasi');
    expect(res.body.hasil.alertLabel).toBe('Perlu Konsultasi');
    expect(res.body.hasil.indeks).toHaveLength(3);
    expect(res.body.hasil.indeks.map((i: { label: string }) => i.label)).toEqual(['BB/U', 'TB/U', 'BB/TB']);
    expect(res.body.hasil.zTbu).toBeLessThan(-3);
    expect(res.body.eskalasi.kode).toMatch(/^ESK-\d{4}-0142$/);
    expect(res.body.belumDieskalasi).toBe(false);
    expect(res.body.grafik.seri.median).toHaveLength(25); // bulan 0..24
    expect(res.body.grafik.titik.length).toBeGreaterThanOrEqual(2);
  });

  it('Kader menyimpan kunjungan baru → z-score dihitung backend (UC-04)', async () => {
    const hariIni = todayString();
    const res = await api()
      .post('/api/kader/kunjungan')
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({
        idAnak: ID.bagas,
        tanggalUkur: hariIni,
        beratKg: 8.7,
        tinggiCm: 73,
        caraUkur: 'telentang',
        kondisi: 'sehat',
        catatan: 'Kunjungan uji e2e',
      })
      .expect(201);

    expect(res.body.butuhKonfirmasi).toBe(false);
    expect(res.body.kunjungan.id).toBeTruthy();
    expect(res.body.hasil.alert).toBe('aman');
    expect(res.body.hasil.zBbu).toBeCloseTo(-0.78, 1);
    expect(res.body.hasil.zTbu).toBeCloseTo(-0.8, 1);
    expect(res.body.perluEskalasi).toBe(false);
  });

  it('nilai turun drastis ditolak dulu lalu bisa dikonfirmasi (UC-04 A1)', async () => {
    const hariIni = todayString();
    const payload = {
      idAnak: ID.dina,
      tanggalUkur: hariIni,
      beratKg: 5.5,
      tinggiCm: 63,
      caraUkur: 'telentang',
      kondisi: 'sehat',
    };
    const janggal = await api()
      .post('/api/kader/kunjungan')
      .set('Authorization', `Bearer ${kaderToken}`)
      .send(payload)
      .expect(201);
    expect(janggal.body.butuhKonfirmasi).toBe(true);
    expect(janggal.body.nilaiJanggal.length).toBeGreaterThan(0);
    expect(janggal.body.nilaiJanggal[0].kode).toBe('berat_turun_drastis');
    expect(janggal.body.kunjungan.id).toBe('');

    const konfirmasi = await api()
      .post('/api/kader/kunjungan')
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({ ...payload, konfirmasiJanggal: true })
      .expect(201);
    expect(konfirmasi.body.butuhKonfirmasi).toBe(false);
    expect(konfirmasi.body.kunjungan.id).toBeTruthy();
    expect(konfirmasi.body.hasil.alert).toBe('konsultasi');
  });

  it('tolak kunjungan untuk anak yang belum Aktif (consent belum aktif)', async () => {
    await testDb.query(`UPDATE anak SET status = 'menunggu_consent' WHERE id_anak = $1`, [ID.dimas]);
    const res = await api()
      .post('/api/kader/kunjungan')
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({
        idAnak: ID.dimas,
        tanggalUkur: todayString(),
        beratKg: 7.6,
        tinggiCm: 70,
        caraUkur: 'telentang',
        kondisi: 'sehat',
      })
      .expect(400);
    expect(res.body.message).toMatch(/Aktif/i);
    await testDb.query(`UPDATE anak SET status = 'aktif' WHERE id_anak = $1`, [ID.dimas]);
  });

  it('Kader mengajukan eskalasi untuk Citra; duplikasi dicegah (UC-06)', async () => {
    const res = await api()
      .post(`/api/eskalasi/anak/${ID.citra}`)
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({ catatanKlinis: 'Berat dan tinggi di bawah standar, nafsu makan menurun.' })
      .expect(201);

    expect(res.body.kasus.status).toBe('menunggu_telaah');
    expect(res.body.kasus.kode).toMatch(/^ESK-\d{4}-\d{4}$/);
    expect(res.body.kasus.catatanKlinis).toMatch(/nafsu makan/i);
    expect(res.body.anak.id).toBe(ID.citra);
    expect(res.body.hasil.alert).toBe('konsultasi');
    expect(res.body.riwayat.length).toBeGreaterThanOrEqual(3);
    citraCaseId = res.body.kasus.id;

    const duplikat = await api()
      .post(`/api/eskalasi/anak/${ID.citra}`)
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({ catatanKlinis: 'Percobaan pengajuan kedua yang seharusnya ditolak.' })
      .expect(409);
    expect(duplikat.body.kode).toBe('DUPLIKAT');
    expect(duplikat.body.eskalasi.status).toBe('menunggu_telaah');

    // Anak berstatus Aman tidak boleh dieskalasi.
    await api()
      .post(`/api/eskalasi/anak/${ID.bagas}`)
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({ catatanKlinis: 'Anak sehat, tidak seharusnya dieskalasi.' })
      .expect(400);
  });

  it('Konsulen menerima antrean, detail kasus, dan menerima kasus → Dalam Telaah (UC-10)', async () => {
    const antrean = await api()
      .get('/api/konsulen/tinjauan')
      .set('Authorization', `Bearer ${konsulenToken}`)
      .expect(200);
    expect(antrean.body.ringkasan.total).toBe(4);
    // total 4: 3 kasus seed + 1 pengajuan Citra pada uji sebelumnya
    expect(antrean.body.ringkasan.menungguTelaah).toBe(3);
    expect(antrean.body.ringkasan.dalamTelaah).toBe(1);
    const kodes = antrean.body.items.map((i: { kode: string }) => i.kode);
    expect(kodes).toContain('ESK-2026-0142'.replace('2026', todayString().slice(0, 4)));
    // urut waktu pengajuan (terbaru dulu)
    expect(antrean.body.items[0].diajukanPada >= antrean.body.items[1].diajukanPada).toBe(true);

    const detail = await api()
      .get(`/api/eskalasi/${aisyahCaseId}`)
      .set('Authorization', `Bearer ${konsulenToken}`)
      .expect(200);
    expect(detail.body.kasus.kode).toMatch(/0142$/);
    expect(detail.body.anak.nama).toBe('Aisyah Putri');
    expect(detail.body.hasil.indeks).toHaveLength(3);
    expect(detail.body.grafik.seri.median).toHaveLength(25);

    const terima = await api()
      .post(`/api/konsulen/tinjauan/${citraCaseId}/terima`)
      .set('Authorization', `Bearer ${konsulenToken}`)
      .expect(200);
    expect(terima.body.status).toBe('dalam_telaah');
    expect(terima.body.statusLabel).toBe('Dalam Telaah');
    expect(terima.body.sudahDiterima).toBe(false);

    // Idempoten bila Konsulen menekan terima dua kali.
    const lagi = await api()
      .post(`/api/konsulen/tinjauan/${citraCaseId}/terima`)
      .set('Authorization', `Bearer ${konsulenToken}`)
      .expect(200);
    expect(lagi.body.sudahDiterima).toBe(true);

    const sesudah = await api()
      .get('/api/konsulen/tinjauan')
      .set('Authorization', `Bearer ${konsulenToken}`)
      .expect(200);
    expect(sesudah.body.ringkasan.menungguTelaah).toBe(2);
    expect(sesudah.body.ringkasan.dalamTelaah).toBe(2);
  });

  it('Kader mendapat notifikasi kasus diterima dan dapat menandai dibaca', async () => {
    const notif = await api()
      .get('/api/notifikasi')
      .set('Authorization', `Bearer ${kaderToken}`)
      .expect(200);
    const baru = notif.body.data.find(
      (n: { judul: string; tautan: string }) =>
        n.judul.startsWith('Kasus ESK-') && n.tautan.includes(citraCaseId),
    );
    expect(baru).toBeTruthy();
    expect(baru.sudahDibaca).toBe(false);

    await api()
      .post(`/api/notifikasi/${baru.id}/baca`)
      .set('Authorization', `Bearer ${kaderToken}`)
      .expect(201);

    const lagi = await api()
      .get('/api/notifikasi')
      .set('Authorization', `Bearer ${kaderToken}`)
      .expect(200);
    for (const key of ['belumDibaca', 'data']) expect(lagi.body).toHaveProperty(key);
    expect(lagi.body.data.find((n: { id: string }) => n.id === baru.id).sudahDibaca).toBe(true);
  });

  it('RBAC: peran dan Posyandu dibatasi (NFR-08)', async () => {
    // Tanpa token → 401
    await api().get('/api/kader/antrean').expect(401);
    // Kader tidak boleh mengakses endpoint Konsulen → 403
    await api()
      .get('/api/konsulen/tinjauan')
      .set('Authorization', `Bearer ${kaderToken}`)
      .expect(403);
    // Konsulen tidak boleh mencatat kunjungan / menerima kasus? (terima konsulen OK, kunjungan kader) → 403
    await api()
      .post('/api/kader/kunjungan')
      .set('Authorization', `Bearer ${konsulenToken}`)
      .send({ idAnak: ID.aisyah, tanggalUkur: todayString(), beratKg: 5.9, tinggiCm: 60, caraUkur: 'telentang' })
      .expect(403);
    // Kader Posyandu Melati tidak boleh membaca anak Posyandu Mawar → 404
    await api()
      .get(`/api/kader/anak/${ID.raka}`)
      .set('Authorization', `Bearer ${kaderToken}`)
      .expect(404);
    // Kader Posyandu Mawar tidak boleh membaca anak Posyandu Melati → 404
    await api()
      .get(`/api/kader/anak/${ID.aisyah}`)
      .set('Authorization', `Bearer ${kaderMawarToken}`)
      .expect(404);
    // Kader tidak boleh menerima kasus → 403
    await api()
      .post(`/api/konsulen/tinjauan/${aisyahCaseId}/terima`)
      .set('Authorization', `Bearer ${kaderToken}`)
      .expect(403);
    // Wali tidak boleh mengakses antrean Kader → 403
    const waliToken = await login('wali.aisyah@nuids.test');
    await api()
      .get('/api/kader/antrean')
      .set('Authorization', `Bearer ${waliToken}`)
      .expect(403);
  });

  it('Konsulen menulis catatan telaah dan meminta data tambahan (UC-11)', async () => {
    // citraCaseId sudah berstatus dalam_telaah setelah uji UC-10.
    const catatan = await api()
      .post(`/api/konsulen/tinjauan/${citraCaseId}/catatan`)
      .set('Authorization', `Bearer ${konsulenToken}`)
      .send({ isi: 'Penurunan TB/U bertahap sejak kunjungan Oktober. Perlu cek asupan protein.' })
      .expect(201);
    expect(catatan.body.isi).toMatch(/Penurunan TB\/U/);
    expect(catatan.body.konsulen).toBe('dr. Ratna Sari');

    const minta = await api()
      .post(`/api/konsulen/tinjauan/${citraCaseId}/minta-data`)
      .set('Authorization', `Bearer ${konsulenToken}`)
      .send({ isi: 'Mohon riwayat asupan makan dan keluhan sakit 1 bulan terakhir.' })
      .expect(200);
    expect(minta.body.status).toBe('menunggu_data');
    expect(minta.body.statusLabel).toBe('Menunggu Data');

    // Catatan baru ditolak saat kasus tidak dalam telaah.
    await api()
      .post(`/api/konsulen/tinjauan/${citraCaseId}/catatan`)
      .set('Authorization', `Bearer ${konsulenToken}`)
      .send({ isi: 'Catatan tambahan yang seharusnya ditolak saat menunggu data.' })
      .expect(409);

    // Kader menerima notifikasi permintaan data lalu menjawab → kembali Dalam Telaah.
    const notif = await api()
      .get('/api/notifikasi')
      .set('Authorization', `Bearer ${kaderToken}`)
      .expect(200);
    expect(
      notif.body.data.some(
        (n: { jenis: string; tautan: string }) =>
          n.jenis === 'permintaan_data' && n.tautan.includes(citraCaseId),
      ),
    ).toBe(true);

    const jawab = await api()
      .post(`/api/eskalasi/${citraCaseId}/jawab-data`)
      .set('Authorization', `Bearer ${kaderToken}`)
      .send({ jawaban: 'Nafsu makan menurun, hanya ASI 4x sehari. Batuk pilek 5 hari.' })
      .expect(200);
    expect(jawab.body.status).toBe('dalam_telaah');

    const detail = await api()
      .get(`/api/eskalasi/${citraCaseId}`)
      .set('Authorization', `Bearer ${konsulenToken}`)
      .expect(200);
    expect(detail.body.catatanTelaah).toHaveLength(1);
    expect(detail.body.permintaanData).toHaveLength(1);
    expect(detail.body.permintaanData[0].status).toBe('dijawab');
    expect(detail.body.permintaanData[0].jawabanKader).toMatch(/ASI 4x sehari/);
    expect(detail.body.kasus.status).toBe('dalam_telaah');
  });

  it('pengingat eskalasi tertunda (UC-06 A2) membuat notifikasi sekali saja', async () => {
    const hariIni = todayString();
    const limaHariLalu = addDays(hariIni, -5);
    // Dina memiliki kunjungan Perlu Konsultasi (dari uji konfirmasi nilai janggal).
    // Mundurkan tanggal kunjungan Dina ke 5 hari lalu agar memenuhi syarat pengingat > 3 hari.
    await testDb.query(
      `UPDATE kunjungan SET tanggal_ukur = $2
        WHERE id_anak = $1 AND tanggal_ukur = $3`,
      [ID.dina, limaHariLalu, hariIni],
    );

    const tanpaRahasia = await api().post('/api/internal/tasks/eskalasi-tertunda').expect(403);
    expect(tanpaRahasia.body.statusCode).toBe(403);

    const pertama = await api()
      .post('/api/internal/tasks/eskalasi-tertunda')
      .set('x-cron-secret', 'rahasia-cron-uji')
      .expect(200);
    expect(pertama.body.notifikasiDibuat).toBeGreaterThanOrEqual(1);

    const kedua = await api()
      .post('/api/internal/tasks/eskalasi-tertunda')
      .set('x-cron-secret', 'rahasia-cron-uji')
      .expect(200);
    expect(kedua.body.notifikasiDibuat).toBe(0);

    const notif = await api()
      .get('/api/notifikasi?belumDibaca=true')
      .set('Authorization', `Bearer ${kaderToken}`)
      .expect(200);
    expect(
      notif.body.data.some(
        (n: { judul: string }) => n.judul.includes('Dina Lestari') && n.judul.includes('belum dieskalasi'),
      ),
    ).toBe(true);
  });

  it('audit log mencatat aksi penting (NFR-08)', async () => {
    const rows = await testDb.query(
      `SELECT aksi FROM audit_log ORDER BY waktu ASC`,
    );
    const aksi = rows.rows.map((r) => String(r.aksi));
    for (const expected of [
      'login_berhasil',
      'catat_kunjungan',
      'hitung_zscore',
      'ajukan_eskalasi',
      'terima_kasus',
      'tulis_catatan_telaah',
      'minta_data_tambahan',
      'jawab_permintaan_data',
    ]) {
      expect(aksi).toContain(expected);
    }
  });
});
