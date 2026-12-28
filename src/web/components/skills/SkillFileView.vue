<script setup lang="ts">
import { CircleArrowLeft } from 'kubai-icons-vue/duotone'
import { computed, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useSkillFileQuery } from '../../composables/useSkillPacks'
import { resolveSkillLink, stripFrontmatter } from '../../utils/skillFileLink'
import ChatMarkdownContent from '../ChatMarkdownContent.vue'

const props = defineProps<{
  pack: string
  skill: string
}>()

const emit = defineEmits<{ back: [] }>()
const { t } = useI18n()

const skill = shallowRef(props.skill)
const path = shallowRef('SKILL.md')

watch(
  () => props.skill,
  (value) => {
    skill.value = value
    path.value = 'SKILL.md'
  },
)

const fileQuery = useSkillFileQuery(
  () => props.pack,
  () => skill.value,
  () => path.value,
)
const file = computed(() => fileQuery.data.value)
const loaded = computed(() =>
  file.value?.skill === skill.value && file.value.path === path.value ? file.value : undefined,
)

interface TreeItem {
  kind: 'dir' | 'file'
  label: string
  path?: string
  depth: number
}

const tree = computed<TreeItem[]>(() => {
  const files = [...(file.value?.files ?? [])].sort(
    (a, b) => Number(b === 'SKILL.md') - Number(a === 'SKILL.md') || a.localeCompare(b),
  )
  const items: TreeItem[] = []
  let currentDir = ''
  for (const filePath of files) {
    const slash = filePath.lastIndexOf('/')
    const dir = slash < 0 ? '' : filePath.slice(0, slash + 1)
    if (dir && dir !== currentDir) {
      items.push({ kind: 'dir', label: dir, depth: 0 })
    }
    currentDir = dir
    items.push({
      kind: 'file',
      label: filePath.slice(slash + 1),
      path: filePath,
      depth: dir ? 1 : 0,
    })
  }
  return items
})

const isMarkdown = computed(() => path.value.toLowerCase().endsWith('.md'))
const body = computed(() => {
  const content = loaded.value?.content ?? ''
  return path.value === 'SKILL.md' ? stripFrontmatter(content) : content
})

function openFile(nextPath: string, nextSkill = skill.value) {
  skill.value = nextSkill
  path.value = nextPath
}

function onArticleClick(event: MouseEvent) {
  const anchor = (event.target as HTMLElement | null)?.closest('a')
  const href = anchor?.getAttribute('href')
  const target = href ? resolveSkillLink(skill.value, path.value, href) : undefined
  if (!target) return
  event.preventDefault()
  if (target.kind === 'file') {
    openFile(target.path, target.skill)
  } else {
    window.open(target.href, '_blank', 'noopener')
  }
}
</script>

<template>
  <section class="skill-file-view">
    <header class="skill-file-header">
      <button
        type="button"
        class="skill-file-back"
        :aria-label="t('skillPacks.backToPack')"
        @click="emit('back')"
      >
        <CircleArrowLeft :size="18" color="currentColor" trigger="parent" />
      </button>
      <span class="skill-file-pack">{{ props.pack }} /</span>
      <h3>{{ skill }}</h3>
    </header>

    <p v-if="file?.skill === skill && file.description" class="skill-file-description">
      {{ file.description }}
    </p>

    <div class="skill-file-body">
      <nav class="skill-file-nav" :aria-label="t('skillPacks.skillFiles')">
        <template v-for="item in tree" :key="`${item.kind}:${item.path ?? item.label}`">
          <span v-if="item.kind === 'dir'" class="skill-file-dir" :title="item.label">
            {{ item.label }}
          </span>
          <button
            v-else
            type="button"
            class="skill-file-link"
            :class="{ 'is-active': item.path === path, 'is-nested': item.depth > 0 }"
            :title="item.path"
            :aria-current="item.path === path ? 'page' : undefined"
            @click="openFile(item.path!)"
          >
            {{ item.label }}
          </button>
        </template>
      </nav>

      <article class="skill-file-article" @click="onArticleClick">
        <div v-if="fileQuery.error.value" class="skill-file-state is-error" role="alert">
          {{ fileQuery.error.value.message }}
        </div>
        <div v-else-if="!loaded" class="skill-file-state" aria-busy="true">
          {{ t('skillPacks.loading') }}
        </div>
        <ChatMarkdownContent
          v-else-if="isMarkdown"
          :key="`${skill}/${path}`"
          :custom-id="`skill-${skill}-${path}`"
          :content="body"
        />
        <pre v-else class="skill-file-plain">{{ body }}</pre>
      </article>
    </div>
  </section>
</template>

<style scoped>
.skill-file-view {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.skill-file-header {
  display: flex;
  align-items: center;
  gap: 8px;
}

.skill-file-back {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  cursor: pointer;
}

.skill-file-back:hover {
  background: var(--agora-overlay-hover);
  color: var(--astryx-color-text-primary);
}

.skill-file-pack {
  font-size: 13px;
  color: var(--astryx-color-text-secondary);
}

.skill-file-header h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.skill-file-description {
  margin: 0;
  font-size: 13px;
  color: var(--astryx-color-text-secondary);
  line-height: 1.5;
}

.skill-file-body {
  display: grid;
  grid-template-columns: 180px minmax(0, 1fr);
  gap: 16px;
  border: 1px solid var(--agora-border);
  border-radius: 12px;
  background: var(--agora-surface-subtle);
  min-height: 320px;
  max-height: 540px;
  overflow: hidden;
}

.skill-file-nav {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 12px 8px;
  border-right: 1px solid var(--agora-border);
  overflow-y: auto;
}

.skill-file-dir {
  padding: 6px 8px 2px;
  font-size: 11px;
  font-weight: 600;
  color: var(--astryx-color-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.skill-file-link {
  text-align: left;
  padding: 6px 8px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font-size: 12.5px;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.skill-file-link.is-nested {
  padding-left: 18px;
}

.skill-file-link:hover {
  background: var(--agora-overlay-hover);
  color: var(--astryx-color-text-primary);
}

.skill-file-link.is-active {
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
  font-weight: 500;
}

.skill-file-article {
  padding: 16px 20px;
  overflow-y: auto;
  min-width: 0;
}

.skill-file-state {
  font-size: 13px;
  color: var(--astryx-color-text-secondary);
  padding: 24px 0;
}

.skill-file-state.is-error {
  color: var(--astryx-color-text-error, #ef4444);
}

.skill-file-plain {
  margin: 0;
  font-family: var(--agora-font-mono);
  font-size: 12.5px;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-word;
}

@media (max-width: 720px) {
  .skill-file-body {
    grid-template-columns: 1fr;
  }

  .skill-file-nav {
    border-right: none;
    border-bottom: 1px solid var(--agora-border);
    max-height: 140px;
  }
}
</style>
