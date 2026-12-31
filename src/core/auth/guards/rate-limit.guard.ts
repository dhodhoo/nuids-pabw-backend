import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RATE_LIMIT_KEY } from '../decorators/rate-limit.decorator';
import type { RateLimitOptions } from '../decorators/rate-limit.decorator';

interface Bucket {
  mulai: number;
  jumlah: number;
}

// Pembatas laju sederhana per proses untuk endpoint autentikasi/pendaftaran publik.
// Cukup untuk demo dan deployment satu instans; untuk multi-instans pakai Redis.
@Injectable()
export class RateLimitGuard implements CanActivate {
  private static readonly buckets = new Map<string, Bucket>();

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const opsi = this.reflector.getAllAndOverride<RateLimitOptions | undefined>(RATE_LIMIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!opsi) return true;
    // Uji otomatis menjalankan puluhan login berurutan; jangan dibatasi.
    if (process.env.NODE_ENV === 'test') return true;

    const request = context.switchToHttp().getRequest();
    const ip = String(request.ip ?? request.socket?.remoteAddress ?? 'lokal');
    const kunci = `${ip}|${request.method}|${request.route?.path ?? request.url}`;
    const sekarang = Date.now();
    const bucket = RateLimitGuard.buckets.get(kunci);
    if (!bucket || sekarang - bucket.mulai >= opsi.windowMs) {
      RateLimitGuard.buckets.set(kunci, { mulai: sekarang, jumlah: 1 });
      this.bersihkan(sekarang);
      return true;
    }
    bucket.jumlah += 1;
    if (bucket.jumlah > opsi.limit) {
      throw new HttpException(
        'Terlalu banyak permintaan. Coba lagi beberapa saat lagi.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return true;
  }

  private bersihkan(sekarang: number) {
    if (RateLimitGuard.buckets.size < 500) return;
    for (const [kunci, bucket] of RateLimitGuard.buckets) {
      if (sekarang - bucket.mulai > 15 * 60_000) RateLimitGuard.buckets.delete(kunci);
    }
  }
}
