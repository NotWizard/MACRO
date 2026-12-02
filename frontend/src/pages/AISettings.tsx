import { useState, useRef, type FormEvent } from 'react'
import { api } from '@/api/client'
import type {
  AiProfile,
  AiProfileList,
  AiTestResult,
  AiTemplatesOut,
  CommentaryHistoryItem,
} from '@/api/types'
import { useLoad } from '@/react/state'
import { Choices } from '@/coss/choices'
import { Button } from '@/coss/ui/button'
import { Dialog, DialogPopup, DialogHeader, DialogTitle, DialogDescription } from '@/coss/ui/dialog'
import { Field, FieldLabel, FieldDescription } from '@/coss/ui/field'
import { Input } from '@/coss/ui/input'

const providers = {
  custom: ['自定义', ''],
  dashscope: ['通义 DashScope', 'https://dashscope.aliyuncs.com/compatible-mode/v1'],
  deepseek: ['DeepSeek', 'https://api.deepseek.com'],
  openrouter: ['OpenRouter', 'https://openrouter.ai/api/v1'],
}
const sections = { profiles: '模型配置', templates: '提示词模板', history: '生成历史' }
const names: Record<string, string> = {
  system: '系统提示',
  merrill: '美林时钟',
  credit: '信用周期',
  inventory: '库存周期',
  debt: '债务周期',
  real_estate: '房地产',
  fiscal_external: '财政与外需',
  overall: '首页总评',
  report: '宏观深度报告',
}
const choices = (obj: Record<string, string>) =>
  Object.entries(obj).map(([value, label]) => ({ value, label }))
const message = (e: unknown) => (e instanceof Error ? e.message : '操作未完成，请重试')
const panel = 'rounded-xl border border-border bg-card p-4 sm:p-5 space-y-4'
function Status({ error, retry }: { error: string; retry?: () => void }) {
  return (
    <div role="alert" className="text-sm text-down">
      {error} {retry && <Button onClick={retry}>重试</Button>}
    </div>
  )
}
function ProfileEditor({
  profile,
  close,
  trigger,
  updated,
}: {
  profile: AiProfile | null
  close: () => void
  trigger: HTMLElement | null
  updated: () => Promise<void>
}) {
  const [name, setName] = useState(profile?.name ?? ''),
    [preset, setPreset] = useState<AiProfile['preset']>(profile?.preset ?? 'custom'),
    [base, setBase] = useState(profile?.base_url ?? '')
  const [model, setModel] = useState(profile?.model ?? ''),
    [temperature, setTemperature] = useState(profile ? String(profile.temperature ?? '') : '0.3')
  const [endpoint, setEndpoint] = useState<AiProfile['endpoint']>(profile?.endpoint ?? 'chat_completions'),
    [key, setKey] = useState('')
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const nameInput = useRef<HTMLInputElement>(null),
    providerInput = useRef<HTMLSelectElement>(null)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    const body = {
      preset,
      base_url: base.trim(),
      model: model.trim(),
      temperature: temperature === '' ? null : Number(temperature),
      endpoint,
      ...(key ? { api_key: key } : {}),
    }
    try {
      if (profile) await api.updateAiProfile(name, body)
      else await api.createAiProfile({ ...body, name })
      setKey('')
      close()
      void updated()
    } catch (e) {
      setError(message(e))
      setBusy(false)
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close()
      }}
    >
      <DialogPopup
        showCloseButton={false}
        initialFocus={profile ? providerInput : nameInput}
        finalFocus={() => (trigger?.isConnected ? trigger : document.getElementById('add-profile'))}
      >
        <DialogHeader>
          <DialogTitle>{profile ? '编辑 AI 配置' : '新增 AI 配置'}</DialogTitle>
          <DialogDescription>密钥存入本机钥匙串，不在页面回显。</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3 px-5 pb-5">
          <Field>
            <FieldLabel>名称</FieldLabel>
            <Input
              ref={nameInput}
              required
              pattern="[A-Za-z0-9_\x2D]{1,40}"
              maxLength={40}
              readOnly={!!profile}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <FieldDescription>1–40 位字母、数字、下划线或连字符。</FieldDescription>
          </Field>
          <label className="grid gap-1 text-sm">
            Provider
            <select
              ref={providerInput}
              value={preset}
              onChange={(e) => {
                const p = e.target.value as typeof preset
                setPreset(p)
                if (p !== 'custom') setBase(providers[p][1])
              }}
            >
              {Object.entries(providers).map(([k, v]) => (
                <option value={k} key={k}>
                  {v[0]}
                </option>
              ))}
            </select>
          </label>
          <Field>
            <FieldLabel>Base URL</FieldLabel>
            <Input
              required
              type="url"
              readOnly={preset !== 'custom'}
              value={base}
              onChange={(e) => setBase(e.target.value)}
            />
          </Field>
          <fieldset>
            <legend className="mb-1 text-sm">端点方言</legend>
            <Choices
              label="端点方言"
              options={[
                { value: 'chat_completions', label: 'Chat Completions' },
                { value: 'responses', label: 'Responses' },
              ]}
              value={endpoint}
              change={(v) => setEndpoint(v as typeof endpoint)}
            />
          </fieldset>
          <Field>
            <FieldLabel>模型</FieldLabel>
            <Input required value={model} onChange={(e) => setModel(e.target.value)} />
          </Field>
          <Field>
            <FieldLabel>Temperature（0–2）</FieldLabel>
            <Input
              type="number"
              min="0"
              max="2"
              step="any"
              value={temperature}
              onChange={(e) => setTemperature(e.target.value)}
              placeholder="留空则不发送此参数"
            />
          </Field>
          <Field>
            <FieldLabel>API Key</FieldLabel>
            <Input
              type="password"
              autoComplete="new-password"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder={profile ? '留空保留原密钥' : '可选'}
            />
          </Field>
          {error && <Status error={error} />}
          <div className="flex justify-end gap-2">
            <Button disabled={busy} onClick={close}>
              取消
            </Button>
            <Button variant="default" type="submit" disabled={busy}>
              {busy ? '保存中…' : profile ? '保存' : '创建'}
            </Button>
          </div>
        </form>
      </DialogPopup>
    </Dialog>
  )
}
function Profiles() {
  const list = useLoad((s) => api.getAiProfiles({ signal: s, ttlMs: 0 }))
  const [overlay, setOverlay] = useState<AiProfileList | null>(null),
    data = overlay ?? list.data
  const [editor, setEditor] = useState<{ profile: AiProfile | null; trigger: HTMLElement } | null>(null),
    [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [results, setResults] = useState<Record<string, AiTestResult>>({})
  const update = async () => {
    try {
      setOverlay(await api.getAiProfiles({ ttlMs: 0 }))
      setError('')
    } catch (e) {
      setError('配置已更改，但列表未能更新：' + message(e))
    }
  }
  async function act(id: string, fn: () => Promise<void>) {
    if (busy) return
    setBusy(id)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy('')
    }
  }
  return (
    <section className={panel} aria-label="模型配置">
      <div className="flex items-center justify-between">
        <h2 className="font-editorial text-lg">模型配置</h2>
        <Button id="add-profile" onClick={(e) => setEditor({ profile: null, trigger: e.currentTarget })}>
          ＋ 新增
        </Button>
      </div>
      {(error || list.error) && (
        <Status
          error={error || list.error!}
          retry={() => {
            setError('')
            setOverlay(null)
            void list.retry()
          }}
        />
      )}
      {!data && list.loading && <p role="status">读取配置中…</p>}
      {data && !data.profiles.length && (
        <p className="text-sm text-text-3">暂无配置。可以新增模型，或使用本机环境变量。</p>
      )}
      {data?.profiles.map((p) => (
        <article key={p.name} className="border-t border-border pt-3 space-y-2">
          <div className="flex items-center flex-wrap gap-2">
            <strong>{p.name}</strong>
            {data.active_profile === p.name && <span className="text-accent text-xs">当前默认</span>}
            {p.source === 'env' && <small>环境变量 · 只读</small>}
            <small className="ml-auto">{p.has_key ? '密钥已存' : '无密钥'}</small>
          </div>
          <p className="text-xs text-text-3 break-all">
            {p.preset} · {p.endpoint} · {p.model}
          </p>
          <div className="flex items-center gap-2 flex-wrap">
            {confirm === p.name ? (
              <>
                <span className="text-sm">删除「{p.name}」及其密钥？</span>
                <Button
                  disabled={!!busy}
                  onClick={() =>
                    act(p.name, async () => {
                      await api.deleteAiProfile(p.name)
                      setConfirm('')
                      await update()
                    })
                  }
                >
                  确认删除
                </Button>
                <Button onClick={() => setConfirm('')}>取消</Button>
              </>
            ) : (
              <>
                <Button
                  disabled={!!busy}
                  onClick={() =>
                    act('test:' + p.name, async () => {
                      const r = await api.testAiProfile(p.name)
                      setResults((old) => ({ ...old, [p.name]: r }))
                    })
                  }
                >
                  {busy === 'test:' + p.name ? '测试中…' : '测试连接'}
                </Button>
                {p.source === 'user' && (
                  <>
                    <Button onClick={(e) => setEditor({ profile: p, trigger: e.currentTarget })}>编辑</Button>
                    <Button onClick={() => setConfirm(p.name)}>删除</Button>
                  </>
                )}
                {data.active_profile !== p.name && (
                  <Button
                    disabled={!!busy}
                    onClick={() => act(p.name, async () => setOverlay(await api.setAiActive(p.name)))}
                  >
                    设为默认
                  </Button>
                )}
                {results[p.name] && (
                  <span role="status" className="text-xs">
                    {results[p.name].ok
                      ? '连接成功 · ' + results[p.name].latency_ms + 'ms'
                      : results[p.name].error}
                  </span>
                )}
              </>
            )}
          </div>
        </article>
      ))}
      {editor && <ProfileEditor {...editor} close={() => setEditor(null)} updated={update} />}
    </section>
  )
}
function TemplateEditor({ initial }: { initial: AiTemplatesOut }) {
  const [selected, select] = useState('system'),
    [saved, setSaved] = useState(initial.overrides),
    [draft, setDraft] = useState(initial.overrides),
    [hash, setHash] = useState(initial.template_hash)
  const [busy, setBusy] = useState(false),
    [msg, setMsg] = useState('')
  const keys = Object.keys({ ...names, ...initial.defaults }),
    dirty = keys.some((k) => (draft[k] ?? '') !== (saved[k] ?? ''))
  const edit = (v: string) => {
    setDraft((old) => ({ ...old, [selected]: v }))
    setMsg('')
  }
  async function save() {
    if (!dirty || busy) return
    setBusy(true)
    try {
      const r = await api.saveAiTemplates(draft)
      setSaved(r.overrides)
      setDraft(r.overrides)
      setHash(r.template_hash)
      setMsg('已保存，重新生成评论后生效。')
    } catch (e) {
      setMsg(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className={panel}>
      <div className="flex justify-between items-baseline">
        <h2 className="font-editorial text-lg">提示词模板</h2>
        <small>版本 {hash.slice(0, 8)}</small>
      </div>
      <div className="grid gap-4 md:grid-cols-[10rem_minmax(0,1fr)]">
        <nav aria-label="选择模板" className="flex flex-wrap md:flex-col gap-1">
          {keys.map((k) => (
            <Button
              key={k}
              aria-pressed={selected === k}
              data-selected={selected === k || undefined}
              onClick={() => select(k)}
            >
              {names[k] ?? k}
              {draft[k]?.trim() && draft[k] !== initial.defaults[k] ? ' · 自定义' : ''}
            </Button>
          ))}
        </nav>
        <div className="min-w-0 space-y-2">
          <label htmlFor="template">{names[selected] ?? selected}</label>
          <textarea
            id="template"
            disabled={busy}
            rows={selected === 'report' ? 18 : 12}
            className="block w-full"
            value={draft[selected] ?? ''}
            placeholder={initial.defaults[selected]}
            onChange={(e) => edit(e.target.value)}
          />
          <p className="text-xs text-text-3">
            留空即跟随系统默认；修改并保存的文本会固定为自定义版本。算力解读由本地 Agent 单独发布。
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={busy || !!draft[selected]}
              onClick={() => edit(initial.defaults[selected] ?? '')}
            >
              基于当前默认版编辑
            </Button>
            <Button disabled={busy || !draft[selected]} onClick={() => edit('')}>
              跟随系统默认
            </Button>
            <Button variant="default" disabled={busy || !dirty} onClick={save}>
              保存全部
            </Button>
          </div>
          <p role="status" className="text-xs">
            {msg || (dirty ? '有未保存改动' : '')}
          </p>
        </div>
      </div>
    </section>
  )
}
function Templates() {
  const r = useLoad((s) => api.getAiTemplates({ signal: s, ttlMs: 0 }))
  return r.error ? (
    <Status error={r.error} retry={r.retry} />
  ) : r.data ? (
    <TemplateEditor initial={r.data} />
  ) : (
    <p role="status">读取模板中…</p>
  )
}
function BatchDetail({ ts }: { ts: string }) {
  const r = useLoad((s) => api.getCommentaryBatch(ts, { signal: s }), [ts])
  return r.error ? (
    <Status error={r.error} retry={r.retry} />
  ) : r.data ? (
    <div className="space-y-3 text-sm py-3">
      {Object.entries({
        overall: r.data.overall,
        ...r.data.sections,
        ...(r.data.report ? { report: r.data.report } : {}),
      }).map(([k, v]) => (
        <div key={k}>
          <strong>{names[k] ?? k}</strong>
          <p className="whitespace-pre-line">{v}</p>
        </div>
      ))}
    </div>
  ) : (
    <p role="status">读取历史批次…</p>
  )
}
function Batch({ b }: { b: CommentaryHistoryItem }) {
  const [visited, setVisited] = useState(false)
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open) setVisited(true)
      }}
    >
      <summary>
        {[
          b.generated_at,
          b.model,
          b.profile,
          b.template_hash ? 'tpl ' + b.template_hash.slice(0, 8) : '',
          b.status,
          b.report_available ? '全文' : '',
          b.stale ? '已过期' : '',
        ]
          .filter(Boolean)
          .join(' · ')}
      </summary>
      {visited && <BatchDetail ts={b.generated_at} />}
    </details>
  )
}
function History() {
  const r = useLoad((s) => api.getCommentaryHistory({ signal: s, ttlMs: 0 }))
  return (
    <section className={panel}>
      <h2 className="font-editorial text-lg">生成历史</h2>
      {r.error ? (
        <Status error={r.error} retry={r.retry} />
      ) : r.loading ? (
        <p role="status">读取中…</p>
      ) : r.data?.items.length ? (
        r.data.items.map((b) => <Batch key={b.generated_at} b={b} />)
      ) : (
        <p>暂无生成记录</p>
      )}
    </section>
  )
}
export default function AISettings() {
  const [tab, setTab] = useState('profiles'),
    [visited, setVisited] = useState(new Set(['profiles']))
  return (
    <div className="settings-page p-4 sm:p-6 max-w-[1640px] mx-auto space-y-5">
      <header>
        <h1 className="font-editorial text-2xl font-bold">AI 设置</h1>
        <p className="text-sm text-text-3">配置宏观评论使用的模型与提示词，查看历史报告。</p>
      </header>
      <Choices
        label="AI 设置分区"
        value={tab}
        options={choices(sections)}
        change={(v) => {
          setTab(v)
          setVisited((old) => new Set([...old, v]))
        }}
      />
      {Object.entries({ profiles: Profiles, templates: Templates, history: History }).map(
        ([k, Panel]) =>
          visited.has(k) && (
            <div key={k} hidden={tab !== k}>
              <Panel />
            </div>
          ),
      )}
    </div>
  )
}
