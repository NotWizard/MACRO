<script setup lang="ts">
// AI 评论卡片（M4 批次形状：overall + provenance；细分页板块切片见 SectionCommentary）。
// 轮询设计（FE-H3）：
//   · setTimeout 链 → 天然串行，请求不会重叠或乱序到达；
//   · 总体 deadline（2 分钟）→ LLM 任务死掉也不会永远轮询；
//   · 取数瞬时失败不覆盖 status（后端几秒后成功仍能收敛），只有 deadline
//     或后端明确 error 才终止；
//   · 卸载时清理 timer 并 abort 在途请求。
// 每次成功取数都 adopt() 进 useCommentary 模块态——细分页切片才不会吃到旧批次。
import { computed, ref, watch, onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { useRefreshStore } from '@/stores/refresh'
import { useCommentary } from '@/composables/useCommentary'
import { api, ApiError } from '@/api/client'
import type { Commentary } from '@/api/types'
import MdLiteText from './MdLiteText.vue'

const EMPTY: Commentary = {
  status: 'empty', msg: null, hint: null, stale: false, regenerating: false,
  overall: '', sections: {}, report: '', report_status: 'missing',
  report_msg: null, provenance: null,
}
const POLL_INTERVAL_MS = 2000
const POLL_DEADLINE_MS = 1_200_000 // 摘要 + 完整报告是两次推理调用，留 20 分钟上限

const data = ref<Commentary>({ ...EMPTY })
const loading = ref(false)
const pollNote = ref<string | null>(null)   // 轮询期间的软提示（不覆盖 status）
const refresh = useRefreshStore()
const router = useRouter()
const { adopt } = useCommentary()

let pollTimer: ReturnType<typeof setTimeout> | null = null
let pollUntil = 0
let controller: AbortController | null = null
let reqId = 0

/** 后端在重新生成时会带回上一版 → 展示旧评论 + 「重新生成中」标记。 */
const regenerating = computed(() => data.value.status === 'generating' && data.value.regenerating && !!data.value.overall)
const reportReady = computed(() => data.value.report_status === 'ready' && !!data.value.report)

function stopPolling() {
  if (pollTimer) { clearTimeout(pollTimer); pollTimer = null }
}

/** 取一次评论。返回 false 表示这次是瞬时网络失败（状态保持不变）。 */
async function pullOnce(): Promise<boolean> {
  const mine = ++reqId
  controller?.abort()
  controller = new AbortController()
  try {
    const r = await api.getCommentary({ signal: controller.signal })
    if (mine !== reqId) return true
    data.value = r
    adopt(r)                       // 同步模块态：细分页切片共享同一批次
    pollNote.value = null
    return true
  } catch (e) {
    if (mine !== reqId) return true
    const err = e as ApiError
    if (err?.kind === 'aborted') return true
    // 瞬时失败绝不写 status='error'：旧实现里一次网络抖动就把卡片永久钉死在
    // 「生成失败」，即使后端几秒后已经成功。
    pollNote.value = `暂时取不到评论（${err?.message ?? '未知错误'}），继续重试…`
    return false
  }
}

function schedulePoll() {
  stopPolling()
  pollTimer = setTimeout(async () => {
    pollTimer = null
    await pullOnce()
    if (data.value.status !== 'generating') { pollNote.value = null; return }
    if (Date.now() >= pollUntil) {
      // 生成任务超出 deadline（LLM 进程可能已死）→ 报超时，停止轮询
        data.value = { ...data.value, status: 'error', msg: '生成超时（20 分钟未完成），请重试' }
      pollNote.value = null
      return
    }
    schedulePoll()
  }, POLL_INTERVAL_MS)
}

function startPolling() {
  pollUntil = Date.now() + POLL_DEADLINE_MS
  schedulePoll()
}

async function pull() {
  await pullOnce()
  if (data.value.status === 'generating') startPolling()
  else stopPolling()
}

async function regenerate() {
  loading.value = true
  pollNote.value = null
  try {
    const r = await api.regenerateCommentary()
    data.value = r
    if (r.status === 'ok') adopt(r)
    // If backend kicked off async generation, poll until done.
    if (r.status === 'generating') startPolling()
  } catch (e) {
    // 前端 30s abort 但后端仍在生成 → 转轮询等结果，不误报失败
    const err = e as ApiError
    if (err?.kind === 'timeout') { startPolling(); return }
    // 用户主动触发的 POST 失败是确定性的失败 → 可以写 error
    data.value = { ...data.value, status: 'error', msg: (e as Error).message }
  } finally {
    loading.value = false
  }
}

onMounted(pull)
onUnmounted(() => { stopPolling(); controller?.abort() })
// 数据刷新后 backend 已重生成评论；重取（若仍 generating 则继续轮询）
watch(() => refresh.lastRefreshedAt, pull)
</script>

<template>
  <div class="card-elevated bg-card border border-border rounded-xl p-4 transition-colors hover:border-border-hi">
    <div class="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-border-subtle">
      <div class="flex flex-wrap items-center gap-2">
        <div class="text-xs font-medium text-text-2">AI 宏观分析评论</div>
        <span v-if="data.stale" class="text-xs px-1.5 py-0.5 rounded bg-warn-soft text-warn">历史分析</span>
      </div>
      <div class="flex items-center gap-1.5">
        <button
          class="text-xs px-2.5 py-1 rounded-lg border border-border hover:border-border-hi text-text-2 transition-colors disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
          :disabled="!reportReady"
          :title="reportReady ? '打开完整宏观报告' : (data.report_msg || '本批次暂无全文报告')"
          @click="router.push('/overview/report')"
        >{{ data.stale ? '查看旧版报告' : '查看全文' }}</button>
        <button
          class="text-xs px-2.5 py-1 rounded-lg border border-border hover:border-border-hi text-text-2 transition-colors disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
          :disabled="loading || data.status === 'generating'"
          @click="regenerate"
        >
          {{ data.status === 'generating' ? '生成中…' : '重新分析' }}
        </button>
      </div>
    </div>

    <!-- 状态容器：role=status 向屏幕阅读器通告 generating→ok/error 等状态切换 -->
    <div role="status" aria-live="polite">
      <!-- generating: 若后端带回了上一版，先展示旧评论而不是空白 -->
      <div v-if="data.status === 'generating' && !regenerating" class="text-sm text-text-2 py-3 animate-pulse">
        {{ data.msg || '评论生成中…' }}
      </div>
      <div v-else-if="data.status === 'empty'" class="text-sm text-text-3 py-3">
        {{ data.msg || '暂无评论 — 点击「重新分析」生成（需配置模型）' }}
        <RouterLink
          v-if="data.hint"
          :to="data.hint"
          class="ml-2 inline-block text-xs px-2.5 py-1 rounded-lg border border-border hover:border-border-hi text-text-2 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
        >前往 AI 设置</RouterLink>
      </div>
      <div v-else-if="data.status === 'error'" class="text-sm text-down py-3">
        {{ data.msg || '生成失败' }}
      </div>

      <!-- overall commentary (ok，或 generating 时的上一版)；MdLiteText 渲染 **要点** 加粗结构 -->
      <div v-else-if="data.stale" class="text-sm text-text-2">
        上一版分析与当前数据或配置不一致。{{ regenerating ? '新版正在生成。' : '点击「重新分析」生成本期解读。' }}
      </div>
      <div v-else class="text-sm text-text-2 leading-relaxed"><MdLiteText :text="data.overall" /></div>
    </div>

    <!-- footer: provenance + regenerating/poll hints -->
    <div v-if="(data.status === 'ok' || regenerating) && data.provenance" class="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-text-3" :title="data.provenance.template_hash ? `tpl ${data.provenance.template_hash}` : undefined">
      <span v-if="data.provenance.model">{{ data.provenance.model }}</span>
      <span v-if="data.provenance.generated_at">· {{ data.provenance.generated_at }}</span>
      <span v-if="data.provenance.data_as_of?.macro_score">· 基准月 {{ data.provenance.data_as_of.macro_score }}</span>
      <span v-if="data.provenance.profile">· {{ data.provenance.profile }}</span>
      <span v-if="regenerating && !data.stale" class="text-accent animate-pulse">· 正在重新生成</span>
    </div>
    <div v-if="pollNote" role="status" aria-live="polite" class="mt-2 text-[11px] text-text-4">{{ pollNote }}</div>
  </div>
</template>
