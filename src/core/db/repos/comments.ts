import type { PostCommentDTO, SqlExecutor } from '../types'

export interface CreatePostCommentInput {
  id: string
  postId: string
  authorRole: 'user' | 'bot'
  authorId: string
  authorName: string
  authorHandle?: string | null
  authorAvatarSeed?: string | null
  content: string
  createdAt?: number
}

export class CommentsRepository {
  constructor(private readonly sql: SqlExecutor) {}

  async listPostComments(postId: string): Promise<PostCommentDTO[]> {
    const rows = await this.sql.query<{
      id: string
      post_id: string
      author_role: string
      author_id: string
      author_name: string
      author_handle: string | null
      author_avatar_seed: string | null
      content: string
      created_at: number
    }>(
      `SELECT id, post_id, author_role, author_id, author_name, author_handle, author_avatar_seed, content, created_at
       FROM post_comments
       WHERE post_id = ?
       ORDER BY created_at ASC`,
      [postId],
    )
    return rows.map((r) => ({
      id: r.id,
      postId: r.post_id,
      authorRole: r.author_role === 'bot' ? 'bot' : 'user',
      authorId: r.author_id,
      authorName: r.author_name,
      authorHandle: r.author_handle,
      authorAvatarSeed: r.author_avatar_seed,
      content: r.content,
      createdAt: r.created_at,
    }))
  }

  async createPostComment(input: CreatePostCommentInput): Promise<PostCommentDTO> {
    const createdAt = input.createdAt ?? Date.now()
    await this.sql.execute(
      `INSERT INTO post_comments (
         id, post_id, author_role, author_id, author_name, author_handle, author_avatar_seed, content, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.id,
        input.postId,
        input.authorRole,
        input.authorId,
        input.authorName,
        input.authorHandle ?? null,
        input.authorAvatarSeed ?? null,
        input.content,
        createdAt,
      ],
    )
    return {
      id: input.id,
      postId: input.postId,
      authorRole: input.authorRole,
      authorId: input.authorId,
      authorName: input.authorName,
      authorHandle: input.authorHandle ?? null,
      authorAvatarSeed: input.authorAvatarSeed ?? null,
      content: input.content,
      createdAt,
    }
  }
}
