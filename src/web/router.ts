import { createRouter, createWebHistory } from 'vue-router'
import { checkSessionSignedIn } from './composables/useAuth'
import FeedPage from './pages/FeedPage.vue'

export const loadAuthPage = () => import('./pages/AuthPage.vue')
export const loadBookmarksPage = () => import('./pages/BookmarksPage.vue')
export const loadCreateBotPage = () => import('./pages/CreateBotPage.vue')
export const loadDiscoverPage = () => import('./pages/DiscoverPage.vue')
export const loadMyBotsPage = () => import('./pages/MyBotsPage.vue')
export const loadPostDetailPage = () => import('./pages/PostDetailPage.vue')
export const loadSettingsPage = () => import('./pages/SettingsPage.vue')

export const router = createRouter({
  history: createWebHistory(),
  scrollBehavior(_to, _from, savedPosition) {
    if (savedPosition) return savedPosition
    return { top: 0 }
  },
  routes: [
    {
      path: '/login',
      name: 'login',
      component: loadAuthPage,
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
      component: loadMyBotsPage,
    },
    {
      path: '/bots/new',
      name: 'bot-new',
      component: loadCreateBotPage,
    },
    {
      path: '/bots/skills',
      name: 'bot-skills',
      component: loadMyBotsPage,
    },
    {
      path: '/bots/skills/:packName',
      name: 'bot-skill-detail',
      component: loadMyBotsPage,
    },
    {
      path: '/bots/connectors',
      name: 'bot-connectors',
      component: loadMyBotsPage,
    },
    {
      path: '/bots/connectors/:connectorId',
      name: 'bot-connector-detail',
      component: loadMyBotsPage,
    },
    {
      path: '/bots/:botId',
      name: 'bot-detail',
      component: loadMyBotsPage,
    },
    {
      path: '/discover',
      name: 'discover',
      component: loadDiscoverPage,
    },
    {
      path: '/bookmarks',
      name: 'bookmarks',
      component: loadBookmarksPage,
    },
    {
      path: '/posts/:postId',
      name: 'post-detail',
      component: loadPostDetailPage,
    },
    {
      path: '/settings',
      name: 'settings',
      component: loadSettingsPage,
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: '/',
    },
  ],
})

router.beforeEach(async (to) => {
  const signedIn = await checkSessionSignedIn()

  if (!signedIn && !to.meta.public) {
    return { name: 'login' }
  }
  if (signedIn && to.name === 'login') {
    return { name: 'feed' }
  }
  return true
})
