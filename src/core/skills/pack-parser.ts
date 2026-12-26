import type { SkillPackFile, SkillPackManifest, SkillPackProblem, SkillPackSkill } from './types'

export const SKILL_PACK_MANIFEST_FILE = 'agora-skills.json'
export const SKILL_PACK_SKILLS_DIR = 'skills'
export const SKILL_PACK_MAX_FILE_BYTES = 256 * 1024
export const SKILL_PACK_MAX_TOTAL_BYTES = 20 * 1024 * 1024
export const SKILL_PACK_TEXT_EXTENSIONS = ['.md', '.txt', '.json', '.yaml', '.yml', '.csv'] as const

const NAME_PATTERN = /^[a-z][a-z0-9-]{1,39}$/
const VERSION_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9a-z.-]+))?$/i
const MARKDOWN_LINK = /\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g
const TEXT_ENCODER = new TextEncoder()

export interface ParseSkillPackOptions {
  checkLinks?: boolean
}

export interface ParsedSkillPack {
  manifest?: SkillPackManifest
  skills: SkillPackSkill[]
  sizeBytes: number
  problems: SkillPackProblem[]
}

function utf8ByteLength(text: string): number {
  return TEXT_ENCODER.encode(text).byteLength
}

function posixNormalize(rawPath: string): string {
  const parts = rawPath.split('/')
  const stack: string[] = []
  for (const part of parts) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (stack.length > 0 && stack[stack.length - 1] !== '..') {
        stack.pop()
      } else {
        stack.push('..')
      }
    } else {
      stack.push(part)
    }
  }
  return stack.join('/')
}

function posixDirname(path: string): string {
  const idx = path.lastIndexOf('/')
  return idx < 0 ? '' : path.slice(0, idx)
}

/** Skill pack names and skill directory names: lowercase letter start, a-z/0-9/-, 2..40 chars. */
export function isSkillPackName(value: unknown): value is string {
  return typeof value === 'string' && NAME_PATTERN.test(value)
}

export function isSemanticVersion(value: unknown): value is string {
  return typeof value === 'string' && VERSION_PATTERN.test(value)
}

/** Compare semver: positive if a > b, 0 if equal; prerelease < release. */
export function compareVersions(a: string, b: string): number {
  const left = VERSION_PATTERN.exec(a)
  const right = VERSION_PATTERN.exec(b)
  if (!left || !right) throw new Error('版本号格式无效')
  for (let index = 1; index <= 3; index += 1) {
    const diff = Number(left[index]) - Number(right[index])
    if (diff !== 0) return diff
  }
  if (left[4] === right[4]) return 0
  if (!left[4]) return 1
  if (!right[4]) return -1
  return left[4] < right[4] ? -1 : 1
}

export function bumpPatchVersion(version: string): string {
  const match = VERSION_PATTERN.exec(version)
  if (!match) return '1.0.0'
  return `${Number(match[1])}.${Number(match[2])}.${Number(match[3]) + 1}`
}

/** Read top-level key: value pairs inside opening `---` frontmatter block (supports `>` and `|`). */
export function readSkillFrontmatter(content: string): Record<string, string> | undefined {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(content)
  if (!match) return undefined
  const fields: Record<string, string> = {}
  const lines = match[1]!.split(/\r?\n/)
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!
    const separator = line.indexOf(':')
    if (separator <= 0 || /^\s/.test(line)) continue
    const key = line.slice(0, separator).trim()
    const value = line.slice(separator + 1).trim()
    const block = /^([>|])[+-]?$/.exec(value)
    if (!block) {
      fields[key] = unquote(value)
      continue
    }
    const body: string[] = []
    while (
      index + 1 < lines.length &&
      (/^\s/.test(lines[index + 1]!) || lines[index + 1]!.trim() === '')
    ) {
      body.push(lines[++index]!.trim())
    }
    fields[key] = body.join(block[1] === '>' ? ' ' : '\n').trim()
  }
  return fields
}

function unquote(value: string): string {
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) {
    return value.slice(1, -1)
  }
  return value
}

export function isSafePackPath(path: string): boolean {
  if (!path || path.includes('\\') || path.startsWith('/') || path.includes('\0')) return false
  return path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..')
}

function hasTextExtension(path: string): boolean {
  const lower = path.toLowerCase()
  return SKILL_PACK_TEXT_EXTENSIONS.some((extension) => lower.endsWith(extension))
}

function parseManifest(
  content: string | undefined,
  problems: SkillPackProblem[],
): SkillPackManifest | undefined {
  const path = SKILL_PACK_MANIFEST_FILE
  if (content === undefined) {
    problems.push({
      path,
      message: `缺少清单文件，请在技能包根目录创建 ${SKILL_PACK_MANIFEST_FILE}`,
    })
    return undefined
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  } catch {
    problems.push({ path, message: '不是有效的 JSON' })
    return undefined
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    problems.push({ path, message: '内容必须是一个 JSON 对象' })
    return undefined
  }
  const { name, version, description } = parsed as Record<string, unknown>
  const before = problems.length
  if (!isSkillPackName(name)) {
    problems.push({
      path,
      message: 'name 必须由小写字母开头，只含小写字母、数字和连字符，2 到 40 个字符',
    })
  }
  if (!isSemanticVersion(version)) {
    problems.push({ path, message: 'version 必须是语义化版本号，例如 1.0.0' })
  }
  if (typeof description !== 'string' || !description.trim()) {
    problems.push({ path, message: 'description 不能为空，用一句话说明技能包用途' })
  } else if (description.length > 200) {
    problems.push({ path, message: 'description 不能超过 200 个字' })
  }
  const extra = Object.keys(parsed).filter(
    (key) => !['name', 'version', 'description'].includes(key),
  )
  if (extra.length > 0) {
    problems.push({
      path,
      message: `不支持的字段：${extra.join('、')}；清单只有 name、version、description 三个字段`,
    })
  }
  if (problems.length > before) return undefined
  return {
    name: name as string,
    version: version as string,
    description: (description as string).trim(),
  }
}

function checkLinks(
  skillDir: string,
  file: SkillPackFile,
  known: Set<string>,
  problems: SkillPackProblem[],
) {
  if (!file.path.toLowerCase().endsWith('.md')) return
  for (const match of file.content.matchAll(MARKDOWN_LINK)) {
    const target = match[1]!.split('#')[0]!
    if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('/')) continue
    let decoded = target
    try {
      decoded = decodeURI(target)
    } catch {
      // keep raw target
    }
    const dir = posixDirname(file.path)
    const resolved = posixNormalize(dir ? `${dir}/${decoded}` : decoded)
    if (!resolved.startsWith(`${skillDir}/`)) {
      problems.push({
        path: file.path,
        message: `链接 ${target} 指向技能目录以外，技能只能引用自己目录里的文件`,
      })
    } else if (!known.has(resolved)) {
      problems.push({ path: file.path, message: `链接 ${target} 找不到对应文件` })
    }
  }
}

/** Validate a skill pack's text files. `problems.length === 0` is required to publish. */
export function parseSkillPack(
  files: readonly SkillPackFile[],
  options: ParseSkillPackOptions = {},
): ParsedSkillPack {
  const { checkLinks: shouldCheckLinks = true } = options
  const problems: SkillPackProblem[] = []
  const known = new Set<string>()
  let sizeBytes = 0

  for (const file of files) {
    const bytes = utf8ByteLength(file.content)
    sizeBytes += bytes
    if (!isSafePackPath(file.path)) {
      problems.push({ path: file.path, message: '路径无效：只能使用技能包内的相对路径' })
      continue
    }
    if (known.has(file.path)) {
      problems.push({ path: file.path, message: '文件重复' })
    }
    known.add(file.path)
    if (!hasTextExtension(file.path)) {
      problems.push({
        path: file.path,
        message: `技能包只能包含文字文件（${SKILL_PACK_TEXT_EXTENSIONS.join('、')}），请移除脚本或其他类型的文件`,
      })
    }
    if (bytes > SKILL_PACK_MAX_FILE_BYTES) {
      problems.push({
        path: file.path,
        message: `单个文件不能超过 ${SKILL_PACK_MAX_FILE_BYTES / 1024} KB`,
      })
    }
    if (
      file.path !== SKILL_PACK_MANIFEST_FILE &&
      !file.path.startsWith(`${SKILL_PACK_SKILLS_DIR}/`)
    ) {
      problems.push({ path: file.path, message: '除清单文件外，其他文件都要放在 skills/ 目录下' })
    }
  }
  if (sizeBytes > SKILL_PACK_MAX_TOTAL_BYTES) {
    problems.push({
      path: '.',
      message: `技能包总大小不能超过 ${SKILL_PACK_MAX_TOTAL_BYTES / 1024 / 1024} MB`,
    })
  }

  const manifest = parseManifest(
    files.find((file) => file.path === SKILL_PACK_MANIFEST_FILE)?.content,
    problems,
  )

  const skills = new Map<string, SkillPackFile[]>()
  for (const file of files) {
    const [root, skillName, ...rest] = file.path.split('/')
    if (
      root !== SKILL_PACK_SKILLS_DIR ||
      !skillName ||
      rest.length === 0 ||
      !isSafePackPath(file.path)
    ) {
      continue
    }
    skills.set(skillName, [...(skills.get(skillName) ?? []), file])
  }
  if (skills.size === 0) {
    problems.push({
      path: SKILL_PACK_SKILLS_DIR,
      message: '至少需要一个技能：skills/<技能名>/SKILL.md',
    })
  }

  const parsedSkills: SkillPackSkill[] = []
  for (const [name, skillFiles] of [...skills].sort(([a], [b]) => a.localeCompare(b))) {
    const skillDir = `${SKILL_PACK_SKILLS_DIR}/${name}`
    if (!isSkillPackName(name)) {
      problems.push({
        path: skillDir,
        message: '技能目录名必须由小写字母开头，只含小写字母、数字和连字符，2 到 40 个字符',
      })
    }
    const entry = skillFiles.find((file) => file.path === `${skillDir}/SKILL.md`)
    if (!entry) {
      problems.push({ path: skillDir, message: '缺少 SKILL.md' })
      continue
    }
    const frontmatter = readSkillFrontmatter(entry.content)
    if (!frontmatter) {
      problems.push({
        path: entry.path,
        message: '开头缺少 --- 包围的 frontmatter，需要写 name 和 description',
      })
      continue
    }
    if (frontmatter.name !== name) {
      problems.push({ path: entry.path, message: `frontmatter 的 name 必须与目录名一致：${name}` })
    }
    const description = frontmatter.description?.trim()
    if (!description) {
      problems.push({
        path: entry.path,
        message: 'frontmatter 的 description 不能为空，写清什么情况下该用这个技能',
      })
    } else if (description.length > 500) {
      problems.push({ path: entry.path, message: 'frontmatter 的 description 不能超过 500 个字' })
    }
    if (shouldCheckLinks) {
      for (const file of skillFiles) {
        checkLinks(skillDir, file, known, problems)
      }
    }
    parsedSkills.push({
      name,
      description: description ?? '',
      files: skillFiles.map((file) => file.path.slice(skillDir.length + 1)).sort(),
    })
  }

  return { manifest, skills: parsedSkills, sizeBytes, problems }
}

/** Resolve a load_skill relative path within the skill pack (supports `../other-skill/file`). */
export function resolveSkillFile(
  skillName: string,
  path: unknown,
): { skill: string; file: string } | undefined {
  const raw = typeof path === 'string' && path.trim() ? path.trim() : 'SKILL.md'
  if (raw.includes('\\') || raw.startsWith('/') || raw.includes('\0')) return undefined
  const normalized = posixNormalize(`skills/${skillName}/${raw}`)
  const [root, skill, ...rest] = normalized.split('/')
  if (root !== 'skills' || !skill || rest.length === 0) return undefined
  return { skill, file: rest.join('/') }
}
