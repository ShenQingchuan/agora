import { useBotActions } from './useBotQueries'
import { useBotSocket } from './useBotSocket'
import { useFeedActions } from './useFeedQueries'

export { useBotDetailQuery, useBotsQuery } from './useBotQueries'
export { streamingBots } from './useBotSocket'
export {
  useBookmarksQuery,
  useFeedQuery,
  usePostCommentsQuery,
  usePostDetailQuery,
  useTrendingTopicsQuery,
} from './useFeedQueries'

export function useAgoraActions() {
  return {
    ...useFeedActions(),
    ...useBotActions(),
    ...useBotSocket(),
  }
}
