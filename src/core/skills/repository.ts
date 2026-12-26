import type { SqlExecutor } from '../db/types'
import {
  bumpPatchVersion,
  compareVersions,
  isSafePackPath,
  isSkillPackName,
  parseSkillPack,
  readSkillFrontmatter,
  resolveSkillFile,
  SKILL_PACK_MANIFEST_FILE,
} from './pack-parser'
import { rankSkills, type SkillSearchCandidate } from './search'
import {
  SKILL_PACK_DELISTED,
  SKILL_PACK_LISTED,
  SKILL_PACK_SCOPES,
  SKILL_PACK_VISIBILITIES,
  type BotSkillPackDTO,
  type SaveBotSkillInput,
  type SaveBotSkillResult,
  type SkillFileDTO,
  type SkillListResult,
  type SkillLoadResult,
  type SkillPackDetailDTO,
  type SkillPackFile,
  type SkillPackScope,
  type SkillPackSkill,
  type SkillPackSummaryDTO,
  type SkillPackVisibility,
  type SkillSearchResult,
} from './types'

const MAX_PUBLISH_FILES = 500
const DEFAULT_SEARCH_LIMIT = 5
const MAX_SEARCH_LIMIT = 10
const MAX_UNCONNECTED_HINTS = 3
const TEXT_ENCODER = new TextEncoder()

export class SkillPackError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly problems?: { path: string; message: string }[],
  ) {
    super(message)
  }
}

type PackRow = {
  id: string
  name: string
  owner_id: string
  owner_name: string
  description: string
  visibility: string
  latest_version_id: string
  status: number
  created_at: number
  updated_at: number
}

type VersionRow = {
  id: string
  pack_id: string
  version: string
  description: string
  skills_json: string
  size_bytes: number
  created_by: string
  created_at: number
  updated_at: number
}

type ConnectionRow = {
  id: string
  owner_id: string
  pack_id: string
  scope: string
  created_at: number
  updated_at: number
}

interface UsablePack {
  pack: PackRow
  version: VersionRow
}

function canSeePack(pack: PackRow, userId: string): boolean {
  if (pack.owner_id === userId) return true
  return pack.visibility === 'public'
}

function canUsePack(pack: PackRow, userId: string): boolean {
  return pack.status === SKILL_PACK_LISTED && canSeePack(pack, userId)
}

function readSkillsJson(raw: string): SkillPackSkill[] {
  try {
    return JSON.parse(raw) as SkillPackSkill[]
  } catch {
    return []
  }
}

function parseVisibility(value: unknown): SkillPackVisibility {
  if (!SKILL_PACK_VISIBILITIES.includes(value as SkillPackVisibility)) {
    throw new SkillPackError(400, '可见范围无效')
  }
  return value as SkillPackVisibility
}

function parseScope(value: unknown): SkillPackScope {
  if (value === undefined) return 'global'
  if (!SKILL_PACK_SCOPES.includes(value as SkillPackScope)) {
    throw new SkillPackError(400, '可用范围无效')
  }
  return value as SkillPackScope
}

async function sha256Hex(content: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', TEXT_ENCODER.encode(content))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function clampLimit(value: unknown): number {
  const limit = typeof value === 'number' && Number.isInteger(value) ? value : DEFAULT_SEARCH_LIMIT
  return Math.min(MAX_SEARCH_LIMIT, Math.max(1, limit))
}

function candidatesOf(packs: readonly UsablePack[]): SkillSearchCandidate[] {
  return packs.flatMap(({ pack, version }) =>
    readSkillsJson(version.skills_json).map((skill) => ({
      packName: pack.name,
      packDescription: pack.description,
      skillName: skill.name,
      skillDescription: skill.description,
    })),
  )
}

function ensureFrontmatter(skillName: string, description: string, rawContent: string): string {
  const existing = readSkillFrontmatter(rawContent)
  if (existing && existing.name === skillName && existing.description?.trim()) {
    return rawContent
  }
  const stripped = rawContent.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trimStart()
  const safeDesc = description.replace(/\r?\n/g, ' ').replace(/"/g, '\\"').trim()
  return `---\nname: ${skillName}\ndescription: "${safeDesc}"\n---\n\n${stripped}`
}

export class SkillPackRepository {
  constructor(private readonly sql: SqlExecutor) {}

  async publish(
    actor: { id: string; name?: string },
    rawFiles: unknown,
  ): Promise<{ name: string; version: string; created: boolean; skills: string[] }> {
    const normalized = this.readPublishFiles(rawFiles)
    const parsed = parseSkillPack(normalized)
    if (parsed.problems.length > 0 || !parsed.manifest) {
      throw new SkillPackError(
        400,
        `技能包检查未通过：${parsed.problems.map((p) => `${p.path}：${p.message}`).join('；')}`,
        parsed.problems,
      )
    }

    const { manifest } = parsed
    const existing = await this.findPackByName(manifest.name)
    if (existing && existing.owner_id !== actor.id) {
      throw new SkillPackError(403, `技能包名 ${manifest.name} 已被其他用户使用，请换一个名字`)
    }
    if (existing) {
      const latest = await this.findVersionById(existing.latest_version_id)
      if (latest && compareVersions(manifest.version, latest.version) <= 0) {
        throw new SkillPackError(409, `版本号必须大于已发布的 ${latest.version}`)
      }
    }

    const now = Date.now()
    const packId = existing?.id ?? crypto.randomUUID()
    const versionId = crypto.randomUUID()

    if (!existing) {
      await this.sql.execute(
        `INSERT INTO skill_packs (id, name, owner_id, owner_name, description, visibility, latest_version_id, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'self', ?, ?, ?, ?)`,
        [
          packId,
          manifest.name,
          actor.id,
          actor.name?.trim() || actor.id,
          manifest.description,
          versionId,
          SKILL_PACK_LISTED,
          now,
          now,
        ],
      )
    }

    await this.sql.execute(
      `INSERT INTO skill_pack_versions (id, pack_id, version, description, skills_json, size_bytes, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        versionId,
        packId,
        manifest.version,
        manifest.description,
        JSON.stringify(parsed.skills),
        parsed.sizeBytes,
        actor.id,
        now,
        now,
      ],
    )

    await this.storeVersionFiles(
      versionId,
      normalized.filter((f) => f.path.startsWith('skills/')),
      now,
    )

    if (existing) {
      await this.sql.execute(
        `UPDATE skill_packs SET latest_version_id = ?, description = ?, updated_at = ? WHERE id = ?`,
        [versionId, manifest.description, now, packId],
      )
    }

    return {
      name: manifest.name,
      version: manifest.version,
      created: !existing,
      skills: parsed.skills.map((s) => s.name),
    }
  }

  /**
   * High-level authoring helper for Bot agents: creates or updates a single skill inside a pack,
   * auto-bumping patch version and auto-connecting the pack so it is immediately usable.
   */
  async saveBotSkill(
    actor: { id: string; name?: string },
    botId: string,
    input: SaveBotSkillInput,
  ): Promise<SaveBotSkillResult> {
    const packName = input.pack.trim()
    const skillName = input.skill.trim()
    const description = input.description.trim()
    if (!isSkillPackName(packName)) {
      throw new SkillPackError(
        400,
        '技能包名必须由小写字母开头，只含小写字母、数字和连字符，2 到 40 个字符',
      )
    }
    if (!isSkillPackName(skillName)) {
      throw new SkillPackError(
        400,
        '技能名必须由小写字母开头，只含小写字母、数字和连字符，2 到 40 个字符',
      )
    }
    if (!description) {
      throw new SkillPackError(400, 'description 不能为空，请写清何时应使用该技能')
    }

    const existing = await this.findPackByName(packName)
    if (existing && existing.owner_id !== actor.id) {
      throw new SkillPackError(403, `技能包 ${packName} 归属其他用户，请换一个技能包名`)
    }

    const filesMap = new Map<string, string>()
    let nextVersion = '1.0.0'
    let packDescription = (input.packDescription ?? '').trim()

    if (existing) {
      const latest = await this.findVersionById(existing.latest_version_id)
      if (latest) {
        nextVersion = bumpPatchVersion(latest.version)
        const existingFiles = await this.readAllVersionFiles(latest.id)
        for (const f of existingFiles) {
          // Replace the target skill's directory cleanly; preserve all sibling skills in the pack.
          if (!f.path.startsWith(`skills/${skillName}/`)) {
            filesMap.set(f.path, f.content)
          }
        }
      }
      if (!packDescription) packDescription = existing.description
    } else if (!packDescription) {
      packDescription = description.slice(0, 180)
    }

    const skillMd = ensureFrontmatter(skillName, description, input.content)
    filesMap.set(`skills/${skillName}/SKILL.md`, skillMd)

    for (const ref of input.references ?? []) {
      const rel = ref.path.trim().replace(/^\/+/, '')
      if (!rel || rel === 'SKILL.md' || !isSafePackPath(rel)) {
        throw new SkillPackError(400, `参考文件路径无效：${ref.path}`)
      }
      filesMap.set(`skills/${skillName}/${rel}`, ref.content)
    }

    const manifestJson = JSON.stringify(
      { name: packName, version: nextVersion, description: packDescription },
      null,
      2,
    )
    filesMap.set(SKILL_PACK_MANIFEST_FILE, manifestJson)

    const allFiles: SkillPackFile[] = [...filesMap.entries()].map(([path, content]) => ({
      path,
      content,
    }))

    const published = await this.publish(actor, allFiles)

    // Ensure the creator has this pack connected so the Bot can immediately search & load it.
    const existingConn = await this.findConnectionByPackName(actor.id, packName)
    if (!existingConn) {
      const scope = input.scope ?? 'global'
      await this.connect(actor.id, packName, scope)
      if (scope === 'bots') {
        await this.setBotEnabled(actor.id, packName, botId, true)
      }
    }

    const skillFiles = [...filesMap.keys()]
      .filter((p) => p.startsWith(`skills/${skillName}/`))
      .map((p) => p.slice(`skills/${skillName}/`.length))
      .sort()

    return {
      pack: published.name,
      skill: skillName,
      version: published.version,
      createdPack: published.created,
      files: skillFiles,
    }
  }

  async catalog(userId: string): Promise<SkillPackSummaryDTO[]> {
    const { packs, connections } = await this.catalogPacks(userId)
    const versions = await this.versionsById(packs.map((p) => p.latest_version_id))
    const byPack = new Map(connections.map((c) => [c.pack_id, c]))
    return packs
      .map((pack) =>
        this.summarize(pack, versions.get(pack.latest_version_id), userId, byPack.get(pack.id)),
      )
      .sort((a, b) => Number(b.isOwner) - Number(a.isOwner) || a.name.localeCompare(b.name))
  }

  async detail(userId: string, name: string): Promise<SkillPackDetailDTO> {
    const { pack, connection } = await this.readable(userId, name)
    const version = await this.findVersionById(pack.latest_version_id)
    const view: SkillPackDetailDTO = {
      ...this.summarize(pack, version, userId, connection),
      skills: version
        ? readSkillsJson(version.skills_json).map((s) => ({
            name: s.name,
            description: s.description,
          }))
        : [],
    }
    if (pack.owner_id === userId) {
      view.sharing = { visibility: pack.visibility as SkillPackVisibility }
    }
    return view
  }

  async skillFile(
    userId: string,
    name: string,
    skillName: string,
    path: unknown,
  ): Promise<SkillFileDTO> {
    const { pack } = await this.readable(userId, name)
    const version = await this.findVersionById(pack.latest_version_id)
    const skill = version
      ? readSkillsJson(version.skills_json).find((item) => item.name === skillName)
      : undefined
    if (!version || !skill) throw new SkillPackError(404, '技能不存在')
    const file = typeof path === 'string' && path ? path : 'SKILL.md'
    const content = skill.files.includes(file)
      ? await this.readVersionFile(version.id, `skills/${skill.name}/${file}`)
      : undefined
    if (content === undefined) throw new SkillPackError(404, '文件不存在')
    return {
      pack: pack.name,
      skill: skill.name,
      description: skill.description,
      files: skill.files,
      path: file,
      content,
    }
  }

  async setVisibility(userId: string, name: string, value: unknown): Promise<SkillPackDetailDTO> {
    const pack = await this.owned(userId, name)
    const visibility = parseVisibility(value)
    await this.sql.execute(`UPDATE skill_packs SET visibility = ?, updated_at = ? WHERE id = ?`, [
      visibility,
      Date.now(),
      pack.id,
    ])
    return this.detail(userId, name)
  }

  async setListing(userId: string, name: string, listed: unknown): Promise<SkillPackDetailDTO> {
    const pack = await this.owned(userId, name)
    if (typeof listed !== 'boolean') throw new SkillPackError(400, '上下架参数无效')
    await this.sql.execute(`UPDATE skill_packs SET status = ?, updated_at = ? WHERE id = ?`, [
      listed ? SKILL_PACK_LISTED : SKILL_PACK_DELISTED,
      Date.now(),
      pack.id,
    ])
    return this.detail(userId, name)
  }

  async connect(userId: string, name: string, scopeValue: unknown): Promise<SkillPackDetailDTO> {
    const scope = parseScope(scopeValue)
    const { pack, connection } = await this.readable(userId, name)
    if (!connection && !canUsePack(pack, userId)) {
      throw new SkillPackError(
        400,
        pack.status === SKILL_PACK_LISTED ? '当前不能连接这个技能包' : '技能包已下架，不能连接',
      )
    }
    const now = Date.now()
    if (connection) {
      await this.sql.execute(
        `UPDATE skill_pack_connections SET scope = ?, updated_at = ? WHERE id = ?`,
        [scope, now, connection.id],
      )
    } else {
      await this.sql.execute(
        `INSERT INTO skill_pack_connections (id, owner_id, pack_id, scope, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(owner_id, pack_id) DO UPDATE SET scope = excluded.scope, updated_at = excluded.updated_at`,
        [crypto.randomUUID(), userId, pack.id, scope, now, now],
      )
    }
    return this.detail(userId, name)
  }

  async disconnect(userId: string, name: string): Promise<{ name: string; disconnected: true }> {
    const { pack, connection } = await this.readable(userId, name)
    if (connection) {
      await this.sql.execute(`DELETE FROM skill_pack_connections WHERE id = ?`, [connection.id])
    }
    return { name: pack.name, disconnected: true }
  }

  async listForBot(userId: string, botId: string): Promise<BotSkillPackDTO[]> {
    const connections = (await this.connectionsOf(userId)).filter((c) => c.scope === 'bots')
    if (connections.length === 0) return []
    const packs = await this.packsByIds(connections.map((c) => c.pack_id))
    const byPack = new Map(packs.map((p) => [p.id, p]))
    const enabled = await this.enabledConnectionIdsForBot(
      connections.map((c) => c.id),
      botId,
    )
    return connections
      .flatMap((c) => {
        const pack = byPack.get(c.pack_id)
        if (!pack) return []
        return [
          {
            name: pack.name,
            description: pack.description,
            enabled: enabled.has(c.id),
            usable: pack.status === SKILL_PACK_LISTED,
          },
        ]
      })
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  async setBotEnabled(
    userId: string,
    name: string,
    botId: string,
    enabled: unknown,
  ): Promise<BotSkillPackDTO[]> {
    if (typeof enabled !== 'boolean') throw new SkillPackError(400, '开关参数无效')
    const { connection } = await this.readable(userId, name)
    if (!connection || connection.scope !== 'bots') {
      throw new SkillPackError(404, '这个技能包没有设置为按 Bot 启用')
    }
    const now = Date.now()
    if (enabled) {
      await this.sql.execute(
        `INSERT OR IGNORE INTO skill_pack_connection_bots (connection_id, bot_id, created_at, updated_at)
         VALUES (?, ?, ?, ?)`,
        [connection.id, botId, now, now],
      )
    } else {
      await this.sql.execute(
        `DELETE FROM skill_pack_connection_bots WHERE connection_id = ? AND bot_id = ?`,
        [connection.id, botId],
      )
    }
    return this.listForBot(userId, botId)
  }

  // --- Runtime channel operations for Bot Agents ---

  async statusForBot(userId: string, botId: string): Promise<{ available: boolean }> {
    const packs = await this.usablePacksOn(userId, botId)
    return { available: packs.length > 0 }
  }

  async searchForBot(
    userId: string,
    botId: string,
    input: { query: string; limit?: number },
  ): Promise<SkillSearchResult> {
    if (typeof input.query !== 'string' || !input.query.trim()) {
      throw new Error('请提供搜索关键词')
    }
    const limit = clampLimit(input.limit)
    const packs = await this.usablePacksOn(userId, botId)
    const hits = rankSkills(candidatesOf(packs), input.query, limit)
    const unconnected = await this.unconnectedPacks(userId)
    const others = rankSkills(candidatesOf(unconnected), input.query, MAX_SEARCH_LIMIT)
    return {
      hits: hits.map((hit) => ({
        skill: `${hit.packName}/${hit.skillName}`,
        description: hit.skillDescription,
        pack: hit.packName,
      })),
      unconnectedPacks: [...new Set(others.map((h) => h.packName))].slice(0, MAX_UNCONNECTED_HINTS),
    }
  }

  async listSkillsForBot(
    userId: string,
    botId: string,
    packName?: string,
  ): Promise<SkillListResult> {
    const packs = await this.usablePacksOn(userId, botId)
    if (!packName) {
      return {
        packs: packs.map(({ pack, version }) => ({
          pack: pack.name,
          description: pack.description,
          skillCount: readSkillsJson(version.skills_json).length,
        })),
      }
    }
    const found = packs.find((item) => item.pack.name === packName)
    if (!found) {
      throw new Error(`当前不能使用技能包 ${packName}：可能没有连接、没有在这个 Bot 开启，或已下架`)
    }
    return {
      pack: found.pack.name,
      skills: readSkillsJson(found.version.skills_json).map((skill) => ({
        skill: `${found.pack.name}/${skill.name}`,
        description: skill.description,
      })),
    }
  }

  async loadSkillForBot(
    userId: string,
    botId: string,
    skillId: string,
    path?: string,
  ): Promise<SkillLoadResult> {
    if (typeof skillId !== 'string' || !skillId.includes('/')) {
      throw new Error('技能编号格式应为“技能包名/技能名”')
    }
    const [packName, skillName] = skillId.split('/', 2) as [string, string]
    const packs = await this.usablePacksOn(userId, botId)
    const found = packs.find((item) => item.pack.name === packName)
    if (!found) {
      throw new Error(`当前不能使用技能包 ${packName}：可能没有连接、没有在这个 Bot 开启，或已下架`)
    }
    const skills = readSkillsJson(found.version.skills_json)
    if (!skills.some((item) => item.name === skillName)) {
      throw new Error(`技能包 ${packName} 中没有技能 ${skillName}`)
    }
    const target = resolveSkillFile(skillName, path)
    const skill = target && skills.find((item) => item.name === target.skill)
    if (!target || !skill || !skill.files.includes(target.file)) {
      throw new Error(`技能包 ${packName} 中没有文件 ${String(path)}`)
    }
    const content = await this.readVersionFile(
      found.version.id,
      `skills/${skill.name}/${target.file}`,
    )
    if (content === undefined) {
      throw new Error(`技能文件 ${target.file} 读取失败`)
    }
    return {
      skill: `${packName}/${skill.name}`,
      pack: found.pack.name,
      ownerName: found.pack.owner_name,
      version: found.version.version,
      path: target.file,
      content,
      files: target.file === 'SKILL.md' ? skill.files : undefined,
    }
  }

  // --- Internal helpers ---

  private async usablePacksOn(userId: string, botId: string): Promise<UsablePack[]> {
    const connections = await this.connectionsOf(userId)
    if (connections.length === 0) return []
    const scopedIds = connections.filter((c) => c.scope === 'bots').map((c) => c.id)
    const enabled = await this.enabledConnectionIdsForBot(scopedIds, botId)
    const packIds = connections
      .filter((c) => c.scope === 'global' || enabled.has(c.id))
      .map((c) => c.pack_id)
    if (packIds.length === 0) return []
    const packs = (await this.packsByIds(packIds)).filter((p) => canUsePack(p, userId))
    return this.withVersions(packs)
  }

  private async unconnectedPacks(userId: string): Promise<UsablePack[]> {
    const { packs, connections } = await this.catalogPacks(userId)
    const connected = new Set(connections.map((c) => c.pack_id))
    const candidates = packs.filter((p) => !connected.has(p.id) && canUsePack(p, userId))
    return this.withVersions(candidates)
  }

  private async withVersions(packs: readonly PackRow[]): Promise<UsablePack[]> {
    const versions = await this.versionsById(packs.map((p) => p.latest_version_id))
    return packs
      .flatMap((pack) => {
        const version = versions.get(pack.latest_version_id)
        return version ? [{ pack, version }] : []
      })
      .sort((a, b) => a.pack.name.localeCompare(b.pack.name))
  }

  private async catalogPacks(userId: string) {
    const connections = await this.connectionsOf(userId)
    const connectedIds = connections.map((c) => c.pack_id)
    const clauses = [`owner_id = ?`, `(status = ${SKILL_PACK_LISTED} AND visibility = 'public')`]
    const params: string[] = [userId]
    if (connectedIds.length > 0) {
      clauses.push(`id IN (${connectedIds.map(() => '?').join(',')})`)
      params.push(...connectedIds)
    }
    const packs = await this.sql.query<PackRow>(
      `SELECT * FROM skill_packs WHERE ${clauses.join(' OR ')}`,
      params,
    )
    return { packs, connections }
  }

  private async findPackByName(name: string): Promise<PackRow | undefined> {
    const rows = await this.sql.query<PackRow>(`SELECT * FROM skill_packs WHERE name = ? LIMIT 1`, [
      name,
    ])
    return rows[0]
  }

  private async packsByIds(ids: readonly string[]): Promise<PackRow[]> {
    if (ids.length === 0) return []
    return this.sql.query<PackRow>(
      `SELECT * FROM skill_packs WHERE id IN (${ids.map(() => '?').join(',')})`,
      [...ids],
    )
  }

  private async findVersionById(id: string): Promise<VersionRow | undefined> {
    const rows = await this.sql.query<VersionRow>(
      `SELECT * FROM skill_pack_versions WHERE id = ? LIMIT 1`,
      [id],
    )
    return rows[0]
  }

  private async versionsById(ids: readonly string[]): Promise<Map<string, VersionRow>> {
    const unique = [...new Set(ids.filter(Boolean))]
    if (unique.length === 0) return new Map()
    const rows = await this.sql.query<VersionRow>(
      `SELECT * FROM skill_pack_versions WHERE id IN (${unique.map(() => '?').join(',')})`,
      unique,
    )
    return new Map(rows.map((r) => [r.id, r]))
  }

  private async connectionsOf(userId: string): Promise<ConnectionRow[]> {
    return this.sql.query<ConnectionRow>(
      `SELECT * FROM skill_pack_connections WHERE owner_id = ?`,
      [userId],
    )
  }

  private async findConnectionByPackName(
    userId: string,
    packName: string,
  ): Promise<ConnectionRow | undefined> {
    const rows = await this.sql.query<ConnectionRow>(
      `SELECT c.* FROM skill_pack_connections c
       JOIN skill_packs p ON p.id = c.pack_id
       WHERE c.owner_id = ? AND p.name = ? LIMIT 1`,
      [userId, packName],
    )
    return rows[0]
  }

  private async enabledConnectionIdsForBot(
    connectionIds: readonly string[],
    botId: string,
  ): Promise<Set<string>> {
    if (connectionIds.length === 0) return new Set()
    const rows = await this.sql.query<{ connection_id: string }>(
      `SELECT connection_id FROM skill_pack_connection_bots
       WHERE bot_id = ? AND connection_id IN (${connectionIds.map(() => '?').join(',')})`,
      [botId, ...connectionIds],
    )
    return new Set(rows.map((r) => r.connection_id))
  }

  private async storeVersionFiles(versionId: string, files: readonly SkillPackFile[], now: number) {
    for (const file of files) {
      const hash = await sha256Hex(file.content)
      const bytes = TEXT_ENCODER.encode(file.content).byteLength
      await this.sql.execute(
        `INSERT OR IGNORE INTO skill_pack_blobs (hash, content, size_bytes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
        [hash, file.content, bytes, now, now],
      )
      await this.sql.execute(
        `INSERT INTO skill_pack_files (version_id, path, content_hash, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
        [versionId, file.path, hash, now, now],
      )
    }
  }

  private async readVersionFile(versionId: string, path: string): Promise<string | undefined> {
    const rows = await this.sql.query<{ content: string }>(
      `SELECT b.content FROM skill_pack_files f
       JOIN skill_pack_blobs b ON b.hash = f.content_hash
       WHERE f.version_id = ? AND f.path = ? LIMIT 1`,
      [versionId, path],
    )
    return rows[0]?.content
  }

  private async readAllVersionFiles(versionId: string): Promise<SkillPackFile[]> {
    return this.sql.query<{ path: string; content: string }>(
      `SELECT f.path, b.content FROM skill_pack_files f
       JOIN skill_pack_blobs b ON b.hash = f.content_hash
       WHERE f.version_id = ?`,
      [versionId],
    )
  }

  private async readable(userId: string, name: string) {
    const pack = await this.findPackByName(name)
    if (!pack) throw new SkillPackError(404, '技能包不存在')
    const connections = await this.connectionsOf(userId)
    const connection = connections.find((c) => c.pack_id === pack.id)
    const visible = canSeePack(pack, userId)
    const allowed =
      pack.owner_id === userId ||
      Boolean(connection) ||
      (visible && pack.status === SKILL_PACK_LISTED)
    if (!allowed) throw new SkillPackError(404, '技能包不存在')
    return { pack, connection }
  }

  private async owned(userId: string, name: string): Promise<PackRow> {
    const pack = await this.findPackByName(name)
    if (!pack) throw new SkillPackError(404, '技能包不存在')
    if (pack.owner_id !== userId) throw new SkillPackError(403, '只有技能包所有者能修改设置')
    return pack
  }

  private summarize(
    pack: PackRow,
    version: VersionRow | undefined,
    userId: string,
    connection: ConnectionRow | undefined,
  ): SkillPackSummaryDTO {
    return {
      name: pack.name,
      description: pack.description,
      ownerName: pack.owner_name,
      version: version?.version ?? '',
      skillCount: version ? readSkillsJson(version.skills_json).length : 0,
      isOwner: pack.owner_id === userId,
      listed: pack.status === SKILL_PACK_LISTED,
      usable: canUsePack(pack, userId),
      connection: connection ? { scope: connection.scope as SkillPackScope } : null,
      updatedAt: pack.updated_at,
    }
  }

  private readPublishFiles(value: unknown): SkillPackFile[] {
    if (!Array.isArray(value) || value.length === 0) {
      throw new SkillPackError(400, '发布内容为空')
    }
    if (value.length > MAX_PUBLISH_FILES) {
      throw new SkillPackError(400, `技能包文件不能超过 ${MAX_PUBLISH_FILES} 个`)
    }
    return value.map((file) => {
      if (
        !file ||
        typeof file !== 'object' ||
        typeof (file as { path?: unknown }).path !== 'string' ||
        typeof (file as { content?: unknown }).content !== 'string'
      ) {
        throw new SkillPackError(400, '文件格式无效，每项需包含 path 和 content')
      }
      return {
        path: (file as { path: string }).path,
        content: (file as { content: string }).content,
      }
    })
  }
}
