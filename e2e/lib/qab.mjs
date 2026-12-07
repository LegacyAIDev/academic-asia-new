/** Shared helpers for the qa-*.e2e.mjs suites. */
import { execFileSync } from 'node:child_process'
export const DB = process.env.E2E_DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
export const sql = query => execFileSync('psql', [DB, '-X', '-A', '-t', '-q', '-c', query], { encoding: 'utf8' }).trim()
export const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
export const DIALOG = '[role="dialog"]'
export const rnd = () => Math.random().toString(36).slice(2, 7).toUpperCase()

/** Polls until fn returns truthy (sync or async), else throws. */
export async function until(fn, what, ms = 20000) {
  const end = Date.now() + ms
  for (;;) {
    const v = await fn()
    if (v) return v
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`)
    await pause(250)
  }
}

/** Opens a Radix Select by trigger selector and picks the nth option (0-based); returns its label. */
export async function pickNth(page, trigger, n = 0) {
  await page.click(trigger)
  await page.waitForSelector('[role="listbox"] [role="option"]')
  const label = await page.evaluate(i => {
    const opts = [...document.querySelectorAll('[role="listbox"] [role="option"]')]
    const o = opts[i]
    o.scrollIntoView({ block: 'center' })
    return o.innerText.trim()
  }, n)
  const opts = await page.$$('[role="listbox"] [role="option"]')
  await opts[n].click()
  await page.waitForFunction(() => !document.querySelector('[role="listbox"]'))
  await pause(250)
  return label
}

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'

/** Writes small fixtures (pdf, png, txt, 10 MB+ pdf, .eml with attachment) to a temp dir of our own. */
export function makeFixtures(tag = 'qab') {
  const dir = path.join(os.tmpdir(), `${tag}-fixtures`)
  fs.mkdirSync(dir, { recursive: true })
  const crcTable = [...Array(256)].map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
  const crc = buf => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]) }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(1, 0); ihdr.writeUInt32BE(1, 4); ihdr[8] = 8; ihdr[9] = 2
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.from([0, 255, 0, 0]))), chunk('IEND', Buffer.alloc(0))])
  fs.writeFileSync(path.join(dir, 'qab-image.png'), png)
  fs.writeFileSync(path.join(dir, 'qab-notes.txt'), 'not allowed')
  const pdf = fs.readFileSync('/tmp/aa-localdb/fixtures/english-v1.pdf')
  fs.writeFileSync(path.join(dir, 'qab-doc.pdf'), pdf)
  fs.writeFileSync(path.join(dir, 'qab-big.pdf'), Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(10 * 1024 * 1024 + 4096, 48)]))
  return dir
}

export function writeEml(dir, { subject, messageId }) {
  const pdf = fs.readFileSync('/tmp/aa-localdb/fixtures/english-v1.pdf').toString('base64').replace(/(.{76})/g, '$1\n')
  const eml = `From: Mrs QAB <qab.parent@example.com>
To: office@academicasia.test
Subject: ${subject}
Date: Mon, 01 Dec 2026 10:00:00 +0800
Message-ID: <${messageId}@mail.example.com>
MIME-Version: 1.0
Content-Type: multipart/mixed; boundary="BND"

--BND
Content-Type: text/html; charset=utf-8

<p>Please <b>confirm</b> the offer.</p><script>alert(1)</script><img src="https://tracker.example.com/p.gif">
--BND
Content-Type: application/pdf; name="report.pdf"
Content-Disposition: attachment; filename="report.pdf"
Content-Transfer-Encoding: base64

${pdf}
--BND--
`.replace(/\n/g, '\r\n')
  const file = path.join(dir, 'qab-offer.eml')
  fs.writeFileSync(file, eml)
  return file
}

/** Opens the Select next to a visible label text inside `scope` (default dialog) and picks an option by text. */
export async function chooseNear(page, labelText, optionText, scope = '[role="dialog"]') {
  const handle = await page.waitForFunction((s, t) => {
    const root = document.querySelector(s) ?? document
    const own = el => [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').replace(/\s+/g, ' ').trim().replace(/ \*$/, '')
    const label = [...root.querySelectorAll('label, p, span, div')].find(el => own(el) === t)
    let node = label
    while (node && node !== root) { const b = node.querySelector?.('button[role="combobox"]'); if (b) return b; node = node.parentElement }
    return null
  }, { polling: 100 }, scope, labelText)
  await handle.asElement().evaluate(el => el.scrollIntoView({ block: 'center' }))
  await handle.asElement().click()
  await page.waitForSelector('[role="listbox"]')
  const opt = await page.waitForFunction(t => { const os = [...document.querySelectorAll('[role="listbox"] [role="option"]')]; return typeof t === 'number' ? os[t] ?? null : os.find(o => o.innerText.replace(/\s+/g, ' ').trim() === t) ?? null }, { polling: 100 }, optionText)
  const picked = await opt.asElement().evaluate(o => o.innerText.trim())
  await opt.asElement().click()
  await page.waitForFunction(() => !document.querySelector('[role="listbox"]'))
  await pause(250)
  return picked
}

/** Types at the END of an existing value (a plain type() starts at the caret, which is at the start). */
export async function typeAtEnd(page, selector, text) {
  await page.$eval(selector, el => { el.focus(); el.setSelectionRange(el.value.length, el.value.length) })
  await page.keyboard.type(text)
}

/** Picks a day in a calendar popover; works for pickers with or without month/year dropdowns (current month needs none). */
export async function pickDay(page, trigger, iso) {
  const POP = '[data-slot="popover-content"]'
  const [y, m, d] = iso.split('-').map(Number)
  await page.click(trigger)
  await page.waitForSelector(`${POP} button[data-day]`)
  if (await page.$(`${POP} select`)) {
    await page.$$eval(`${POP} select`, (selects, yy, mm) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set
      for (const s of selects) { const isYear = [...s.options].some(o => o.value === String(yy)); setter.call(s, isYear ? String(yy) : String(mm - 1)); s.dispatchEvent(new Event('change', { bubbles: true })) }
    }, y, m)
  }
  const label = await page.evaluate((yy, mm, dd) => new Date(yy, mm - 1, dd).toLocaleDateString(), y, m, d)
  const btn = await page.waitForSelector(`${POP} button[data-day="${label}"]`)
  await btn.click()
  await page.waitForFunction(sel => !document.querySelector(sel), { polling: 100 }, POP)
}
