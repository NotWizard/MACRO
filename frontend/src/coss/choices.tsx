import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { SegmentedControl, SegmentedControlItem } from './ui/segmented-control'

export type Choice = { value: string; label: string }
export type ChoicesProps = { label: string; options: readonly Choice[]; value: string; change: (next: string) => void }

export function Choices({label, options, value, change}: ChoicesProps) {
  return <SegmentedControl aria-label={label} render={<RadioGroup value={value} onValueChange={change} />}>
    {options.map(o => <SegmentedControlItem key={o.value} render={<Radio.Root value={o.value} />}>{o.label}</SegmentedControlItem>)}
  </SegmentedControl>
}

export function SectionLinks({label, options, value, change}: Omit<ChoicesProps,'options'> & {options: (Choice & {href: string})[]}) {
  return <SegmentedControl className="coss-section-links" aria-label={label} render={<nav />}>
    {options.map(o => <SegmentedControlItem key={o.value} render={<a href={o.href} aria-current={value === o.value ? 'page' : undefined}
      onClick={e => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
        e.preventDefault(); change(o.value)
      }} />}>{o.label}</SegmentedControlItem>)}
  </SegmentedControl>
}
