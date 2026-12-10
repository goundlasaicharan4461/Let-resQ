import crypto from 'node:crypto';
import type { Response } from 'express';
import { getDb } from '../database/db.ts';
import { NotificationItem } from '../../../shared/types/index.ts';

const sseClients = new Set<Response>();

export function registerSseClient(res: Response): () => void {
  sseClients.add(res);
  return () => {
    sseClients.delete(res);
  };
}

export function broadcastEvent(event: string, payload: unknown): void {
  const data = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(data);
    } catch {
      sseClients.delete(client);
    }
  }
}

export function createNotification(params: {
  userId?: string | null;
  targetRole?: string | null;
  incidentId?: string | null;
  title: string;
  message: string;
  notificationType: NotificationItem['notificationType'];
  isDemo?: boolean;
}): NotificationItem {
  const db = getDb();
  const id = `NOTIF-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const createdAt = new Date().toISOString();
  const isDemo = Boolean(params.isDemo);
  const title = isDemo && !params.title.startsWith('[DEMO]') ? `[DEMO] ${params.title}` : params.title;

  db.prepare(`
    INSERT INTO notifications
      (id, user_id, target_role, incident_id, title, message, notification_type, is_demo, read_status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(
    id,
    params.userId ?? null,
    params.targetRole ?? 'ALL',
    params.incidentId ?? null,
    title,
    params.message,
    params.notificationType,
    isDemo ? 1 : 0,
    createdAt
  );

  const item: NotificationItem = {
    id,
    userId: params.userId ?? null,
    targetRole: params.targetRole ?? 'ALL',
    incidentId: params.incidentId ?? null,
    title,
    message: params.message,
    notificationType: params.notificationType,
    isDemo,
    readStatus: false,
    createdAt,
  };

  broadcastEvent('notification', item);
  return item;
}

export function listNotifications(limit = 40): NotificationItem[] {
  const db = getDb();
  const rows = db
    .prepare(
      'SELECT * FROM notifications ORDER BY created_at DESC LIMIT ?'
    )
    .all(Math.min(Math.max(limit, 1), 150)) as Array<{
    id: string;
    user_id: string | null;
    target_role: string | null;
    incident_id: string | null;
    title: string;
    message: string;
    notification_type: NotificationItem['notificationType'];
    is_demo: number;
    read_status: number;
    created_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    targetRole: r.target_role,
    incidentId: r.incident_id,
    title: r.title,
    message: r.message,
    notificationType: r.notification_type,
    isDemo: r.is_demo === 1,
    readStatus: r.read_status === 1,
    createdAt: r.created_at,
  }));
}

export function markNotificationRead(id: string): boolean {
  const db = getDb();
  const info = db.prepare('UPDATE notifications SET read_status = 1 WHERE id = ?').run(id);
  return info.changes > 0;
}

export function markAllNotificationsRead(): void {
  const db = getDb();
  db.prepare('UPDATE notifications SET read_status = 1 WHERE read_status = 0').run();
}
