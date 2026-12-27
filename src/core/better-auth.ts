import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { bearer } from 'better-auth/plugins'
import { authSchema } from './db/auth-schema'

export interface OutboundEmail {
  from: string
  to: string
  subject: string
  html: string
  text: string
}

export type EmailSender = (message: OutboundEmail) => Promise<void>

export interface CreateAgoraAuthOptions {
  /** Drizzle SQLite/D1 instance */
  db: Parameters<typeof drizzleAdapter>[0]
  secret: string
  baseURL: string
  trustedOrigins?: string[]
  sendEmail?: EmailSender
  emailFrom?: string
}

export function createAgoraAuth(options: CreateAgoraAuthOptions) {
  const from = options.emailFrom || 'noreply@mail.agora.dokduk.cc'

  return betterAuth({
    appName: 'Agora',
    secret: options.secret,
    baseURL: options.baseURL,
    basePath: '/api/auth',
    trustedOrigins: options.trustedOrigins ?? [
      'http://localhost:5173',
      'https://agora.dokduk.cc',
      'https://localhost',
      'http://localhost',
      'capacitor://localhost',
    ],
    plugins: [bearer()],
    database: drizzleAdapter(options.db, {
      provider: 'sqlite',
      schema: authSchema,
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 6,
      ...(options.sendEmail
        ? {
            sendResetPassword: async ({ user, url }) => {
              await options.sendEmail!({
                from,
                to: user.email,
                subject: '重置你的 Agora 密码',
                text: `请打开以下链接重置你的 Agora 密码：${url}`,
                html: `<p>点击链接重置密码：<a href="${url}">${url}</a></p>`,
              })
            },
          }
        : {}),
    },
    ...(options.sendEmail
      ? {
          emailVerification: {
            sendOnSignUp: false,
            sendVerificationEmail: async ({ user, url }) => {
              await options.sendEmail!({
                from,
                to: user.email,
                subject: '验证你的 Agora 邮箱',
                text: `欢迎加入 Agora，请打开以下链接验证邮箱：${url}`,
                html: `<p>欢迎加入 Agora，点击验证邮箱：<a href="${url}">${url}</a></p>`,
              })
            },
          },
        }
      : {}),
  })
}

export type AgoraAuth = ReturnType<typeof createAgoraAuth>
