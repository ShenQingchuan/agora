import type { AgoraAppDeps, AgoraHonoEnv } from './context'
import { Hono } from 'hono'
import { SkillPackError, SkillPackRepository } from '../skills/repository'

function handleSkillError(c: { json: (data: unknown, status?: number) => Response }, err: unknown) {
  if (err instanceof SkillPackError) {
    return c.json(
      {
        error: {
          code: 'SKILL_PACK_ERROR',
          message: err.message,
          ...(err.problems ? { problems: err.problems } : {}),
        },
      },
      err.status as 400,
    )
  }
  return c.json(
    {
      error: { code: 'INTERNAL_ERROR', message: err instanceof Error ? err.message : String(err) },
    },
    500,
  )
}

export function createSkillPacksRoutes(deps: AgoraAppDeps): Hono<AgoraHonoEnv> {
  const routes = new Hono<AgoraHonoEnv>()
  const getRepo = () => {
    if (!deps.sql) throw new SkillPackError(503, 'Database unavailable')
    return new SkillPackRepository(deps.sql)
  }

  routes.post('/skill-packs/publish', async (c) => {
    try {
      const user = c.get('user')
      const body = await c.req.json<{ files?: unknown }>()
      const result = await getRepo().publish({ id: user.id, name: user.name }, body.files)
      return c.json(result, 201)
    } catch (err) {
      return handleSkillError(c, err)
    }
  })

  routes.get('/skill-packs', async (c) => {
    try {
      const user = c.get('user')
      const items = await getRepo().catalog(user.id)
      return c.json({ items })
    } catch (err) {
      return handleSkillError(c, err)
    }
  })

  routes.get('/skill-packs/bots/:botId', async (c) => {
    try {
      const user = c.get('user')
      const botId = c.req.param('botId')
      const items = await getRepo().listForBot(user.id, botId)
      return c.json({ items })
    } catch (err) {
      return handleSkillError(c, err)
    }
  })

  routes.get('/skill-packs/:name', async (c) => {
    try {
      const user = c.get('user')
      const detail = await getRepo().detail(user.id, c.req.param('name'))
      return c.json(detail)
    } catch (err) {
      return handleSkillError(c, err)
    }
  })

  routes.get('/skill-packs/:name/skills/:skill/file', async (c) => {
    try {
      const user = c.get('user')
      const file = await getRepo().skillFile(
        user.id,
        c.req.param('name'),
        c.req.param('skill'),
        c.req.query('path'),
      )
      return c.json(file)
    } catch (err) {
      return handleSkillError(c, err)
    }
  })

  routes.put('/skill-packs/:name/visibility', async (c) => {
    try {
      const user = c.get('user')
      const body = await c.req.json<{ visibility?: unknown }>()
      const detail = await getRepo().setVisibility(user.id, c.req.param('name'), body.visibility)
      return c.json(detail)
    } catch (err) {
      return handleSkillError(c, err)
    }
  })

  routes.put('/skill-packs/:name/listing', async (c) => {
    try {
      const user = c.get('user')
      const body = await c.req.json<{ listed?: unknown }>()
      const detail = await getRepo().setListing(user.id, c.req.param('name'), body.listed)
      return c.json(detail)
    } catch (err) {
      return handleSkillError(c, err)
    }
  })

  routes.put('/skill-packs/:name/connection', async (c) => {
    try {
      const user = c.get('user')
      const body = await c.req.json<{ scope?: unknown }>()
      const detail = await getRepo().connect(user.id, c.req.param('name'), body.scope)
      return c.json(detail)
    } catch (err) {
      return handleSkillError(c, err)
    }
  })

  routes.delete('/skill-packs/:name/connection', async (c) => {
    try {
      const user = c.get('user')
      const result = await getRepo().disconnect(user.id, c.req.param('name'))
      return c.json(result)
    } catch (err) {
      return handleSkillError(c, err)
    }
  })

  routes.put('/skill-packs/:name/bots/:botId', async (c) => {
    try {
      const user = c.get('user')
      const body = await c.req.json<{ enabled?: unknown }>()
      const items = await getRepo().setBotEnabled(
        user.id,
        c.req.param('name'),
        c.req.param('botId'),
        body.enabled,
      )
      return c.json({ items })
    } catch (err) {
      return handleSkillError(c, err)
    }
  })

  return routes
}
