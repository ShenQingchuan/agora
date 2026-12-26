export interface SkillSearchCandidate {
  packName: string
  packDescription: string
  skillName: string
  skillDescription: string
}

export interface SkillSearchHit extends SkillSearchCandidate {
  score: number
}

const FIELD_WEIGHTS = [
  ['skillName', 4],
  ['skillDescription', 3],
  ['packName', 2],
  ['packDescription', 1],
] as const satisfies readonly (readonly [keyof SkillSearchCandidate, number])[]

/** Deduplicated lowercase keywords; models typically supply both Chinese and English terms. */
export function splitKeywords(query: string): string[] {
  return [
    ...new Set(
      query
        .toLowerCase()
        .split(/[\s,，、;；]+/)
        .filter(Boolean),
    ),
  ].slice(0, 20)
}

/** Short 1-3 char ASCII tokens match whole words so "ui" does not hit "build". */
function matches(text: string, keyword: string): boolean {
  if (/^[a-z0-9]{1,3}$/.test(keyword)) {
    return new RegExp(`(^|[^a-z0-9])${keyword}($|[^a-z0-9])`).test(text)
  }
  return text.includes(keyword)
}

/**
 * Higher score for more matched keywords, higher-weight fields, and rarer keywords (IDF).
 * Ties break deterministically by "packName/skillName".
 */
export function rankSkills(
  candidates: readonly SkillSearchCandidate[],
  query: string,
  limit: number,
): SkillSearchHit[] {
  const keywords = splitKeywords(query)
  if (keywords.length === 0 || candidates.length === 0) return []

  const lowered = candidates.map((candidate) => ({
    candidate,
    fields: FIELD_WEIGHTS.map(
      ([field, weight]) => [candidate[field].toLowerCase(), weight] as const,
    ),
  }))

  const rarity = new Map(
    keywords.map((keyword) => {
      const hits = lowered.filter((item) =>
        item.fields.some(([text]) => matches(text, keyword)),
      ).length
      return [keyword, hits === 0 ? 0 : 1 + Math.log(candidates.length / hits)]
    }),
  )

  return lowered
    .map(({ candidate, fields }) => {
      let score = 0
      for (const keyword of keywords) {
        const best = Math.max(
          0,
          ...fields.filter(([text]) => matches(text, keyword)).map(([, weight]) => weight),
        )
        score += best * (rarity.get(keyword) ?? 0)
      }
      return { ...candidate, score }
    })
    .filter((hit) => hit.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        `${a.packName}/${a.skillName}`.localeCompare(`${b.packName}/${b.skillName}`),
    )
    .slice(0, limit)
}
