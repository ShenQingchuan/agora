import { Hono } from 'hono'
import {
  ConnectorsService,
  ConnectorValidationError,
  McpGatewayError,
  renderConnectorOAuthCallbackPage,
  type CreateCustomConnectorInput,
  type ImportCustomConnectorsInput,
  type UpdateCustomConnectorInput,
} from '../connectors'
import { DB_UNAVAILABLE_ERROR, type AgoraAppDeps, type AgoraHonoEnv } from './context'

const SCOPE_PATTERN = /^[\w:.-]{1,128}$/

function parseScopeList(raw: string | undefined): string[] {
  return [...new Set((raw ?? '').split(/[\s,]+/).filter(Boolean))]
    .filter((s) => SCOPE_PATTERN.test(s))
    .slice(0, 32)
}

function buildService(deps: AgoraAppDeps): ConnectorsService | undefined {
  if (!deps.sql) return undefined
  return new ConnectorsService({
    sql: deps.sql,
    masterSecret: deps.getMasterSecret?.() ?? deps.getAccessToken() ?? 'agora-dev-secret',
    env: {
      tavilyApiKey: deps.getTavilyApiKey?.(),
    },
  })
}

function mapErrorStatus(err: unknown): 400 | 502 {
  if (err instanceof ConnectorValidationError) return 400
  if (err instanceof McpGatewayError) return 502
  return 400
}

export function createConnectorsRoutes(deps: AgoraAppDeps): Hono<AgoraHonoEnv> {
  const routes = new Hono<AgoraHonoEnv>()

  routes.get('/connectors', async (c) => {
    const svc = buildService(deps)
    if (!svc) return c.json(DB_UNAVAILABLE_ERROR, 503)
    const user = c.get('user')
    return c.json(await svc.list(user.id))
  })

  routes.get('/connectors/importable', async (c) => {
    const svc = buildService(deps)
    if (!svc) return c.json(DB_UNAVAILABLE_ERROR, 503)
    const user = c.get('user')
    const botId = c.req.query('botId')?.trim() || undefined
    return c.json(await svc.listImportable(user.id, botId))
  })

  routes.get('/connectors/bots/:botId', async (c) => {
    const svc = buildService(deps)
    if (!svc) return c.json(DB_UNAVAILABLE_ERROR, 503)
    const user = c.get('user')
    const botId = c.req.param('botId')
    return c.json(await svc.listForBot(user.id, botId))
  })

  routes.post('/connectors/custom', async (c) => {
    const svc = buildService(deps)
    if (!svc) return c.json(DB_UNAVAILABLE_ERROR, 503)
    const user = c.get('user')
    try {
      const body = (await c.req.json()) as CreateCustomConnectorInput
      const view = await svc.createCustom(user.id, body)
      return c.json(view, 201)
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'CONNECTOR_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        },
        mapErrorStatus(err),
      )
    }
  })

  routes.post('/connectors/custom/import', async (c) => {
    const svc = buildService(deps)
    if (!svc) return c.json(DB_UNAVAILABLE_ERROR, 503)
    const user = c.get('user')
    try {
      const body = (await c.req.json()) as ImportCustomConnectorsInput
      return c.json(await svc.importCustomJson(user.id, body))
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'CONNECTOR_IMPORT_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        },
        mapErrorStatus(err),
      )
    }
  })

  routes.patch('/connectors/custom/:connectorId', async (c) => {
    const svc = buildService(deps)
    if (!svc) return c.json(DB_UNAVAILABLE_ERROR, 503)
    const user = c.get('user')
    try {
      const body = (await c.req.json()) as UpdateCustomConnectorInput
      return c.json(await svc.updateCustom(user.id, c.req.param('connectorId'), body))
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'CONNECTOR_UPDATE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        },
        mapErrorStatus(err),
      )
    }
  })

  routes.delete('/connectors/custom/:connectorId', async (c) => {
    const svc = buildService(deps)
    if (!svc) return c.json(DB_UNAVAILABLE_ERROR, 503)
    const user = c.get('user')
    try {
      return c.json(await svc.deleteCustom(user.id, c.req.param('connectorId')))
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'CONNECTOR_DELETE_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        },
        mapErrorStatus(err),
      )
    }
  })

  routes.put('/connectors/custom/:connectorId/bots/:botId', async (c) => {
    const svc = buildService(deps)
    if (!svc) return c.json(DB_UNAVAILABLE_ERROR, 503)
    const user = c.get('user')
    try {
      const body = (await c.req.json()) as { enabled?: boolean }
      return c.json(
        await svc.setBotBinding(
          user.id,
          c.req.param('connectorId'),
          c.req.param('botId'),
          Boolean(body?.enabled),
        ),
      )
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'CONNECTOR_BINDING_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        },
        mapErrorStatus(err),
      )
    }
  })

  routes.post('/connectors/:connectorId/connect', async (c) => {
    const svc = buildService(deps)
    if (!svc) return c.json(DB_UNAVAILABLE_ERROR, 503)
    const user = c.get('user')
    try {
      return c.json(await svc.connect(user.id, c.req.param('connectorId')))
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'CONNECTOR_CONNECT_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        },
        mapErrorStatus(err),
      )
    }
  })

  routes.delete('/connectors/:connectorId', async (c) => {
    const svc = buildService(deps)
    if (!svc) return c.json(DB_UNAVAILABLE_ERROR, 503)
    const user = c.get('user')
    try {
      return c.json(await svc.disconnect(user.id, c.req.param('connectorId')))
    } catch (err) {
      return c.json(
        {
          error: {
            code: 'CONNECTOR_DISCONNECT_ERROR',
            message: err instanceof Error ? err.message : String(err),
          },
        },
        mapErrorStatus(err),
      )
    }
  })

  routes.get('/connectors/:connectorId/oauth/start', async (c) => {
    const svc = buildService(deps)
    if (!svc) return c.text('Database unavailable', 503)
    const user = c.get('user')
    const connectorId = c.req.param('connectorId')
    const reqUrl = new URL(c.req.url)
    const callbackUrl = `${reqUrl.origin}/api/connectors/${encodeURIComponent(connectorId)}/oauth/callback`
    try {
      const scopes = parseScopeList(c.req.query('scopes'))
      const res = await svc.startOAuth(user.id, connectorId, callbackUrl, scopes)
      if (res.kind === 'authorized') {
        return c.html(
          renderConnectorOAuthCallbackPage({
            ok: true,
            connectorId,
            connectorName: res.connectorName,
            title: `${res.connectorName} 授权成功`,
            description: '可以关闭此窗口。',
          }),
        )
      }
      return c.redirect(res.authorizationUrl)
    } catch (err) {
      return c.html(
        renderConnectorOAuthCallbackPage({
          ok: false,
          connectorId,
          connectorName: connectorId,
          title: '发起授权失败',
          detail: err instanceof Error ? err.message : String(err),
        }),
        400,
      )
    }
  })

  routes.get('/connectors/:connectorId/oauth/callback', async (c) => {
    const svc = buildService(deps)
    if (!svc) return c.text('Database unavailable', 503)
    const user = c.get('user')
    const connectorId = c.req.param('connectorId')
    const reqUrl = new URL(c.req.url)
    const callbackUrl = `${reqUrl.origin}/api/connectors/${encodeURIComponent(connectorId)}/oauth/callback`
    const query: Record<string, string | undefined> = {}
    reqUrl.searchParams.forEach((v, k) => {
      query[k] = v
    })
    try {
      const { connectorName } = await svc.completeOAuth(user.id, connectorId, callbackUrl, query)
      return c.html(
        renderConnectorOAuthCallbackPage({
          ok: true,
          connectorId,
          connectorName,
          title: `${connectorName} 授权成功`,
          description: '可以关闭此窗口，原页面将自动更新状态。',
        }),
      )
    } catch (err) {
      return c.html(
        renderConnectorOAuthCallbackPage({
          ok: false,
          connectorId,
          connectorName: connectorId,
          title: '授权未完成',
          detail: err instanceof Error ? err.message : String(err),
        }),
        400,
      )
    }
  })

  return routes
}
