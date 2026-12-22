// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { cleanHtml, htmlText } from '../src/engine/html'

describe('formatted text', () => {
  it('drops everything that could run or load', () => {
    for (const bad of ['<img src=x onerror=alert(1)>', '<script>alert(1)</script>', '<svg onload=alert(1)><a xlink:href="javascript:alert(1)">x</a></svg>', '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
      '<a href="javascript:alert(1)">x</a>', '<a href=" java\nscript:alert(1)">x</a>', '<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>', '<div style="background:url(javascript:alert(1))">x</div>',
      '<form action="https://bad.example"><input name=p><button>Sign in</button></form>', '<noscript><p title="</noscript><img src=x onerror=alert(1)>">', '<img src="data:image/svg+xml,<svg onload=alert(1)>">', '<style>*{display:none}</style>', '<!--<img src=x onerror=alert(1)>-->']) {
      const out = cleanHtml(bad)
      expect(out, bad).not.toMatch(/onerror=|onload=|javascript:|<script|<iframe|<svg|<style|<form|<input|url\(|svg\+xml/i)
      expect(cleanHtml(out), bad).toBe(out)
    }
  })
  it("can't cover the rest of the page", () => {
    expect(cleanHtml('<div style="position:fixed;inset:0;z-index:9999;color:red">x</div>')).toBe('<div style="color: red;">x</div>')
    expect(cleanHtml('<img data-img="a1" data-layer="front" style="position:fixed;top:-500px;z-index:999;width:50%">')).toBe('<img style="width: 50%;" data-img="a1" data-layer="front">')
  })
  it('keeps what the editor makes', () => {
    for (const ok of ['Plain &amp; simple', '<b>a</b> <i>b</i> <u>c</u><br>', '<span style="font-family: Georgia, &quot;Times New Roman&quot;, serif;">x</span>', '<ul><li>a</li></ul>', '<font color="#e0b440" size="5">x</font>',
      '<img style="width: 50%; float: left; margin: 0 .6rem .3rem 0;" data-img="imgabc" data-orig="imgdef" data-crop="0.1,0.2,0.5,0.5">', '<img style="position: absolute; left: 12.50%; top: 30px; z-index: -1;" data-img="i" data-layer="behind">', '<div>two</div><div>lines</div>'])
      expect(cleanHtml(ok)).toBe(ok)
  })
  it('gives plain text', () => { expect(htmlText('<b>Bold</b> &amp; <img src=x onerror=alert(1)>plain')).toBe('Bold & plain') })
})
