import crypto from 'node:crypto';
import { getDb } from '../database/db.ts';
import { AuditLogEntry } from '../../../shared/types/index.ts';

export function recordAuditLog(params: {
  userId?: string | null;
  userEmail?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: Record<string, unknown>;
}): void {
  const db = getDb();
  const id = `AUD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  db.prepare(`
    INSERT INTO audit_logs (id, user_id, user_email, action, entity_type, entity_id, timestamp, details_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    params.userId ?? null,
    params.userEmail ?? null,
    params.action,
    params.entityType,
    params.entityId ?? null,
    new Date().toISOString(),
    JSON.stringify(params.details ?? {})
  );
}

export function listAuditLogs(limit = 50): AuditLogEntry[] {
  const db = getDb();
  const rows = db
    .prepare(
      'SELECT id, user_id, user_email, action, entity_type, entity_id, timestamp, details_json FROM audit_logs ORDER BY timestamp DESC LIMIT ?'
    )
    .all(Math.min(Math.max(limit, 1), 200)) as Array<{
    id: string;
    user_id: string | null;
    user_email: string | null;
    action: string;
    entity_type: string;
    entity_id: string | null;
    timestamp: string;
    details_json: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    userEmail: r.user_email,
    action: r.action,
    entityType: r.entity_type,
    entityId: r.entity_id,
    timestamp: r.timestamp,
    details: JSON.parse(r.details_json || '{}') as Record<string, unknown>,
  }));
}
