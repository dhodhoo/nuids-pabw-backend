import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';


export interface AuditEntry {
  idPengguna: string | null;
  aksi: string;
  objek?: string;
  idObjek?: string | null;
  detail?: Record<string, unknown>;
}

// Jejak audit (UU PDP / NFR-08): mencatat siapa melakukan apa dan kapan.
@Injectable()
export class AuditService {
  constructor(private readonly db: DatabaseService) {}

  log(entry: AuditEntry) {
    return this.write(this.db, entry);
  }

  // Versi transaksi: audit disimpan dalam transaksi yang sama dengan perubahan data.
  logInTransaction(client: PoolClient, entry: AuditEntry) {
    return this.write(client, entry);
  }

  private async write(executor: PoolClient | DatabaseService, entry: AuditEntry) {
    const sql = `INSERT INTO audit_log (id_pengguna, aksi, objek, id_objek, detail)
                 VALUES ($1, $2, $3, $4, $5)`;
    const params = [
      entry.idPengguna,
      entry.aksi,
      entry.objek ?? null,
      entry.idObjek ?? null,
      entry.detail ? JSON.stringify(entry.detail) : null,
    ];
    if (executor instanceof DatabaseService) {
      await executor.query(sql, params);
    } else {
      await executor.query(sql, params);
    }
  }
}
