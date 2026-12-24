import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { authSchema } from './db/auth-schema'

export interface CreateAgoraAuthOptions {
  /** Drizzle SQLite/D1 instance */
  db: Parameters<typeof drizzleAdapter>[0]
  secret: string
  baseURL: string
  trustedOrigins?: string[]
  resendApiKey?: string
  emailFrom?: string
}

async function sendViaResend(options: {
  apiKey: string
  from: string
  to: string
  subject: string
  html: string
}): Promise<void> {
  await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${options.apiKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      from: options.from,
      to: [options.to],
      subject: options.subject,
      html: options.html,
    }),
  })
}

export function createAgoraAuth(options: CreateAgoraAuthOptions) {
  const from = options.emailFrom || 'Agora <noreply@mail.agora.dokduk.cc>'

  return betterAuth({
    appName: 'Agora',
    secret: options.secret,
    baseURL: options.baseURL,
    basePath: '/api/auth',
    trustedOrigins: options.trustedOrigins ?? ['http://localhost:5173', 'https://agora.dokduk.cc'],
    database: drizzleAdapter(options.db, {
      provider: 'sqlite',
      schema: authSchema,
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 6,
      ...(options.resendApiKey
        ? {
            sendResetPassword: async ({ user, url }) => {
              await sendViaResend({
                apiKey: options.resendApiKey!,
                from,
                to: user.email,
                subject: '重置你的 Agora 密码',
                html: `<p>点击链接重置密码：<a href="${url}">${url}</a></p>`,
              })
            },
          }
        : {}),
    },
    ...(options.resendApiKey
      ? {
          emailVerification: {
            sendOnSignUp: false,
            sendVerificationEmail: async ({ user, url }) => {
              await sendViaResend({
                apiKey: options.resendApiKey!,
                from,
                to: user.email,
                subject: '验证你的 Agora 邮箱',
                html: `<p>欢迎加入 Agora，点击验证邮箱：<a href="${url}">${url}</a></p>`,
              })
            },
          },
        }
      : {}),
  })
}

export type AgoraAuth = ReturnType<typeof createAgoraAuth>
