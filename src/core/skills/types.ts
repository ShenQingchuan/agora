export const SKILL_PACK_VISIBILITIES = ['self', 'public'] as const
export type SkillPackVisibility = (typeof SKILL_PACK_VISIBILITIES)[number]

export const SKILL_PACK_SCOPES = ['global', 'bots'] as const
export type SkillPackScope = (typeof SKILL_PACK_SCOPES)[number]

export const SKILL_PACK_LISTED = 0
export const SKILL_PACK_DELISTED = 1

export interface SkillPackFile {
  /** Path relative to the skill pack root, using forward slashes. */
  path: string
  content: string
}

export interface SkillPackManifest {
  name: string
  version: string
  description: string
}

export interface SkillPackSkill {
  name: string
  description: string
  /** All files relative to the skill directory, including SKILL.md. */
  files: string[]
}

export interface SkillPackProblem {
  path: string
  message: string
}

export interface SkillPackSummaryDTO {
  name: string
  description: string
  ownerName: string
  version: string
  skillCount: number
  isOwner: boolean
  listed: boolean
  usable: boolean
  connection: { scope: SkillPackScope } | null
  updatedAt: number
}

export interface SkillPackDetailDTO extends SkillPackSummaryDTO {
  skills: { name: string; description: string }[]
  sharing?: { visibility: SkillPackVisibility }
}

export interface SkillFileDTO {
  pack: string
  skill: string
  description: string
  files: string[]
  path: string
  content: string
}

export interface BotSkillPackDTO {
  name: string
  description: string
  enabled: boolean
  usable: boolean
}

export interface SkillSearchResult {
  hits: { skill: string; description: string; pack: string }[]
  unconnectedPacks: string[]
}

export type SkillListResult =
  | { packs: { pack: string; description: string; skillCount: number }[] }
  | { pack: string; skills: { skill: string; description: string }[] }

export interface SkillLoadResult {
  skill: string
  pack: string
  ownerName: string
  version: string
  path: string
  content: string
  /** Returned only when loading SKILL.md. */
  files?: string[]
}

export interface SaveBotSkillInput {
  pack: string
  packDescription?: string
  skill: string
  description: string
  content: string
  references?: { path: string; content: string }[]
  scope?: SkillPackScope
}

export interface SaveBotSkillResult {
  pack: string
  skill: string
  version: string
  createdPack: boolean
  files: string[]
}
