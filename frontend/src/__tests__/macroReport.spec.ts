import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { reportBlocks, ReportText } from '@/pages/macro/ReportText'

describe('macro report reader', () => {
  it('keeps headings, ordered/unordered evidence and multiline paragraphs in reading order', () => {
    expect(reportBlocks('# 总判断\r\n第一行\n第二行\n- 信用\n- 外需\n1. 验证\n\n### 风险')).toEqual([
      { type: 'heading', level: 1, text: '总判断' },
      { type: 'paragraph', text: '第一行 第二行' },
      { type: 'list', ordered: false, items: ['信用', '外需'] },
      { type: 'list', ordered: true, items: ['验证'] },
      { type: 'heading', level: 3, text: '风险' },
    ])
  })
  it('renders only the supported markup; source HTML is literal text', () => {
    const html = renderToStaticMarkup(
      createElement(ReportText, { text: '## 证据\n**环比** 回落 <img src=x onerror=alert(1)>' }),
    )
    expect(html).toContain('<h2')
    expect(html).toMatch(/<strong[^>]*>环比<\/strong>/)
    expect(html).toContain('&lt;img')
    expect(html).not.toContain('<img')
  })
})
