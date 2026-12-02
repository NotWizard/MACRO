import { useId, useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import { useFilters } from './state'
import { HistoryRange } from '@/coss/history-range'
import { Popover, PopoverTrigger, PopoverPopup, PopoverTitle, PopoverDescription } from '@/coss/ui/popover'
import { Tooltip, TooltipTrigger, TooltipPopup } from '@/coss/ui/tooltip'

export function HistoryRangeControl() {
  const f = useFilters()
  return (
    <HistoryRange
      preset={f.preset}
      start={f.start?.slice(0, 7) ?? ''}
      end={f.end?.slice(0, 7) ?? ''}
      onPreset={f.applyPreset}
      onRange={f.setCustomRange}
    />
  )
}
// Hover tips are not discoverable on a touchscreen. Use the same tappable
// explanation as a long formula on touch-capable devices (including hybrids).
const touch = typeof window === 'undefined' ? null : window.matchMedia('(any-pointer: coarse)')
const subscribeTouch = (fn: () => void) => {
  touch?.addEventListener('change', fn)
  return () => touch?.removeEventListener('change', fn)
}
export function Tip({ text, label = '指标说明' }: { text: string; label?: string }) {
  const descriptionId = useId()
  const touchInput = useSyncExternalStore(
    subscribeTouch,
    () => touch?.matches ?? false,
    () => false,
  )
  const props = { 'aria-label': label, className: 'macro-tip', type: 'button' as const, children: 'ⓘ' }
  return !touchInput && text.length <= 44 && !text.includes('\n') ? (
    <Tooltip>
      <TooltipTrigger {...props} aria-describedby={descriptionId} />
      <TooltipPopup id={descriptionId} role="tooltip">{text}</TooltipPopup>
    </Tooltip>
  ) : (
    <Popover>
      <PopoverTrigger {...props} />
      <PopoverPopup>
        <PopoverTitle>{label}</PopoverTitle>
        <PopoverDescription className="whitespace-pre-line mt-2">{text}</PopoverDescription>
      </PopoverPopup>
    </Popover>
  )
}
export interface TileDelta {
  text: string
  dir?: 'up' | 'down' | 'flat'
}
export function metricValue(value: number | null | undefined, digits: number) {
  return value != null && Number.isFinite(value) ? value.toFixed(digits) : '—'
}
export function MetricTile({
  label,
  value,
  digits = 1,
  suffix,
  period,
  tip,
  accent,
  deltas,
  to,
}: {
  label: string
  value: number | null | undefined
  suffix?: string
  period?: string | null
  tip?: string
  accent?: boolean
  deltas?: TileDelta[]
  digits?: number
  to?: string
}) {
  const figure = (
    <>
      <strong
        className={'text-[26px] font-extrabold tnum leading-tight ' + (accent ? 'text-accent' : 'text-text')}
      >
        {metricValue(value, digits)}
      </strong>
      {suffix && <span className="ml-1 text-[13px] text-text-3">{suffix}</span>}
    </>
  )
  return (
    <div className="card-elevated min-w-0 bg-card border border-border rounded-xl px-4 pt-3.5 pb-3">
      <div className="flex items-start justify-between gap-1 text-[11px] font-medium text-text-3">
        <span>
          {label}
          {tip && <Tip text={tip} label={label + '说明'} />}
        </span>
        {to && <span aria-hidden>→</span>}
      </div>
      <div className="mt-1.5">
        {to ? (
          <Link aria-label={'查看' + label + '详情'} to={to}>
            {figure}
          </Link>
        ) : (
          figure
        )}
      </div>
      {period && <div className="mt-1 text-[11px] tnum text-text-3">{period}</div>}
      {!!deltas?.length && (
        <div className="mt-1.5 flex flex-wrap gap-x-2.5 text-xs tnum">
          {deltas.map((d, i) => (
            <span
              key={i}
              className={d.dir === 'up' ? 'text-up' : d.dir === 'down' ? 'text-down' : 'text-text-4'}
            >
              {d.dir === 'up' ? '▲' : d.dir === 'down' ? '▼' : '·'} {d.text}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
