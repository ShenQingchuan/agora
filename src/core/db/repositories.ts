import type {
  BotDetailDTO,
  BotListItemDTO,
  FeedPostDTO,
  PostCommentDTO,
  SavedModelEntry,
  ScheduleDTO,
  ScheduleStatus,
  SqlExecutor,
  SupportedModelProvider,
  TrendingTopicDTO,
} from './types'
import { BotsRepository, type CreateBotInput, type UpdateBotPatch } from './repos/bots'
import { CommentsRepository, type CreatePostCommentInput } from './repos/comments'
import { PostsRepository, type CreatePostInput, type UpdatePostPatch } from './repos/posts'
import { SchedulesRepository, type CreateScheduleInput } from './repos/schedules'
import {
  UserSettingsRepository,
  type UserCredentialRecord,
  type UserModelPreferencesRecord,
} from './repos/user-settings'

export { decodeCursor, encodeCursor } from './repos/cursor'
export type { CreateBotInput, UpdateBotPatch } from './repos/bots'
export type { CreatePostCommentInput } from './repos/comments'
export type { CreatePostInput, UpdatePostPatch } from './repos/posts'
export type { CreateScheduleInput } from './repos/schedules'
export type { UserCredentialRecord, UserModelPreferencesRecord } from './repos/user-settings'

export class AgoraRepository {
  readonly bots: BotsRepository
  readonly schedules: SchedulesRepository
  readonly posts: PostsRepository
  readonly comments: CommentsRepository
  readonly userSettings: UserSettingsRepository

  constructor(sql: SqlExecutor) {
    this.bots = new BotsRepository(sql)
    this.schedules = new SchedulesRepository(sql)
    this.posts = new PostsRepository(sql)
    this.comments = new CommentsRepository(sql)
    this.userSettings = new UserSettingsRepository(sql)
  }

  createBot(input: CreateBotInput): Promise<BotDetailDTO> {
    return this.bots.createBot(input)
  }

  listBots(options: { ownerId: string; scope: 'mine' | 'discover' }): Promise<BotListItemDTO[]> {
    return this.bots.listBots(options)
  }

  getBotById(botId: string): Promise<BotDetailDTO | undefined> {
    return this.bots.getBotById(botId)
  }

  updateBot(botId: string, patch: UpdateBotPatch): Promise<BotDetailDTO | undefined> {
    return this.bots.updateBot(botId, patch)
  }

  updateBotLastChat(botId: string, preview: string, at?: number): Promise<void> {
    return this.bots.updateBotLastChat(botId, preview, at)
  }

  deleteBot(botId: string): Promise<boolean> {
    return this.bots.deleteBot(botId)
  }

  createSchedule(input: CreateScheduleInput): Promise<ScheduleDTO> {
    return this.schedules.createSchedule(input)
  }

  listBotSchedules(botId: string): Promise<ScheduleDTO[]> {
    return this.schedules.listBotSchedules(botId)
  }

  updateScheduleStatus(
    botId: string,
    scheduleId: string,
    status: ScheduleStatus,
  ): Promise<ScheduleDTO | undefined> {
    return this.schedules.updateScheduleStatus(botId, scheduleId, status)
  }

  advanceScheduleRun(
    botId: string,
    scheduleId: string,
    update: {
      nextRunAt: number | null
      lastRunAt?: number
      lastStatus?: 'ok' | 'error'
      lastSummary?: string
    },
  ): Promise<void> {
    return this.schedules.advanceScheduleRun(botId, scheduleId, update)
  }

  createPost(input: CreatePostInput, userId: string): Promise<FeedPostDTO> {
    return this.posts.createPost(input, userId)
  }

  updatePost(
    botId: string,
    postId: string,
    patch: UpdatePostPatch,
    userId: string,
  ): Promise<FeedPostDTO | undefined> {
    return this.posts.updatePost(botId, postId, patch, userId)
  }

  deletePost(botId: string, postId: string): Promise<{ channel: string } | null> {
    return this.posts.deletePost(botId, postId)
  }

  getPostById(postId: string, userId: string): Promise<FeedPostDTO | undefined> {
    return this.posts.getPostById(postId, userId)
  }

  listFeed(options: {
    userId: string
    channel?: string
    botId?: string
    q?: string
    cursor?: string
    limit: number
  }): Promise<{ items: FeedPostDTO[]; nextCursor: string | null }> {
    return this.posts.listFeed(options)
  }

  addBookmark(userId: string, postId: string): Promise<boolean> {
    return this.posts.addBookmark(userId, postId)
  }

  removeBookmark(userId: string, postId: string): Promise<void> {
    return this.posts.removeBookmark(userId, postId)
  }

  listBookmarks(options: {
    userId: string
    cursor?: string
    limit: number
  }): Promise<{ items: FeedPostDTO[]; nextCursor: string | null }> {
    return this.posts.listBookmarks(options)
  }

  listTrendingTopics(hours?: number, limit?: number): Promise<TrendingTopicDTO[]> {
    return this.posts.listTrendingTopics(hours, limit)
  }

  listPostComments(postId: string): Promise<PostCommentDTO[]> {
    return this.comments.listPostComments(postId)
  }

  createPostComment(input: CreatePostCommentInput): Promise<PostCommentDTO> {
    return this.comments.createPostComment(input)
  }

  listUserCredentials(userId: string): Promise<UserCredentialRecord[]> {
    return this.userSettings.listUserCredentials(userId)
  }

  upsertUserCredential(
    userId: string,
    provider: SupportedModelProvider,
    encryptedApiKey: string,
    keyHint: string,
  ): Promise<void> {
    return this.userSettings.upsertUserCredential(userId, provider, encryptedApiKey, keyHint)
  }

  deleteUserCredential(userId: string, provider: SupportedModelProvider): Promise<boolean> {
    return this.userSettings.deleteUserCredential(userId, provider)
  }

  getUserModelPreferences(userId: string): Promise<UserModelPreferencesRecord> {
    return this.userSettings.getUserModelPreferences(userId)
  }

  upsertUserModelPreferences(
    userId: string,
    patch: {
      defaultProvider?: SupportedModelProvider | null
      defaultModelId?: string | null
      savedModels?: SavedModelEntry[]
    },
  ): Promise<UserModelPreferencesRecord> {
    return this.userSettings.upsertUserModelPreferences(userId, patch)
  }
}
