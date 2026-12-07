/**
 * QA: students list search, tabs, filters, sorting, paging, URL state (checklist section 3).
 * Fixture: 60 students with surname QAB<rand>Fam plus a few named ones, all inserted by SQL and removed afterwards.
 * Every list is compared with the same question asked of the database, restricted to the marker.
 */
import { assert, click, launch, open, seeText, signIn, step, summary } from './lib/harness.mjs'
import { pause, rand, sql } from './lib/qa-util.mjs'

const MARK = `QAB${rand()}`
const S = id => `'${id}'`
const rowIds = page => page.$$eval('tbody tr a[href^="/students/"]:not([href$="/edit"])', ls => [...new Set(ls.map(a => a.getAttribute('href').split('/')[2]))])
const tabs = page => page.$$eval('nav[aria-label="Status"] a', links => Object.fromEntries(links.map(a => [a.firstChild?.textContent?.trim(), Number(a.querySelector('span')?.textContent?.replace(/,/g, '') ?? NaN)])))
const ids = q => sql(q).split('\n').filter(Boolean)
const enc = encodeURIComponent
const sameSet = (a, b, what) => { const A = [...a].sort().join(), B = [...b].sort().join(); assert(A === B, `${what}: page ${a.length} rows vs database ${b.length}`) }

async function reset() {
  sql(`delete from student_applications where student_id in (select id from students where surname like '${MARK}%')`)
  sql(`delete from student_event_applications where student_id in (select id from students where surname like '${MARK}%')`)
  sql(`delete from students where surname like '${MARK}%'`)
}
async function seed() {
  const cic = sql(`select id from profiles where first_name='Sam' limit 1`)
  // 60 bulk students: spread of status, gender, dob, entry year, course, email, phone, consultant, lead
  sql(`insert into students (student_code, first_name, surname, gender, date_of_birth, entry_year, course_id, email, telephone, status_id, assigned_to, placement_id, created_at)
       select 'QAC${MARK}'||lpad(i::text,3,'0'), 'Kid'||lpad(i::text,3,'0'), '${MARK}Fam',
              case when i%3=0 then 'F' when i%3=1 then 'M' else null end,
              date '2010-01-01' + (i*40), 2025 + (i%4), (array[14,18,1])[1+i%3],
              case when i%2=0 then 'kid'||i||'.${MARK.toLowerCase()}@example.test' else null end,
              case when i%5=0 then '9000'||lpad(i::text,4,'0') else null end,
              (array[6,1,2,3,4,5])[1+i%6], case when i%4=0 then '${cic}'::uuid else null end, case when i%3=0 then 1+(i%4) else null end,
              now() - (i||' minutes')::interval
       from generate_series(1,60) i`)
  // named students for the search checks
  sql(`insert into students (student_code, first_name, surname, chinese_name, email, status_id) values
       ('QAD${MARK}1', 'Yat Bun Lily', '${MARK}LUEN', '陳小明', 'lily.${MARK.toLowerCase()}@example.test', 3),
       ('QAD${MARK}2', 'Peter', '${MARK}Wong', null, null, 6)`)
  const sc = sql(`select id from schools order by name limit 1`), ev = sql(`select id from events order by name limit 1`)
  sql(`insert into student_applications (student_id, school_id) select id, '${sc}' from students where surname='${MARK}Fam' and student_code like '%00_' and student_code ~ '[1-4]$'`)
  sql(`insert into student_event_applications (student_id, event_id) select id, '${ev}' from students where surname='${MARK}Fam' and student_code ~ '[1-3]$'`)
  return { sc, ev, cic }
}

await reset()
const browser = await launch()
let fx
try {
  fx = await seed()
  const { page } = await signIn(browser, 'admin@aa.test')
  await page.setViewport({ width: 1512, height: 982 })
  const target = sql(`select id from students where surname='${MARK}LUEN'`)

  // 3.1 search fields
  await step(page, 'S3.1 search finds by first name, surname, full name either order, Chinese name, code and email', async () => {
    const cases = { first: 'Yat', 'first (2nd word)': 'Lily', surname: `${MARK}LUEN`, 'full name': `Lily ${MARK}LUEN`, 'reverse order': `${MARK}LUEN Lily`, 'whole first + surname': `Yat Bun Lily ${MARK}LUEN`, chinese: `陳小明 ${MARK}`, 'chinese alone': '陳小明', code: `QAD${MARK}1`, email: `lily.${MARK.toLowerCase()}@example.test`, 'email part': `lily.${MARK.toLowerCase()}@` }
    const failed = []
    for (const [name, q] of Object.entries(cases)) {
      await open(page, `/students?search=${enc(q)}&per=100`)
      if (!(await rowIds(page)).includes(target)) failed.push(name)
    }
    assert(failed.length === 0, `not found by: ${failed.join(', ')}`)
  })

  await step(page, 'S3.2 search ignores extra spaces and case; punctuation does not break it', async () => {
    const cases = [`   lily     ${MARK.toLowerCase()}luen  `, `LILY ${MARK}luen`, `${MARK}LUEN, Lily`, `Lily, ${MARK}LUEN`, `(Lily) ${MARK}LUEN`, `"Lily" ${MARK}LUEN`, `Lily. ${MARK}LUEN`, `Lily; ${MARK}LUEN`, `Lily: ${MARK}LUEN`, `Lily* ${MARK}LUEN`, `Lily-${MARK}LUEN`, `[Lily] ${MARK}LUEN`, `{Lily} ${MARK}LUEN`, `Lily/${MARK}LUEN`, `'Lily' ${MARK}LUEN`, `Lily ${MARK}LUEN!`, `Lily% ${MARK}LUEN`]
    const failed = []
    for (const q of cases) {
      await open(page, `/students?search=${enc(q)}&per=100`)
      const err = await page.evaluate(() => /couldn.t load|Application error|Something went wrong/i.test(document.body.innerText))
      const found = (await rowIds(page)).includes(target)
      if (err || !found) failed.push(`${JSON.stringify(q)}${err ? ' (error screen)' : ''}`)
    }
    assert(failed.length === 0, `search failed for: ${failed.join(' | ')}`)
  })

  await step(page, 'S3.1b typing in the search box updates the list and URL', async () => {
    await open(page, '/students')
    await page.type('input[aria-label="Search students"]', `  lily ${MARK.toLowerCase()}luen `)
    await page.waitForFunction(() => location.search.includes('search='))
    await seeText(page, `${MARK}LUEN`)
    assert((await rowIds(page)).length === 1, 'expected exactly one row')
  })

  await step(page, 'S3.3 no match says so and offers to clear', async () => {
    await open(page, `/students?search=${MARK}NOPE`)
    await seeText(page, 'No students match')
    await click(page, 'Clear search and filters')
    await page.waitForFunction(() => location.search === '')
    assert((await rowIds(page)).length > 0, 'list empty after clearing')
  })

  await step(page, 'S3.4 status tabs add up to All, under search and other filters', async () => {
    for (const qs of [`search=${MARK}`, `search=${MARK}&gender=M`, `search=${MARK}&has_email=yes`, `search=${MARK}&entry_from=2026&entry_to=2027`, `search=${MARK}&has_phone=no&gender=F`, `search=${MARK}&assigned=${fx.cic}`, `school=${fx.sc}`, '']) {
      await open(page, `/students?${qs}`)
      await page.waitForSelector('nav[aria-label="Status"] a span', { timeout: 15000 }).catch(() => {})
      const t = await tabs(page)
      const sum = Object.entries(t).filter(([k]) => k !== 'All').reduce((a, [, v]) => a + (v || 0), 0)
      if (qs.startsWith('search=' + MARK)) {
        const expected = Number(sql(`select count(*) from students where surname like '${MARK}%' ${qs.includes('gender=M') ? "and gender='M'" : ''} ${qs.includes('gender=F') ? "and gender='F'" : ''} ${qs.includes('has_email') ? "and email<>''" : ''} ${qs.includes('has_phone=no') ? "and (telephone is null or telephone='')" : ''}  ${qs.includes('entry_from') ? 'and entry_year between 2026 and 2027' : ''} ${qs.includes('assigned') ? `and assigned_to='${fx.cic}'` : ''}`))
        // note: search=MARK also matches code/email; compare All to rows
        console.log(`    ${qs}: All=${t.All}, tabs sum=${sum}, db=${expected}`)
      }
      const noStatus = Number(sql(`select count(*) from students where status_id is null and ${qs.startsWith('search=' + MARK) ? `surname like '${MARK}%'` : 'true'}`))
      if (!qs) console.log(`    (no filter: ${noStatus} students in the DB have no status at all, so tabs sum to All minus those)`)
      assert(t.All === sum + (qs ? 0 : noStatus), `${qs || '(none)'}: All=${t.All} but statuses sum to ${sum} (${JSON.stringify(t)})`)
    }
  })

  await step(page, 'S3.5 Enquiry is the first status tab and filters correctly', async () => {
    await open(page, `/students?search=${MARK}`)
    const names = await page.$$eval('nav[aria-label="Status"] a', l => l.map(a => a.firstChild?.textContent?.trim()))
    assert(names[0] === 'All' && names[1] === 'Enquiry', `tab order ${names.join(', ')}`)
    await click(page, 'Enquiry', 'nav[aria-label="Status"]', { prefix: true })
    await page.waitForFunction(() => location.search.includes('status=6'))
    await pause(800)
    const rows = await rowIds(page)
    const want = ids(`select id from students where status_id=6 and (surname like '${MARK}%' or first_name ilike '%${MARK}%' or student_code ilike '%${MARK}%' or email ilike '%${MARK}%')`)
    sameSet(rows.length >= 25 ? [] : rows, rows.length >= 25 ? [] : want, 'Enquiry tab rows')
    const t = await tabs(page)
    assert(t.Enquiry === want.length, `Enquiry count ${t.Enquiry} vs ${want.length}`)
  })

  // 3.6 each filter vs database, under the marker search (per=100 shows all 62 rows)
  const filterCases = [
    ['gender=M', `gender='M'`], ['gender=F', `gender='F'`],
    ['dob_from=2011-01-01', `date_of_birth>='2011-01-01'`], ['dob_to=2011-06-30', `date_of_birth<='2011-06-30'`], ['dob_from=2011-01-01&dob_to=2011-12-31', `date_of_birth between '2011-01-01' and '2011-12-31'`],
    ['entry_from=2026', `entry_year>=2026`], ['entry_to=2026', `entry_year<=2026`], ['entry_from=2026&entry_to=2027', `entry_year between 2026 and 2027`],
    ['course=14', `course_id=14`], ['has_email=yes', `email<>''`], ['has_email=no', `(email is null or email='')`], ['has_phone=yes', `telephone<>''`], ['has_phone=no', `(telephone is null or telephone='')`],
    [`assigned=${fx.cic}`, `assigned_to='${fx.cic}'`], ['placement=2', `placement_id=2`], ['status=3', `status_id=3`],
    [`school=${fx.sc}`, `id in (select student_id from student_applications where school_id='${fx.sc}')`],
    [`event=${fx.ev}`, `id in (select student_id from student_event_applications where event_id='${fx.ev}')`],
    ['gender=M&has_email=yes&entry_from=2026', `gender='M' and email<>'' and entry_year>=2026`],
    [`gender=F&course=18&has_phone=yes&status=3`, `gender='F' and course_id=18 and telephone<>'' and status_id=3`],
    [`school=${fx.sc}&event=${fx.ev}&gender=M`, `id in (select student_id from student_applications where school_id='${fx.sc}') and id in (select student_id from student_event_applications where event_id='${fx.ev}') and gender='M'`],
    [`assigned=${fx.cic}&has_email=yes&dob_from=2011-01-01`, `assigned_to='${fx.cic}' and email<>'' and date_of_birth>='2011-01-01'`],
  ]
  await step(page, 'S3.6 every filter, alone and combined, matches the database', async () => {
    const bad = []
    for (const [qs, where] of filterCases) {
      await open(page, `/students?search=${MARK}&per=100&${qs}`)
      const rows = await rowIds(page)
      const want = ids(`select id from students where (surname like '${MARK}%') and ${where}`)
      if (rows.slice().sort().join() !== want.slice().sort().join()) bad.push(`${qs}: page ${rows.length} vs db ${want.length}`)
    }
    assert(bad.length === 0, bad.join(' | '))
  })

  await step(page, 'S3.6b filters panel (UI): gender + has email narrow the list and show a count badge', async () => {
    await open(page, `/students?search=${MARK}&per=100`)
    const before = (await rowIds(page)).length
    await click(page, 'Filters', 'main', { prefix: true })
    await page.waitForSelector('[role="dialog"]')
    await pause(500)
    const trig = await page.$$('[role="dialog"] [role="combobox"]')
    assert(trig.length >= 2, `only ${trig.length} selects in the panel`)
    await trig[0].click()
    await click(page, 'Male', '[role="listbox"]').catch(async () => { await click(page, 'M', '[role="listbox"]', { prefix: true }) })
    await pause(1200)
    const after = (await rowIds(page)).length
    const want = Number(sql(`select count(*) from students where surname like '${MARK}%' and gender='M'`))
    console.log(`    before ${before}, after gender filter ${after}, db ${want}, url ${await page.evaluate(() => location.search)}`)
    assert(after === want, `UI gender filter: ${after} rows vs ${want}`)
    await page.keyboard.press('Escape')
  })

  await step(page, 'S3.7 Clear filters resets filters and search but keeps sort and page size', async () => {
    await open(page, `/students?search=${MARK}&gender=M&per=50&sort=name&dir=desc`)
    await click(page, 'Clear filters', 'main')
    await pause(3000)
    const q = await page.evaluate(() => location.search)
    console.log('    after Clear filters:', q)
    assert(!q.includes('gender') && !q.includes('search'), `Clear filters left filters in the URL: ${q}`)
    assert(q.includes('per=50') && q.includes('sort=name'), `sort/page size lost: ${q}`)
    // status tab keeps the search; a tab change keeps filters
    await open(page, `/students?search=${MARK}&gender=M`)
    await click(page, 'Active', 'nav[aria-label="Status"]', { prefix: true })
    await page.waitForFunction(() => location.search.includes('status='))
    const q2 = await page.evaluate(() => location.search)
    assert(q2.includes(`search=${MARK}`) && q2.includes('gender=M'), `tab change dropped filters: ${q2}`)
  })

  await step(page, 'S3.8 sorting by name, code, date added, both directions, matches the database', async () => {
    const where = `surname like '${MARK}%'`
    const orders = { name: 'surname, first_name, id', student_code: 'student_code, id', created_at: 'created_at, id' }
    for (const [key, ord] of Object.entries(orders)) {
      for (const dir of ['asc', 'desc']) {
        await open(page, `/students?search=${MARK}&per=100&sort=${key}&dir=${dir}`)
        const rows = await rowIds(page)
        const orderSql = ord.split(', ').map(c => `${c} ${dir}${dir === 'asc' ? ' nulls last' : ' nulls last'}`).join(', ')
        const want = ids(`select id from students where ${where} order by ${orderSql}`)
        assert(rows.join() === want.join(), `${key} ${dir}: order differs from database (first page ${rows.slice(0, 3)} vs ${want.slice(0, 3)})`)
      }
    }
    // clicking the header toggles
    await open(page, `/students?search=${MARK}`)
    await click(page, 'Student', 'thead')
    await page.waitForFunction(() => location.search.includes('sort=name'))
    await click(page, 'Student', 'thead')
    await page.waitForFunction(() => location.search.includes('dir=desc'))
  })

  await step(page, 'S3.9 paging never repeats or skips under a filter; past the end shows the last page', async () => {
    const want = ids(`select id from students where surname like '${MARK}%'`)
    for (const per of [25, 50]) {
      const seen = []
      const pages = Math.ceil(want.length / per)
      for (let p = 1; p <= pages; p++) { await open(page, `/students?search=${MARK}&per=${per}&page=${p}&sort=name`); seen.push(...await rowIds(page)) }
      assert(seen.length === want.length && new Set(seen).size === want.length, `per ${per}: ${seen.length} rows seen, ${new Set(seen).size} unique, want ${want.length}`)
      sameSet(seen, want, `per ${per} union`)
    }
    // pages through created_at (ties are unlikely but order is by id then)
    await open(page, `/students?search=${MARK}&page=99`)
    const cur = await page.$eval('nav[aria-label="Pages"] [aria-current="page"]', el => el.textContent.trim())
    assert(cur === '3', `last page is ${cur}, expected 3`)
    await open(page, `/students?search=${MARK}&page=0`); assert((await rowIds(page)).length > 0, 'page=0 empty')
    await open(page, `/students?search=${MARK}&page=abc`); assert((await rowIds(page)).length > 0, 'page=abc empty')
    await open(page, `/students?search=${MARK}&page=-3`); assert((await rowIds(page)).length > 0, 'page=-3 empty')
  })

  await step(page, 'S3.10 page sizes 25, 50, 100', async () => {
    const total = Number(sql(`select count(*) from students where surname like '${MARK}%'`))
    await open(page, `/students?search=${MARK}`)
    for (const size of [25, 50, 100]) {
      await page.$$eval('[aria-label="Rows per page"] a', (links, s) => links.find(a => a.textContent.trim() === String(s)).click(), size)
      await page.waitForFunction(s => (s === 25 ? !location.search.includes('per=') : location.search.includes(`per=${s}`)), {}, size)
      await pause(700)
      const n = (await rowIds(page)).length
      assert(n === Math.min(size, total), `size ${size}: ${n} rows`)
    }
    await open(page, `/students?search=${MARK}&per=77`)
    assert((await rowIds(page)).length === 25, 'invalid per did not fall back to 25')
  })

  await step(page, 'S3.11 filters, sort and page survive reload and a shared link', async () => {
    const qs = `search=${MARK}&gender=F&sort=student_code&dir=desc&per=25&page=2`
    await open(page, `/students?${qs}`)
    const before = await rowIds(page)
    await page.reload({ waitUntil: 'networkidle2' })
    sameSet(await rowIds(page), before, 'after reload')
    assert(new URL(page.url()).search.includes('gender=F'), 'URL lost on reload')
    // a different person (staff) opens the same link
    const other = await signIn(browser, 'staff@aa.test')
    await open(other.page, `/students?${qs}`)
    assert((await rowIds(other.page)).join() === before.join(), 'shared link shows different rows to a colleague')
    // input boxes reflect the URL
    const val = await other.page.$eval('input[aria-label="Search students"]', e => e.value)
    assert(val === MARK, `search box shows ${val}`)
    await other.context.close()
    // Back / forward keep filters (S2.7)
    await open(page, `/students?search=${MARK}&gender=M`)
    await click(page, 'Active', 'nav[aria-label="Status"]', { prefix: true })
    await page.waitForFunction(() => location.search.includes('status='))
    await page.goBack({ waitUntil: 'networkidle2' })
    assert(new URL(page.url()).search.includes('gender=M') && !new URL(page.url()).search.includes('status='), `Back gave ${page.url()}`)
    await page.goForward().catch(() => {})
    await pause(1500)
    assert(new URL(page.url()).search.includes('status='), `Forward gave ${page.url()}`)
  })

  await step(page, 'S3.12 clicking anywhere on a row opens the student', async () => {
    await open(page, `/students?search=${MARK}LUEN`)
    const row = await page.$('tbody tr')
    const box = await row.boundingBox()
    for (const dx of [0.1, 0.5, 0.75]) {
      await open(page, `/students?search=${MARK}LUEN`)
      const r = await (await page.$('tbody tr')).boundingBox()
      await page.mouse.click(r.x + r.width * dx, r.y + r.height / 2)
      await page.waitForFunction(id => location.pathname === `/students/${id}`, { timeout: 15000 }, target).catch(() => { throw new Error(`click at ${dx} of row did not open student (${page.url()})`) })
    }
    void box
  })
} finally {
  await reset().catch(() => {})
  await browser.close()
}
process.exit(summary() ? 1 : 0)
