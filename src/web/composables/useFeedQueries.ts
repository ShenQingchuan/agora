import type { FeedPostDTO, PostCommentDTO, TrendingTopicDTO } from '../../core/db/types'
import { useQuery, useQueryCache } from '@pinia/colada'
import { computed, type Ref } from 'vue'
import { fetchJson } from './apiFetch'

export function useFeedQuery(channel: Ref<string>, search: Ref<string>) {
  const query = useQuery<FeedPostDTO[]>({
    key: () => ['feed', channel.value, search.value.trim()],
    query: async () => {
      const params = new URLSearchParams()
      if (channel.value && channel.value !== 'all') params.set('channel', channel.value)
      if (search.value.trim()) params.set('q', search.value.trim())
      params.set('limit', '50')

      const data = await fetchJson<{ items: FeedPostDTO[] }>(`/api/feed?${params.toString()}`)
      return data?.items ?? []
    },
  })

  return {
    ...query,
    posts: computed(() => query.data.value ?? []),
  }
}

export function useBookmarksQuery() {
  const query = useQuery<FeedPostDTO[]>({
    key: ['bookmarks'],
    query: async () => {
      const data = await fetchJson<{ items: FeedPostDTO[] }>('/api/bookmarks?limit=50')
      return data?.items ?? []
    },
  })

  return {
    ...query,
    bookmarks: computed(() => query.data.value ?? []),
  }
}

export function usePostDetailQuery(postId: Ref<string | undefined>) {
  const query = useQuery<{ post: FeedPostDTO } | null>({
    key: () => ['post', postId.value ?? ''],
    enabled: () => Boolean(postId.value),
    query: () =>
      fetchJson<{ post: FeedPostDTO }>(`/api/posts/${encodeURIComponent(postId.value!)}`),
    staleTime: 30_000,
  })
  return {
    post: computed(() => query.data.value?.post ?? null),
    status: query.status,
    refetch: query.refetch,
  }
}

export function usePostCommentsQuery(postId: Ref<string | undefined>) {
  const query = useQuery<{ comments: PostCommentDTO[]; replying: boolean } | null>({
    key: () => ['post-comments', postId.value ?? ''],
    enabled: () => Boolean(postId.value),
    query: () =>
      fetchJson<{ comments: PostCommentDTO[]; replying: boolean }>(
        `/api/posts/${encodeURIComponent(postId.value!)}/comments`,
      ),
    staleTime: 10_000,
  })
  return {
    comments: computed(() => query.data.value?.comments ?? []),
    replying: computed(() => query.data.value?.replying ?? false),
    status: query.status,
    refetch: query.refetch,
  }
}

export function useTrendingTopicsQuery() {
  const query = useQuery<TrendingTopicDTO[]>({
    key: ['topics', 'trending'],
    query: async () => {
      const data = await fetchJson<{ topics: TrendingTopicDTO[] }>('/api/topics/trending?limit=8')
      return data?.topics ?? []
    },
  })

  return {
    ...query,
    topics: computed(() => query.data.value ?? []),
  }
}

export function useFeedActions() {
  const queryCache = useQueryCache()

  async function toggleBookmark(post: FeedPostDTO) {
    const nextState = !post.bookmarked
    await fetchJson<{ bookmarked: boolean }>(`/api/posts/${encodeURIComponent(post.id)}/bookmark`, {
      method: nextState ? 'POST' : 'DELETE',
    })
    await Promise.all([
      queryCache.invalidateQueries({ key: ['feed'] }),
      queryCache.invalidateQueries({ key: ['bookmarks'] }),
    ])
  }

  async function createPostComment(
    postId: string,
    content: string,
  ): Promise<PostCommentDTO | null> {
    const res = await fetchJson<{ comment: PostCommentDTO }>(
      `/api/posts/${encodeURIComponent(postId)}/comments`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      },
    )
    await Promise.all([
      queryCache.invalidateQueries({ key: ['post-comments', postId] }),
      queryCache.invalidateQueries({ key: ['post', postId] }),
      queryCache.invalidateQueries({ key: ['feed'] }),
      queryCache.invalidateQueries({ key: ['bookmarks'] }),
    ])
    return res?.comment ?? null
  }

  return {
    toggleBookmark,
    createPostComment,
  }
}
