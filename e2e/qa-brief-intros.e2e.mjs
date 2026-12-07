/**
 * QA: brief introductions (section 11). QAC<rand> students; PDFs and xlsx fetched from the signed-in page.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import ExcelJS from 'exceljs'
import { assert, click, launch, open, seeText, signIn, step, summary } from './lib/harness.mjs'

const DB = process.env.E2E_DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
const sql = q => execFileSync('psql', [DB, '-X', '-A', '-t', '-q', '-c', q], { encoding: 'utf8' }).trim()
const pause = ms => new Promise(r => setTimeout(r, ms))
const OUT = '/tmp/qac/out'
const R = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)]).join('')
const SUR = `QACBI${R}`
const STAFF = sql(`select id from public.profiles where surname = 'Staff' and first_name = 'Sam'`)
const clean = () => { sql(`delete from public.students where surname like 'QACBI%'`) }
clean()
const stu = (f, code, assigned) => sql(`insert into public.students (first_name, surname, student_code, assigned_to) values ('${f}','${SUR}','${code}',${assigned ? `'${assigned}'` : 'null'}) returning id`).split('\n')[0]
const A = stu('Alice', `QB${R}1`, STAFF), B = stu('Bob', `QB${R}2`, STAFF), C = stu('Carl', `QB${R}3`, null), D = stu('Dina', `QB${R}4`, null), E = stu('Eve', `QB${R}5`, STAFF)
const intro = (id, remarks, subjects = 'Maths') => sql(`insert into public.student_brief_intro (student_id, remarks, subjects, hobbies, assigned_to) values ('${id}', $q$${remarks}$q$, '${subjects}', 'Chess', null)`)
const ZH = '<p>这位同学热爱数学和物理，性格开朗，乐于助人。</p>'
const EN = '<p>Keen mathematician who plays the violin.</p>'
intro(B, `${ZH}${EN}<p>混合 mixed paragraph 中英文 together.</p>`)
const LONG = Array.from({ length: 70 }, (_, i) => `<p>Paragraph ${i + 1}: ${'lorem ipsum dolor sit amet consectetur '.repeat(6)}</p>`).join('')
intro(D, LONG)
intro(E, ZH)
sql(`insert into public.students (first_name, surname, student_code) select 'Fill' || g, '${SUR}F', 'QF${R}' || g from generate_series(1,60) g`)

const browser = await launch()
try {
  const { page } = await signIn(browser, 'manager@aa.test')
  await page.emulateTimezone('Asia/Hong_Kong')
  page.on('dialog', d => d.accept('https://example.com/qac-link'))
  await open(page, '/students')

  const fetchFile = async (url, body, name) => {
    const b64 = await page.evaluate(async (u, b) => {
      const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })
      if (!r.ok) return 'ERR' + r.status + (await r.text())
      const buf = new Uint8Array(await r.arrayBuffer()); let s = ''; for (const c of buf) s += String.fromCharCode(c)
      return btoa(s)
    }, url, body)
    assert(!b64.startsWith('ERR'), b64.slice(0, 200))
    fs.writeFileSync(`${OUT}/${name}`, Buffer.from(b64, 'base64')); return `${OUT}/${name}`
  }
  const pdf = async (ids, name) => { const f = await fetchFile('/api/students/brief-intro/export/pdf', { ids }, name); return { f, layout: execFileSync('/opt/homebrew/bin/pdftotext', ['-layout', f, '-'], { encoding: 'utf8' }), raw: execFileSync('/opt/homebrew/bin/pdftotext', [f, '-'], { encoding: 'utf8' }) } }
  const xlsx = async (ids, name) => {
    const f = await fetchFile('/api/students/brief-intro/export/xlsx', { ids }, name)
    const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(f)
    const ws = wb.worksheets[0]; const head = ws.getRow(1).values.slice(1); const rows = []
    ws.eachRow((row, i) => { if (i > 1) { const o = {}; head.forEach((h, j) => { const v = row.getCell(j + 1).value; o[h] = v && typeof v === 'object' && v.richText ? v.richText.map(t => t.text).join('') : v }); rows.push(o) } })
    return rows
  }

  await step(page, '11.1 write with rich text (bold, list, link, image), edit, approve', async () => {
    await open(page, `/students/${A}?add=brief-intro`)
    await page.waitForSelector('[role=dialog] .tiptap, [role=dialog] [contenteditable=true]'); await pause(800)
    const ed = '[role=dialog] [contenteditable=true]'
    await page.click(ed); await pause(300)
    await page.click('[role=dialog] button[title=\"Bold\"]'); await pause(350); await page.keyboard.type('BoldWordQAC '); await page.click('[role=dialog] button[title=\"Bold\"]'); await pause(350)
    await page.keyboard.type('plain then link '); 
    await page.keyboard.down('Shift'); for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft'); await page.keyboard.up('Shift')
    await page.click('[role=dialog] button[title=\"Add link\"]'); await pause(350); await pause(300)
    await page.keyboard.press('End'); await page.keyboard.press('Enter')
    await page.click('[role=dialog] button[title=\"Bullet list\"]'); await pause(350); await page.keyboard.type('ItemOneQAC'); await page.keyboard.press('Enter'); await page.keyboard.type('ItemTwoQAC')
    const file = await page.$('[role=dialog] input[type="file"]'); await file.uploadFile('/tmp/qac/red.png')
    await page.waitForFunction(() => document.querySelector('[role=dialog] [contenteditable=true] img'), { timeout: 20000 })
    await page.evaluate(() => { document.querySelector('[role=dialog] textarea[name=subjects]').scrollIntoView() })
    await page.click('[role=dialog] button[role=switch]')
    await click(page, 'Add Introduction', '[role=dialog]')
    await page.waitForFunction(() => !document.querySelector('[role=dialog]'), { timeout: 20000 })
    const row = sql(`select is_approved || '|' || remarks from public.student_brief_intro where student_id = '${A}'`)
    assert(/^true\|/.test(row), 'not approved: ' + row.slice(0, 60))
    for (const needle of ['<strong>BoldWordQAC', '<ul>', 'ItemTwoQAC', 'href="https://example.com/qac-link"', '<img']) assert(row.includes(needle), `missing ${needle} in ${row}`)
    // edit
    await open(page, `/students/${A}`); await seeText(page, 'Approved')
    await click(page, 'Edit', 'main'); await page.waitForSelector('[role=dialog] [contenteditable=true]'); await pause(600)
    await page.click('[role=dialog] [contenteditable=true]'); await page.keyboard.down('Control'); await page.keyboard.press('End'); await page.keyboard.up('Control'); await page.keyboard.type(' EditedQAC')
    await click(page, 'Save Changes', '[role=dialog]'); await page.waitForFunction(() => !document.querySelector('[role=dialog]'), { timeout: 20000 })
    assert(sql(`select remarks like '%EditedQAC%' from public.student_brief_intro where student_id='${A}'`) === 't', 'edit not saved')
    await open(page, `/students/${A}`); await seeText(page, 'Approved'); await seeText(page, 'BoldWordQAC')
    const t = await page.evaluate(() => ({ li: document.querySelectorAll('main li').length, a: !!document.querySelector('main a[href="https://example.com/qac-link"]'), img: document.querySelectorAll('main img').length }))
    console.log('   rendered on page:', JSON.stringify(t))
    assert(t.li >= 2 && t.a && t.img >= 1, JSON.stringify(t))
  })

  await step(page, '11.2 Chinese-only, English-only and mixed paragraphs present in PDF', async () => {
    const z = await pdf([B], 'bi-b.pdf')
    assert(z.raw.replace(/\s+/g, '').includes('这位同学热爱数学和物理'), 'Chinese paragraph missing')
    assert(z.raw.includes('Keen mathematician who plays the violin'), 'English missing')
    assert(z.raw.replace(/\s+/g, ' ').includes('mixed paragraph') && z.raw.replace(/\s+/g, '').includes('混合'), 'mixed missing')
    const a = await pdf([A], 'bi-a.pdf')
    assert(a.raw.includes('BoldWordQAC') && a.raw.includes('ItemOneQAC'), 'UI-written intro text missing from PDF')
  })

  await step(page, '11.3 individual PDF, bulk PDF; students without intro left out', async () => {
    const one = await pdf([B], 'bi-one.pdf'); assert(one.raw.includes(`Bob ${SUR}`) || one.raw.includes(SUR), 'name')
    const bulk = await pdf([A, B, D, E], 'bi-bulk.pdf')
    const pages = (bulk.raw.match(/\f/g) ?? []).length
    for (const n of ['Alice', 'Bob', 'Dina', 'Eve']) assert(bulk.raw.includes(n), `${n} missing`)
    console.log('   bulk pages:', pages)
    const withC = await pdf([A, B, C], 'bi-withC.pdf')
    assert(!withC.raw.includes(`Carl`), 'Carl (no intro) included')
    // none at all -> refusal
    const r = await page.evaluate(async id => { const x = await fetch('/api/students/brief-intro/export/pdf', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [id] }) }); return [x.status, await x.text()] }, C)
    console.log('   no-intro only ->', r[0], r[1].slice(0, 120))
    assert(r[0] === 400, 'expected 400')
    // UI: picker marks and counts
    await open(page, `/students/brief-intros/export?search=${SUR}&ids=${[A, C].join(',')}`)
    await seeText(page, '1 of them has no introduction yet and will be left out, so 1 will be exported.')
    await seeText(page, 'Not written')
  })

  await step(page, '11.4 Excel individual + bulk: Consultant from students.assigned_to; blank only when none', async () => {
    const rows = await xlsx([A, B, D, E], 'bi-bulk.xlsx')
    const by = n => rows.find(r => String(r['Student']).includes(n))
    console.log('   consultants:', rows.map(r => `${r['Student']}=${r['Consultant']}`).join('; '))
    assert(by('Alice')['Consultant'] === 'Sam Staff' && by('Bob')['Consultant'] === 'Sam Staff' && by('Eve')['Consultant'] === 'Sam Staff', 'assigned consultant missing')
    assert(!by('Dina')['Consultant'], 'Dina should be blank')
    const one = await xlsx([E], 'bi-one.xlsx'); assert(one.length === 1 && one[0]['Consultant'] === 'Sam Staff', 'individual')
    // intro.assigned_to differs from student's -> student wins
    sql(`update public.student_brief_intro set assigned_to = (select id from public.profiles where surname='Manager' limit 1) where student_id='${E}'`)
    const again = await xlsx([E], 'bi-one2.xlsx'); assert(again[0]['Consultant'] === 'Sam Staff', `student record should win: ${again[0]['Consultant']}`)
  })

  await step(page, '11.5 export page keeps picked students while paging and filtering', async () => {
    await open(page, `/students/brief-intros/export?search=${SUR}&ids=${[A, B].join(',')}`)
    await seeText(page, '2 students selected')
    const pager = await page.evaluate(() => [...document.querySelectorAll('a')].find(a => a.innerText.trim() === 'Next')?.getAttribute('href') ?? null)
    console.log('   next href:', pager)
    assert(pager && pager.includes(A), 'paging link drops ids')
    await Promise.all([page.waitForFunction(() => location.search.includes('page=2'), { timeout: 20000 }), page.evaluate(() => [...document.querySelectorAll('a')].find(a => a.innerText.trim() === 'Next').click())])
    await seeText(page, '2 students selected')
    // filter: intro nav keeps ids
    await click(page, 'Introduction written', 'nav[aria-label="Introduction"]')
    await page.waitForFunction(() => location.search.includes('intro=yes'), { timeout: 20000 })
    await seeText(page, '2 students selected')
    // search filter
    await open(page, `/students/brief-intros/export?ids=${[A, B].join(',')}`)
    const input = await page.waitForSelector('input[placeholder*="earch"]'); await input.type(SUR)
    await page.waitForFunction(s => location.search.includes(s), { timeout: 20000 }, SUR)
    await seeText(page, '2 students selected')
    assert(new URL(page.url()).searchParams.get('ids') === [A, B].join(','), 'ids lost on search: ' + page.url())
  })

  await step(page, '11.6 very long remarks flow to a second page without overlapping', async () => {
    const d = await pdf([D], 'bi-long.pdf')
    const pages = (d.layout.match(/\f/g) ?? []).length
    console.log('   long intro pages:', pages)
    assert(pages >= 2, 'did not flow')
    for (const n of [1, 35, 70]) assert(d.raw.includes(`Paragraph ${n}:`), `paragraph ${n} missing`)
    // visual check: render pages to png for the report
    execFileSync('/opt/homebrew/bin/pdftoppm', ['-r', '50', '-png', `${OUT}/bi-long.pdf`, `${OUT}/bi-long`])
    // overlap heuristic: bounding boxes of words must not intersect
    const bbox = execFileSync('/opt/homebrew/bin/pdftotext', ['-bbox', `${OUT}/bi-long.pdf`, '-'], { encoding: 'utf8' })
    let overlap = 0, pg = 0, prev = []
    for (const line of bbox.split('\n')) {
      if (line.includes('<page ')) { pg++; prev = []; continue }
      const m = line.match(/xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*)</); if (!m) continue
      const [x0, y0, x1, y1] = m.slice(1, 5).map(Number)
      for (const p of prev.slice(-60)) { const ix = Math.min(x1, p[2]) - Math.max(x0, p[0]), iy = Math.min(y1, p[3]) - Math.max(y0, p[1]); if (ix > 1.5 && iy > 3) overlap++ }
      prev.push([x0, y0, x1, y1])
    }
    console.log('   overlapping word boxes:', overlap)
    assert(overlap === 0, `${overlap} overlapping words`)
  })
} finally {
  clean()
  await browser.close()
}
process.exit(summary() ? 1 : 0)
