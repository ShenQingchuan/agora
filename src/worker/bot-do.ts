import { DurableObject } from 'cloudflare:workers'

/**
 * Per-bot SQLite-backed Durable Object shell.
 * Full pi-durable + pi-ai runtime and DO Alarms will be wired in engineering 003.
 */
export class BotDurableObject extends DurableObject {
  async ping(botId: string): Promise<{ ok: true; botId: string; storageReady: boolean }> {
    const cursor = this.ctx.storage.sql.exec<{ value: number }>('SELECT 1 AS value')
    const row = cursor.one()
    return {
      ok: true,
      botId,
      storageReady: row.value === 1,
    }
  }
}
