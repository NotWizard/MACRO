import { Button } from './ui/button'
import { useId, useState } from 'react'
import type { Preset } from '@/stores/filters'
import { Choices } from './choices'
import { Popover, PopoverTrigger, PopoverPopup, PopoverTitle, PopoverDescription } from './ui/popover'

const presets = ['1Y', '3Y', '5Y', '10Y', '20Y', 'ALL'] as const
const options = presets.map((value) => ({ value, label: value === 'ALL' ? '全部' : value }))
export type RangeProps = {
  preset: Preset
  start: string
  end: string
  onPreset: (value: Exclude<Preset, 'CUSTOM'>) => void
  onRange: (start: string | null, end: string | null) => void
}

export function HistoryRange({ preset, start, end, onPreset, onRange }: RangeProps) {
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState(''),
    [to, setTo] = useState('')
  const [attempted, setAttempted] = useState(false)
  const errorId = useId()
  const invalid = !!(from && to && from > to)
  return (
    <div className="coss-history">
      <Choices
        label="历史区间预设"
        options={options}
        value={preset}
        change={(p) => {
          const choice = presets.find((v) => v === p)
          if (choice) onPreset(choice)
        }}
      />
      <Popover
        modal={false}
        open={open}
        onOpenChange={(next) => {
          if (next) {
            setFrom(start)
            setTo(end)
            setAttempted(false)
          }
          setOpen(next)
        }}
      >
        <PopoverTrigger className="coss-action" data-selected={preset === 'CUSTOM' || undefined}>
          {preset === 'CUSTOM' ? (start || '最早') + ' 至 ' + (end || '最新') : '自定义'}
        </PopoverTrigger>
        <PopoverPopup align="start" sideOffset={6}>
          <PopoverTitle>自定义历史区间</PopoverTitle>
          <PopoverDescription>月份含首尾；留空表示不限。</PopoverDescription>
          <form
            className="coss-months"
            noValidate
            onSubmit={(e) => {
              e.preventDefault()
              setAttempted(true)
              if (!invalid) {
                onRange(from || null, to || null)
                setOpen(false)
              }
            }}
          >
            <label>
              开始月份
              <input type="month" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label>
              结束月份
              <input
                type="month"
                value={to}
                aria-invalid={(attempted && invalid) || undefined}
                aria-describedby={attempted && invalid ? errorId : undefined}
                onChange={(e) => setTo(e.target.value)}
              />
            </label>
            {attempted && invalid && (
              <p role="alert" id={errorId}>
                结束月份不能早于开始月份。
              </p>
            )}
            <div className="coss-month-actions">
              <Button
                type="button"
                onClick={() => {
                  onPreset('ALL')
                  setOpen(false)
                }}
              >
                重置为全部
              </Button>
              <Button type="submit" variant="default">
                应用
              </Button>
            </div>
          </form>
        </PopoverPopup>
      </Popover>
    </div>
  )
}
