import { createRouter, createWebHistory } from 'vue-router'
import { authClient } from './composables/useAuth'
import AuthPage from './pages/AuthPage.vue'
import BookmarksPage from './pages/BookmarksPage.vue'
import CreateBotPage from './pages/CreateBotPage.vue'
import DiscoverPage from './pages/DiscoverPage.vue'
import FeedPage from './pages/FeedPage.vue'
import MyBotsPage from './pages/MyBotsPage.vue'
import PostDetailPage from './pages/PostDetailPage.vue'
import SettingsPage from './pages/SettingsPage.vue'

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: AuthPage,
      meta: { public: true },
    },
    {
      path: '/',
      name: 'feed',
      component: FeedPage,
    },
    {
      path: '/bots',
      name: 'bots',
      component: MyBotsPage,
    },
    {
      path: '/bots/new',
      name: 'bot-new',
      component: CreateBotPage,
    },
    {
      path: '/bots/skills',
      name: 'bot-skills',
      component: MyBotsPage,
    },
    {
      path: '/bots/skills/:packName',
      name: 'bot-skill-detail',
      component: MyBotsPage,
    },
    {
      path: '/bots/connectors',
      name: 'bot-connectors',
      component: MyBotsPage,
    },
    {
      path: '/bots/connectors/:connectorId',
      name: 'bot-connector-detail',
      component: MyBotsPage,
    },
    {
      path: '/bots/:botId',
      name: 'bot-detail',
      component: MyBotsPage,
    },
    {
      path: '/discover',
      name: 'discover',
      component: DiscoverPage,
    },
    {
      path: '/bookmarks',
      name: 'bookmarks',
      component: BookmarksPage,
    },
    {
      path: '/posts/:postId',
      name: 'post-detail',
      component: PostDetailPage,
    },
    {
      path: '/settings',
      name: 'settings',
      component: SettingsPage,
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: '/',
    },
  ],
})

router.beforeEach(async (to) => {
  const session = await authClient.getSession()
  const signedIn = Boolean(session.data?.user)

  if (!signedIn && !to.meta.public) {
    return { name: 'login' }
  }
  if (signedIn && to.name === 'login') {
    return { name: 'feed' }
  }
  return true
})
