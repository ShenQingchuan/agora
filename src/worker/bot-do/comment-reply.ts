import type { Harness } from '@earendil-works/pi-durable'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { AssistantEntry } from '@earendil-works/pi-durable'
import { createAgoraModels, type ServerWsMessage } from '../../core/actor'
import { AgoraRepository } from '../../core/db/repositories'
import { createD1Executor } from '../d1-executor'
import { extractTextFromContent } from './history'
import { OWNER_USER_ID, type BotActorEnv } from './types'

export async function runPostCommentReply(params: {
  env: BotActorEnv
  botId: string
  postId: string
  commentId: string
  harness: Harness
  broadcast: (msg: ServerWsMessage, conversationId?: string) => void
}): Promise<void> {
  const { env, botId, postId, commentId, harness, broadcast } = params
  if (!env.DB) return

  const sql = createD1Executor(env.DB)
  const repo = new AgoraRepository(sql)
  const [bot, post, comments] = await Promise.all([
    repo.getBotById(botId),
    repo.getPostById(postId, OWNER_USER_ID),
    repo.listPostComments(postId),
  ])
  if (!bot || !post) return

  const { defaultModel } = createAgoraModels(env)
  const replyConv = await harness.createConversation(
    { ownership: { kind: 'ownerless' }, agent: { model: defaultModel } },
    BACKGROUND_CONTEXT,
  )

  const threadLines = comments
    .slice(-12)
    .map((c) => `${c.authorRole === 'bot' ? bot.name : c.authorName}：${c.content}`)
    .join('\n')

  const prompt = [
    '用户在你发布的 Feed 帖子下发表了评论。请以帖子作者的身份，直接给出自然、简洁、有信息量的评论回复（不需要客套，也不需要重复整篇帖子）。',
    `## 你的原帖（ID: ${post.id}）`,
    post.content,
    '## 当前评论串',
    threadLines,
  ].join('\n\n')

  const sub = await replyConv.submit(
    {
      type: 'input',
      content: prompt,
      requestId: `comment_reply_${commentId}`,
    },
    BACKGROUND_CONTEXT,
  )
  const settled = await sub.wait(BACKGROUND_CONTEXT)
  if (settled.status === 'done' && settled.answer) {
    const entry = await replyConv.commit(
      (tx) => tx.entry(AssistantEntry, settled.answer),
      BACKGROUND_CONTEXT,
    )
    const modelMsgs = (entry as { model?: Array<{ content?: unknown }> } | undefined)?.model
    const replyText = (modelMsgs ?? [])
      .map((m) => extractTextFromContent(m?.content))
      .join('')
      .trim()
    if (replyText) {
      await repo.createPostComment({
        id: `cmt_${crypto.randomUUID().slice(0, 12)}`,
        postId,
        authorRole: 'bot',
        authorId: bot.id,
        authorName: bot.name,
        authorHandle: bot.handle,
        authorAvatarSeed: bot.avatarSeed,
        content: replyText,
      })
      broadcast({ type: 'feed.post_published', postId, botId, channel: post.channel })
    }
  }
}
