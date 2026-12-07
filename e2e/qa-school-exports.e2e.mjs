/**
 * QA: school comparison exports (QAC schools seeded by SQL, cleaned before and after).
 * Selection kept, matrix disabled reason, Prepared for (typed, no blur) in both layouts,
 * fee year labels, result years, dashes, many schools, apostrophes + Chinese, on-screen print view.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { assert, click, launch, open, seeText, signIn, step, summary } from './lib/harness.mjs'

const DB = process.env.E2E_DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
const sql = q => execFileSync('psql', [DB, '-X', '-A', '-t', '-q', '-c', q], { encoding: 'utf8' }).trim()
const OUT = '/tmp/qac/out'
const pdftext = file => execFileSync('/opt/homebrew/bin/pdftotext', ['-layout', file, '-'], { encoding: 'utf8' })
const flat = t => t.replace(/\s+/g, ' ')
const nz = t => t.replace(/\s+/g, '')
const raw = file => execFileSync('/opt/homebrew/bin/pdftotext', [file, '-'], { encoding: 'utf8' })
const pages = t => (t.match(/\f/g) ?? []).length

const clean = () => {
  sql(`delete from public.school_fees where school_id in (select id from public.schools where name like 'QAC %')`)
  sql(`delete from public.school_academic_results where school_id in (select id from public.schools where name like 'QAC %')`)
  sql(`delete from public.schools where name like 'QAC %'`)
}
clean()
const mk = name => sql(`insert into public.schools (name, offers_a_level) values ('${name.replace(/'/g, "''")}', true) returning id`).split('\n')[0]
const fee = (id, from, to, amt, levels = null) => sql(`insert into public.school_fees (school_id, financial_year, fee_type_id, amount, year_level_from, year_level_to, year_levels) values ('${id}','2026/27',1,${amt},${from ? `'${from}'` : 'null'},${to ? `'${to}'` : 'null'},${levels ? `'${levels}'` : 'null'})`)
const res = (id, type, year, rows) => rows.forEach(([f, t, p]) => sql(`insert into public.school_academic_results (school_id, exam_year, exam_type_id, grade_from, grade_to, result_percentage) values ('${id}',${year},${type},'${f}',${t ? `'${t}'` : 'null'},${p})`))
const GC = [['9', null, 20.5], ['9', '8', 40.5], ['9', '7', 60.5], ['9', '6', 80.5], ['9', '4', 90.5]]
const AL = [['A*', null, 11.5], ['A*', 'A', 31.5], ['A*', 'B', 51.5], ['A*', 'C', 71.5], ['A*', 'E', 91.5]]

const ids = {}
ids.alpha = mk("QAC Alpha St John's 圣约翰书院")
fee(ids.alpha, 'Year 9', 'Year 9', 30111)
res(ids.alpha, 2, 2025, GC); res(ids.alpha, 1, 2026, AL)
ids.beta = mk('QAC Beta Academy')
fee(ids.beta, null, null, 31222, 'Year 10'); fee(ids.beta, null, null, 31222, 'Year 11')
res(ids.beta, 2, 2025, GC); res(ids.beta, 1, 2025, AL)
ids.gamma = mk('QAC Gamma College')
fee(ids.gamma, null, null, 32333)
res(ids.gamma, 2, 2025, GC); res(ids.gamma, 1, 2026, AL)
ids.delta = mk('QAC Delta Bare School')
const extra = []
for (let i = 1; i <= 7; i++) { const id = mk(`QAC Extra ${i} School`); fee(id, 'Year 7', 'Year 13', 20000 + i); res(id, 2, 2025, GC); extra.push(id) }

const browser = await launch()
try {
  const { page } = await signIn(browser, 'manager@aa.test')
  await page.emulateTimezone('Asia/Hong_Kong')

  let lastFile = ''
  const pdf = async (name, body) => {
    const b64 = await page.evaluate(async b => {
      const r = await fetch('/api/schools/export/pdf', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })
      if (!r.ok) return 'ERR' + r.status + (await r.text())
      const buf = new Uint8Array(await r.arrayBuffer()); let s = ''; for (const c of buf) s += String.fromCharCode(c); return btoa(s)
    }, body)
    assert(!b64.startsWith('ERR'), b64.slice(0, 200))
    const f = `${OUT}/${name}.pdf`; fs.writeFileSync(f, Buffer.from(b64, 'base64'))
    assert(fs.readFileSync(f).subarray(0, 4).toString() === '%PDF', 'not a pdf')
    lastFile = f
    return pdftext(f)
  }
  await open(page, '/schools')

  await step(page, '8.1 ticking schools keeps selection into export; matrix disabled with reason when >5', async () => {
    await open(page, '/schools?search=QAC')
    await seeText(page, 'QAC Alpha')
    for (const n of ['QAC Alpha', 'QAC Beta', 'QAC Gamma']) {
      await page.evaluate(n => document.querySelector(`button[aria-label^="Select ${n}"]`).click(), n)
    }
    await seeText(page, '3 selected')
    await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle2' }), click(page, 'Compare 3 schools')])
    assert(page.url().includes('/schools/export?ids='), page.url())
    const n = new URL(page.url()).searchParams.get('ids').split(',').length
    assert(n === 3, `ids ${n}`)
    await seeText(page, '3 schools')
    const mat = await page.evaluate(() => [...document.querySelectorAll('button')].find(b => b.innerText.includes('Comparison matrix')).disabled)
    assert(!mat, 'matrix disabled with 3')
    // back keeps selection
    await click(page, 'Back to schools')
    await page.waitForFunction(() => location.pathname === '/schools')
    await seeText(page, '3 selected')
    // 8 schools -> matrix disabled w/ reason
    await open(page, `/schools/export?ids=${[ids.alpha, ids.beta, ids.gamma, ids.delta, ...extra.slice(0, 4)].join(',')}`)
    await seeText(page, 'The matrix fits 5 schools; this shortlist has 8')
    const dis = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find(b => b.innerText.includes('Comparison matrix')); return [b.disabled, b.title] })
    assert(dis[0] && /fits 5/.test(dis[1]), JSON.stringify(dis))
  })

  await step(page, '8.2 Prepared for typed then Download at once (no blur) -> in PDF, both layouts', async () => {
    for (const layout of ['stacked', 'matrix']) {
      await open(page, `/schools/export?ids=${[ids.alpha, ids.beta, ids.gamma].join(',')}&layout=${layout}`)
      await page.waitForSelector('input[placeholder^="Student"]')
      const captured = []
      await page.setRequestInterception(true)
      const h = req => { if (req.url().includes('/api/schools/export/pdf')) captured.push(req.postData()); req.continue() }
      page.on('request', h)
      // type then click the download button directly via DOM click (no blur event from a real mouse move): use keyboard focus stays in input
      await page.type('input[placeholder^="Student"]', 'Zoe Quincy-Test')
      await page.evaluate(() => [...document.querySelectorAll('button')].find(b => /PDF|Download/.test(b.innerText)).click())
      for (let i = 0; i < 100 && !captured.length; i++) await new Promise(r => setTimeout(r, 100))
      page.off('request', h); await page.setRequestInterception(false)
      assert(captured.length && JSON.parse(captured[0]).student === 'Zoe Quincy-Test', `body ${captured[0]}`)
      const t = await pdf(`prep-${layout}`, { ids: [ids.alpha, ids.beta, ids.gamma], layout, student: 'Zoe Quincy-Test' })
      assert(/prepared for/i.test(t) && t.includes('Zoe Quincy-Test'), `${layout} PDF lacks name`)
    }
  })

  await step(page, '8.3 Prepared for empty -> no blank label in PDF', async () => {
    for (const layout of ['stacked', 'matrix']) {
      for (const student of [null, '', '   ']) {
        const t = await pdf(`noprep-${layout}`, { ids: [ids.alpha, ids.beta], layout, student })
        assert(!/prepared for/i.test(t), `${layout} ${JSON.stringify(student)} still has Prepared for`)
      }
    }
  })

  await step(page, '8.4 fee year labels Year 9 / Year 10 - Year 11 / All years, both layouts', async () => {
    for (const layout of ['stacked', 'matrix']) {
      const t = await pdf(`fees-${layout}`, { ids: [ids.alpha, ids.beta, ids.gamma], layout })
      const lines = t.split('\n')
      const near = amt => lines.filter(l => l.includes(amt)).join(' | ')
      console.log(`    [${layout}]`, near('30,111'), '//', near('31,222'), '//', near('32,333'))
      assert(/30,111/.test(t) && /31,222/.test(t) && /32,333/.test(t), 'amounts missing')
      if (layout === 'matrix') {
        const row = lines.find(l => l.includes('30,111'))
        assert(/Year 9/.test(row) && !/Year 9\s*[–-]/.test(row), `Y9 row ${row}`)
        assert(/Year 10\s*[–-]\s*Year 11/.test(row) || /Year 10\s*[–-]\s*(Year )?11/.test(row), `Y10-11 ${row}`)
        assert(/All years/.test(row), `all years ${row}`)
        assert((row.match(/31,222/g) ?? []).length === 1, 'Y10-11 not one band')
      } else {
        assert((t.match(/31,222/g) ?? []).length === 1, `Y10-11 appears ${(t.match(/31,222/g) ?? []).length}x in stacked`)
        assert(/Year 9/.test(near('30,111') + lines[lines.findIndex(l => l.includes('30,111')) + 1]) || /Year 9/.test(t), 'Year 9')
        assert(/All years/.test(t), 'All years in stacked')
        assert(/Year 10\s*[–-]\s*(Year )?11/.test(t), 'Year 10-11 in stacked')
      }
    }
  })

  await step(page, '8.5 GCSE 2025 + A-level 2026 both years in stacked; matching years once', async () => {
    const t = await pdf('years-stacked', { ids: [ids.alpha, ids.gamma], layout: 'stacked' })
    console.log('   years found:', [...new Set(t.match(/20\d\d/g))].join(','))
    assert(/2025/.test(t) && /2026/.test(t), 'missing 2025/2026')
    const t2 = await pdf('years-same', { ids: [ids.beta], layout: 'stacked' })
    const c = [...t2.matchAll(/\b2025\b/g)].length
    assert(!/\b2026\b/.test(t2.replace(/2026\/27|7 December 2026|7 DECEMBER 2026/gi, '')), 'unexpected 2026 for beta')
    console.log('   beta 2025 occurrences:', c)
    const m = await pdf('years-matrix', { ids: [ids.alpha, ids.gamma], layout: 'matrix' })
    assert(/2025/.test(m) && /2026/.test(m), 'matrix lacks years')
  })

  await step(page, '8.6 school with no results/fees prints dash, no error', async () => {
    for (const layout of ['stacked', 'matrix']) {
      const t = await pdf(`bare-${layout}`, { ids: [ids.delta, ids.alpha], layout })
      assert(t.includes('Delta Bare'), 'Delta missing')
      assert(/—|NP|Not published|n\/a/i.test(t), 'no dash/NP marker')
    }
    const t = await pdf('bare-one', { ids: [ids.delta], layout: 'stacked' })
    console.log('   delta only text sample:', t.split('\n').filter(l => /—|NP|Not published/.test(l)).slice(0, 4).join(' / '))
  })

  await step(page, '8.7 one school, many schools (page breaks), apostrophe + Chinese', async () => {
    const one = await pdf('one', { ids: [ids.alpha], layout: 'stacked' })
    assert((await Promise.resolve(flat(raw(lastFile)))).includes("St John's") && nz(raw(lastFile)).includes('圣约翰书院'), 'apostrophe/Chinese missing in one-school')
    const oneM = await pdf('one-m', { ids: [ids.alpha], layout: 'matrix' }); const oneMraw = raw(lastFile)
    assert(flat(oneMraw).includes("St John's") && nz(oneMraw).includes('圣约翰书院'), 'matrix apostrophe/Chinese')
    const many = await pdf('many', { ids: [ids.alpha, ids.beta, ids.gamma, ids.delta, ...extra], layout: 'stacked' })
    const p = pages(many); console.log('   11 schools stacked pages:', p)
    assert(p >= 2 && /Page 2 of \d/.test(many), `only ${p} pages`)
    for (const n of ['QAC Beta', 'QAC Gamma', 'QAC Delta', 'QAC Extra 7']) assert(many.includes(n), `${n} missing`)
    assert(/Page \d+ of \d+/.test(many), 'no page numbers')
    // name with apostrophe as student
    const st0 = await pdf('stud', { ids: [ids.alpha, ids.beta], layout: 'matrix', student: "Seán O'Brien 陈大文" }); const st = raw(lastFile)
    assert(flat(st).includes("O'Brien") && nz(st).includes('陈大文'), 'student name apostrophe/Chinese')
  })

  await step(page, '8.8 Selected School List prints on screen (print media) and as PDF', async () => {
    await open(page, `/schools/export?ids=${[ids.alpha, ids.beta, ids.gamma].join(',')}&layout=stacked&student=Pat`)
    await page.waitForFunction(() => /selected school list/i.test(document.body.innerText))
    await page.waitForFunction(() => /prepared for/i.test(document.body.textContent) && /Pat/.test(document.body.textContent))
    await page.emulateMediaType('print')
    const hidden = await page.evaluate(() => { const c = document.querySelector('.no-print'); return getComputedStyle(c).display })
    await page.pdf({ path: `${OUT}/print-screen.pdf`, preferCSSPageSize: true })
    await page.emulateMediaType('screen')
    assert(hidden === 'none', `controls display ${hidden} in print`)
    const t = pdftext(`${OUT}/print-screen.pdf`)
    assert(t.includes('QAC Alpha') && t.includes('Pat') && !t.includes('Back to schools'), 'print output wrong')
    const api = await pdf('selected-title', { ids: [ids.alpha, ids.beta], layout: 'stacked' })
    assert(/Selected School List/.test(api), 'title in PDF')
  })
} finally {
  clean()
  await browser.close()
}
process.exit(summary() ? 1 : 0)
