import { Fragment } from 'react'

export function MdLiteText({ text }: { text: string }) {
  return (
    <>
      {text
        .split('\n')
        .filter(Boolean)
        .map((line, i) => (
          <p className="mb-1.5 last:mb-0" key={i}>
            {line.split(/\*\*([^*]+)\*\*/g).map((part, j) =>
              j % 2 ? (
                <strong className="text-text font-semibold" key={j}>
                  {part}
                </strong>
              ) : (
                <Fragment key={j}>{part}</Fragment>
              ),
            )}
          </p>
        ))}
    </>
  )
}

type Block =
  | { type: 'heading'; level: number; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }

export function reportBlocks(text: string): Block[] {
  const out: Block[] = []
  let paragraph: string[] = []
  let list: { ordered: boolean; items: string[] } | null = null

  const flush = () => {
    if (paragraph.length) {
      out.push({ type: 'paragraph', text: paragraph.join(' ') })
      paragraph = []
    }
    if (list?.items.length) out.push({ type: 'list', ...list })
    list = null
  }

  for (const raw of text.replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trim()
    if (!line) {
      flush()
      continue
    }
    const heading = /^(#{1,4})\s+(.+)$/.exec(line)
    if (heading) {
      flush()
      out.push({ type: 'heading', level: heading[1].length, text: heading[2] })
      continue
    }
    const bullet = /^[-*]\s+(.+)$/.exec(line)
    const numbered = /^\d+[.)]\s+(.+)$/.exec(line)
    if (bullet || numbered) {
      if (paragraph.length) {
        out.push({ type: 'paragraph', text: paragraph.join(' ') })
        paragraph = []
      }
      const ordered = !!numbered
      if (!list || list.ordered !== ordered) {
        if (list?.items.length) out.push({ type: 'list', ...list })
        list = { ordered, items: [] }
      }
      list.items.push((bullet?.[1] ?? numbered?.[1])!)
      continue
    }
    if (list?.items.length) {
      out.push({ type: 'list', ...list })
      list = null
    }
    paragraph.push(line)
  }
  flush()
  return out
}

export function ReportText({ text }: { text: string }) {
  return (
    <div className="text-[15px] leading-8 text-text-2">
      {reportBlocks(text).map((b, i) => {
        if (b.type === 'heading') {
          const Heading = b.level <= 2 ? 'h2' : b.level === 3 ? 'h3' : 'h4'
          return (
            <Heading
              id={`report-${i}`}
              className="mt-7 mb-2 first:mt-0 font-editorial text-lg font-semibold text-text"
              key={i}
            >
              {b.text}
            </Heading>
          )
        }
        if (b.type === 'paragraph')
          return (
            <div className="my-3" key={i}>
              <MdLiteText text={b.text} />
            </div>
          )
        const List = b.ordered ? 'ol' : 'ul'
        return (
          <List className={`my-3 pl-6 space-y-1.5 ${b.ordered ? 'list-decimal' : 'list-disc'}`} key={i}>
            {b.items.map((item, j) => (
              <li key={j}>
                <MdLiteText text={item} />
              </li>
            ))}
          </List>
        )
      })}
    </div>
  )
}
