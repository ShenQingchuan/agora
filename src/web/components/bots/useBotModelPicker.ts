import type { SelectorOption } from '@astryx-vue/core'
import { computed, onMounted, ref, type ComputedRef } from 'vue'
import { useI18n } from 'vue-i18n'
import type { BotListItemDTO, SupportedModelProvider } from '../../../core/db/types'
import {
  fetchModelsDevCatalog,
  mergeCatalogModels,
  useModelSettingsQuery,
  type CatalogModelItem,
} from '../../composables/useModelsDev'
import { pushToast } from '../../composables/useToast'

export function useBotModelPicker(
  activeBot: ComputedRef<BotListItemDTO | null>,
  updateBotModel: (
    botId: string,
    provider: SupportedModelProvider,
    modelId: string,
  ) => Promise<void>,
) {
  const { t } = useI18n()
  const { settings: modelSettings } = useModelSettingsQuery()
  const liveCatalog = ref<CatalogModelItem[]>([])

  onMounted(() => {
    void fetchModelsDevCatalog(false).then((entries) => {
      liveCatalog.value = entries
    })
  })

  const modelOptions = computed<SelectorOption[]>(() => {
    const s = modelSettings.value
    const list: SelectorOption[] = []
    if (!s) return list
    const seen = new Set<string>()
    const pushOption = (provider: SupportedModelProvider, modelId: string, name: string) => {
      const key = `${provider}::${modelId}`
      if (seen.has(key)) return
      seen.add(key)
      list.push({ value: key, label: name })
    }
    for (const saved of s.savedModels) {
      pushOption(saved.provider, saved.modelId, saved.name)
    }
    const activeProviders = new Set(s.providers.map((p) => p.provider))
    const catalog = mergeCatalogModels(liveCatalog.value, s.fallbackCatalog)
    for (const item of catalog) {
      if (activeProviders.has(item.provider)) {
        pushOption(item.provider, item.id, item.name)
      }
    }
    return list
  })

  const selectedBotModelValue = computed(() => {
    const bot = activeBot.value
    if (bot?.modelProvider && bot?.modelId) {
      return `${bot.modelProvider}::${bot.modelId}`
    }
    const s = modelSettings.value
    if (s?.defaultProvider && s?.defaultModelId) {
      return `${s.defaultProvider}::${s.defaultModelId}`
    }
    return 'opencode-go::muse-ember-1.1'
  })

  async function handleBotModelChange(nextValue: string | number | null | undefined) {
    const bot = activeBot.value
    if (!bot) return
    const raw = typeof nextValue === 'string' ? nextValue : ''
    const [provider, modelId] = raw.split('::')
    if (!provider || !modelId) return
    await updateBotModel(bot.id, provider as SupportedModelProvider, modelId)
    pushToast({ message: t('bots.modelUpdated'), tone: 'success' })
  }

  return {
    modelOptions,
    selectedBotModelValue,
    handleBotModelChange,
  }
}
