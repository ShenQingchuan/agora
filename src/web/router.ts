import { createRouter, createWebHistory } from 'vue-router'
import BookmarksPage from './pages/BookmarksPage.vue'
import CreateBotPage from './pages/CreateBotPage.vue'
import DiscoverPage from './pages/DiscoverPage.vue'
import FeedPage from './pages/FeedPage.vue'
import MyBotsPage from './pages/MyBotsPage.vue'

export const router = createRouter({
  history: createWebHistory(),
  routes: [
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
      path: '/:pathMatch(.*)*',
      redirect: '/',
    },
  ],
})
