import { describe, expect, it } from 'vite-plus/test'
import {
  bumpPatchVersion,
  compareVersions,
  parseSkillPack,
  resolveSkillFile,
  SKILL_PACK_MANIFEST_FILE,
} from '../src/core/skills/pack-parser'
import { rankSkills } from '../src/core/skills/search'

describe('skill pack parser and search', () => {
  it('validates a well-formed skill pack with relative references', () => {
    const parsed = parseSkillPack([
      {
        path: SKILL_PACK_MANIFEST_FILE,
        content: JSON.stringify({
          name: 'ai-daily-brief',
          version: '1.0.0',
          description: 'Daily AI news digest formatting and sourcing rules.',
        }),
      },
      {
        path: 'skills/daily-digest/SKILL.md',
        content: [
          '---',
          'name: daily-digest',
          'description: 整理 AI 日报或每日新闻速递时使用 (AI daily digest)',
          '---',
          '',
          '参考模板见 [模板](references/template.md)。',
        ].join('\n'),
      },
      {
        path: 'skills/daily-digest/references/template.md',
        content: '# Template\n- Item 1',
      },
    ])

    expect(parsed.problems).toEqual([])
    expect(parsed.manifest?.name).toBe('ai-daily-brief')
    expect(parsed.skills).toEqual([
      {
        name: 'daily-digest',
        description: '整理 AI 日报或每日新闻速递时使用 (AI daily digest)',
        files: ['SKILL.md', 'references/template.md'],
      },
    ])
  })

  it('rejects missing relative links and non-text files', () => {
    const parsed = parseSkillPack([
      {
        path: SKILL_PACK_MANIFEST_FILE,
        content: JSON.stringify({ name: 'bad-pack', version: '1.0.0', description: 'Bad' }),
      },
      {
        path: 'skills/demo/SKILL.md',
        content: '---\nname: demo\ndescription: Demo\n---\n\nSee [missing](references/none.md)',
      },
      {
        path: 'skills/demo/run.sh',
        content: 'echo hi',
      },
    ])

    expect(parsed.problems.length).toBeGreaterThanOrEqual(2)
  })

  it('compares and bumps semver versions', () => {
    expect(compareVersions('1.0.1', '1.0.0')).toBeGreaterThan(0)
    expect(compareVersions('1.0.0-alpha', '1.0.0')).toBeLessThan(0)
    expect(bumpPatchVersion('1.2.3')).toBe('1.2.4')
  })

  it('resolves relative skill file paths safely within pack boundaries', () => {
    expect(resolveSkillFile('alpha', undefined)).toEqual({ skill: 'alpha', file: 'SKILL.md' })
    expect(resolveSkillFile('alpha', 'references/a.md')).toEqual({
      skill: 'alpha',
      file: 'references/a.md',
    })
    expect(resolveSkillFile('alpha', '../beta/SKILL.md')).toEqual({
      skill: 'beta',
      file: 'SKILL.md',
    })
    expect(resolveSkillFile('alpha', '../../etc/passwd')).toBeUndefined()
  })

  it('ranks skills by weighted fields and keyword rarity', () => {
    const hits = rankSkills(
      [
        {
          packName: 'news',
          packDescription: 'News helpers',
          skillName: 'daily-digest',
          skillDescription: '整理 AI 日报和每日速递',
        },
        {
          packName: 'ops',
          packDescription: 'Ops helpers',
          skillName: 'postmortem',
          skillDescription: '故障复盘模板',
        },
      ],
      '日报 daily',
      5,
    )
    expect(hits).toHaveLength(1)
    expect(hits[0]?.skillName).toBe('daily-digest')
  })
})
