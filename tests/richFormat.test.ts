import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { buildRegistry } from '../src/engine/loader'
import { RichCtx, RichDoc } from '../src/ui/RichText'

const reg = buildRegistry()
const html = (text: string) => renderToStaticMarkup(createElement(RichCtx.Provider, { value: { reg } }, createElement(RichDoc, { text })))

describe('formatting in descriptions', () => {
  it('styles, colours, sizes, spoilers and tooltips inside them', () => {
    const h = html('[i]a[/i] [u]b[/u] [strike]c[/strike] [color=#d9534f]d[/color] [big]e[/big] [spoiler]f[/spoiler] [i][c]Prone[/c][/i]')
    expect(h).toContain('<em>a</em>')
    expect(h).toContain('<u>b</u>')
    expect(h).toContain('<s>c</s>')
    expect(h).toContain('color:#d9534f')
    expect(h).toContain('rich-big')
    expect(h).toMatch(/rich-spoiler[^>]*>f</)
    expect(h).toMatch(/<em><span class="kw /)
  })
  it('only web links, and no styles that could do anything else', () => {
    expect(html('[link=https://example.com]x[/link]')).toContain('href="https://example.com"')
    expect(html('[link=javascript:alert(1)]x[/link]')).not.toContain('href')
    expect(html('[color=red;background:url(x)]x[/color]')).not.toContain('background')
  })
  it('a line across, headings and numbered lists', () => {
    const h = html('One\n---\n### Head\n1. first\n2. second')
    expect(h).toContain('<hr class="rich-line"/>')
    expect(h).toContain('<h4 class="rich-head">Head</h4>')
    expect(h).toMatch(/rich-num" data-n="2">second/)
  })
})
