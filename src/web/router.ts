import { createRouter, createWebHistory } from 'vue-router'
import { checkSessionSignedIn } from './composables/useAuth'
import FeedPage from './pages/FeedPage.vue'

const AuthPage = () => import('./pages/AuthPage.vue')
const BookmarksPage = () => import('./pages/BookmarksPage.vue')
const CreateBotPage = () => import('./pages/CreateBotPage.vue')
const DiscoverPage = () => import('./pages/DiscoverPage.vue')
const MyBotsPage = () => import('./pages/MyBotsPage.vue')
const PostDetailPage = () => import('./pages/PostDetailPage.vue')
const SettingsPage = () => import('./pages/SettingsPage.vue')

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
  const signedIn = await checkSessionSignedIn()

  if (!signedIn && !to.meta.public) {
    return { name: 'login' }
  }
  if (signedIn && to.name === 'login') {
    return { name: 'feed' }
  }
  return true
})
