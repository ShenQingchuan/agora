/** Target of a link inside a skill markdown file: sibling/pack file or external URL. */
export type SkillLinkTarget =
  | { kind: 'file'; skill: string; path: string }
  | { kind: 'external'; href: string }

/**
 * Resolve a markdown link inside a skill file. Relative paths resolve from the current
 * file's directory and may reference sibling skills via `../other-skill/file`.
 */
export function resolveSkillLink(
  skill: string,
  currentPath: string,
  href: string,
): SkillLinkTarget | undefined {
  if (/^https?:\/\//i.test(href)) return { kind: 'external', href }
  if (!href || href.startsWith('#') || href.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(href)) {
    return undefined
  }
  let target = href.split(/[?#]/)[0] ?? ''
  try {
    target = decodeURI(target)
  } catch {
    // keep raw target
  }
  const segments = [skill, ...currentPath.split('/').slice(0, -1)]
  for (const segment of target.split('/')) {
    if (segment === '..') {
      if (segments.length === 0) return undefined
      segments.pop()
    } else if (segment && segment !== '.') {
      segments.push(segment)
    }
  }
  const [targetSkill, ...rest] = segments
  return targetSkill && rest.length > 0
    ? { kind: 'file', skill: targetSkill, path: rest.join('/') }
    : undefined
}

/** Strip YAML frontmatter from SKILL.md when rendering in the web viewer. */
export function stripFrontmatter(content: string): string {
  return content.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '')
}
