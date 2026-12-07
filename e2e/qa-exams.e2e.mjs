/**
 * QA: exams (section 10). QAC students/bookings on a far-future day, so other suites never see them.
 * Covers desk listing/filter/sort, per-candidate schools, attendance, cover-slip PDF (+Chinese paper titles),
 * access documents (attach/open/delete, staff outside the exam team), All exams list, exams with no papers / no room.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { assert, click, launch, open, seeText, signIn, step, summary } from './lib/harness.mjs'

const DB = process.env.E2E_DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
const sql = q => execFileSync('psql', [DB, '-X', '-A', '-t', '-q', '-c', q], { encoding: 'utf8' }).trim()
const pause = ms => new Promise(r => setTimeout(r, ms))
const OUT = '/tmp/qac/out'
const R = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)]).join('')
const SUR = `QACEX${R}`
const dayAt = n => new Date(Date.now() + 8 * 3600000 + n * 86400000).toISOString().slice(0, 10)
const OFF = 300 + Math.floor(Math.random() * 40)
const D = dayAt(OFF), D2 = dayAt(OFF + 1)
const manager = sql(`select id from auth.users where email = 'manager@aa.test'`)
const asMgr = `select set_config('request.jwt.claims', '{"sub":"${manager}","role":"authenticated"}', false);`
const clean = () => {
  sql(`delete from public.scheduler_bookings where title like 'QAC ex%'`)
  sql(`delete from public.student_documents where attachable_type = 'student_individual_exams' and student_id in (select id from public.students where surname like 'QACEX%')`)
  sql(`delete from public.student_individual_exams where student_id in (select id from public.students where surname like 'QACEX%')`)
  sql(`delete from public.student_applications where student_id in (select id from public.students where surname like 'QACEX%')`)
  sql(`delete from public.students where surname like 'QACEX%'`)
}
clean()
const stu = (f, code) => sql(`insert into public.students (first_name, surname, student_code) values ('${f}','${SUR}','${code}') returning id`).split('\n')[0]
const S1 = stu('Alpha', `QE${R}1`), S2 = stu('Bravo', `QE${R}2`), S3 = stu('Charlie', `QE${R}3`), S4 = stu('Delta', `QE${R}4`)
const [SCH1, SCH2, SCH3] = sql(`select id from public.schools where name not like 'QAC%' order by name limit 3`).split('\n')
const SCHN = id => sql(`select name from public.schools where id='${id}'`)
const app = (s, school, yr) => sql(`insert into public.student_applications (student_id, school_id, entry_year) values ('${s}','${school}',${yr}) returning id`).split('\n')[0]
const A1 = app(S1, SCH1, 2027), A2 = app(S2, SCH2, 2027)
const ROOM = sql(`select id from public.scheduler_rooms where display_name = 'Exam Room'`)
const papers = JSON.stringify({ label: 'QAC Maths', papers: [
  { id: '11111111-1111-4111-8111-111111111111', subject: '数学 Mathematics 试卷', year_level: 'Year 9', duration_minutes: 60 },
  { id: '22222222-2222-4222-8222-222222222222', subject: 'English Reasoning', year_level: 'Year 9', duration_minutes: 45 }] })
const save = (booking, attendees) => sql(`${asMgr} select public.scheduler_confirm_booking(public.scheduler_save_booking('${booking}'::jsonb, '${attendees}'::jsonb))`)
const bookingId = t => sql(`select id from public.scheduler_bookings where title='${t}'`)
// Group: S1 (school1), S2 (school2), S3 (no application -> booking's school SCH3)
save(JSON.stringify({ title: 'QAC ex group', booking_type: 'group_examination', start_at: `${D}T01:00:00Z`, end_at: `${D}T02:00:00Z`, location_type: 'room', room_id: ROOM, seats_required: 3, school_id: SCH3, assessment_snapshot: JSON.parse(papers) }),
  JSON.stringify([{ student_id: S1, role: 'candidate', seat_no: 11, application_id: A1 }, { student_id: S2, role: 'candidate', seat_no: 12, application_id: A2 }, { student_id: S3, role: 'candidate', seat_no: 13 }]))
// Individual, online, no papers, no room (next day)
save(JSON.stringify({ title: 'QAC ex online', booking_type: 'examination', start_at: `${D2}T03:00:00Z`, end_at: `${D2}T04:00:00Z`, location_type: 'online', online_link: 'https://meet.example.com/qac', student_id: S4 }), '[]')
const G = bookingId('QAC ex group'), ON = bookingId('QAC ex online')

const browser = await launch()
try {
  const { page } = await signIn(browser, 'manager@aa.test')
  await page.emulateTimezone('Asia/Hong_Kong')
  const rows = () => page.evaluate(() => [...document.querySelectorAll('tbody tr')].map(r => r.innerText.replace(/\s+/g, ' ').trim()))
  const rowsFor = async s => (await rows()).filter(t => t.includes(SUR) || t.includes(s))
  const DESK = (extra = '') => `/exams?from=${D}&to=${D2}${extra}`

  await step(page, '10.1 desk lists the dates, date range, search, filters, sort', async () => {
    await open(page, `/exams?from=${D}&to=${D}`)
    await seeText(page, `Alpha ${SUR}`)
    let r = (await rows()).filter(t => t.includes(SUR)); assert(r.length === 3, `one-day range rows ${r.length}`)
    assert(!r.some(t => t.includes(`Delta ${SUR}`)), 'Delta (next day) leaked into one-day range')
    await open(page, DESK()); await seeText(page, `Delta ${SUR}`)
    r = (await rows()).filter(t => t.includes(SUR)); assert(r.length === 4, `two-day rows ${r.length}`)
    // search box (typed)
    const box = await page.waitForSelector('input[aria-label="Search examinations"]'); await box.type(`Bravo ${SUR}`)
    await page.waitForFunction(() => location.search.includes('q='), { timeout: 15000 }); await pause(800)
    r = (await rows()).filter(t => t.includes(SUR)); assert(r.length === 1 && r[0].includes('Bravo'), `search rows ${r.length}`)
    // URL filters: room, school, year, sort
    await open(page, DESK(`&q=${SUR}&room=${ROOM}`)); await pause(500)
    r = (await rows()).filter(t => t.includes(SUR)); assert(r.length === 3, `room filter rows ${r.length}`)
    await open(page, DESK(`&q=${SUR}&school=${SCH1}`)); await pause(500)
    r = (await rows()).filter(t => t.includes(SUR)); assert(r.length === 1 && r[0].includes('Alpha'), `school filter rows ${JSON.stringify(r)}`)
    await open(page, DESK(`&q=${SUR}&year=2027`)); await pause(500)
    r = (await rows()).filter(t => t.includes(SUR)); console.log('   year=2027 rows:', r.length); assert(r.length >= 2, 'year filter')
    await open(page, DESK(`&q=${SUR}&sort=student&dir=desc`)); await pause(500)
    r = (await rows()).filter(t => t.includes(SUR)); const names = r.map(t => t.match(/(Alpha|Bravo|Charlie|Delta)/)?.[1])
    assert(names.join() === 'Delta,Charlie,Bravo,Alpha', `sort desc: ${names}`)
    await open(page, DESK(`&q=${SUR}&sort=student&dir=asc`)); await pause(500)
    r = (await rows()).filter(t => t.includes(SUR)); assert(r.map(t => t.match(/(Alpha|Bravo|Charlie|Delta)/)?.[1]).join() === 'Alpha,Bravo,Charlie,Delta', 'sort asc')
    // UI filter select: room
    await open(page, DESK(`&q=${SUR}`)); await page.click('button[aria-label="All rooms"]'); await click(page, 'Exam Room', '[role=listbox]')
    await page.waitForFunction(() => location.search.includes('room='), { timeout: 15000 })
    // clicking a column header sorts
    await open(page, DESK(`&q=${SUR}`))
    const hdr = await page.evaluateHandle(() => [...document.querySelectorAll('thead th a')].find(e => e.innerText.trim().startsWith('School')))
    await hdr.asElement().click(); await page.waitForFunction(() => location.search.includes('sort=school'), { timeout: 10000 })
  })

  await step(page, '10.2 group exam: one row per candidate, each under own application school; none -> booking school', async () => {
    await open(page, DESK(`&q=${SUR}`)); await seeText(page, `Charlie ${SUR}`)
    const r = await rows()
    const find = n => r.find(t => t.includes(`${n} ${SUR}`))
    console.log('   schools:', SCHN(SCH1), '|', SCHN(SCH2), '|', SCHN(SCH3))
    assert(find('Alpha').includes(SCHN(SCH1)) && !find('Alpha').includes(SCHN(SCH2)), 'Alpha row school: ' + find('Alpha'))
    assert(find('Bravo').includes(SCHN(SCH2)), 'Bravo row school: ' + find('Bravo'))
    assert(find('Charlie').includes(SCHN(SCH3)), 'Charlie (no application) should show booking school: ' + find('Charlie'))
  })

  await step(page, '10.3 showed up / no-show per candidate; counts update; reverse (no-show -> showed up)', async () => {
    await open(page, DESK(`&q=${SUR}`)); await seeText(page, `Charlie ${SUR}`)
    const counters = () => page.evaluate(() => [document.body.innerText.match(/(\d+) waiting/)?.[1], document.body.innerText.match(/(\d+) present/)?.[1]].join('/'))
    const before = await counters(); console.log('   counters before (waiting/present):', before)
    const rowBtn = async (n, l) => { const b = await page.waitForFunction((n, l) => { const row = [...document.querySelectorAll('tbody tr')].find(r => r.innerText.includes(n)); return [...(row?.querySelectorAll('button') ?? [])].find(b => b.innerText.trim() === l && !b.disabled) ?? null }, { polling: 100 }, n, l); await b.asElement().click() }
    const att = n => sql(`select coalesce(attendance,'-') from public.scheduler_booking_attendees where booking_id='${G}' and student_id=(select id from public.students where first_name='${n}' and surname='${SUR}')`)
    await rowBtn(`Alpha ${SUR}`, 'Showed up'); for (let i = 0; i < 40 && att('Alpha') !== 'show_up'; i++) await pause(250)
    await rowBtn(`Bravo ${SUR}`, 'No show'); for (let i = 0; i < 40 && att('Bravo') !== 'no_show'; i++) await pause(250)
    assert(att('Alpha') === 'show_up' && att('Bravo') === 'no_show' && att('Charlie') === '-', `${att('Alpha')} ${att('Bravo')} ${att('Charlie')}`)
    await pause(800); const after = await counters(); console.log('   counters after:', after)
    assert(after !== before, 'counters did not change')
    // what can be undone?
    const btns = await page.evaluate(() => Object.fromEntries(['Alpha', 'Bravo'].map(n => [n, [...[...document.querySelectorAll('tbody tr')].find(r => r.innerText.includes(n)).querySelectorAll('button')].map(b => b.innerText.trim() || b.getAttribute('aria-label')).filter(Boolean)])))
    console.log('   buttons after marking:', JSON.stringify(btns))
    await rowBtn(`Bravo ${SUR}`, 'Showed up'); for (let i = 0; i < 40 && att('Bravo') !== 'show_up'; i++) await pause(250)
    assert(att('Bravo') === 'show_up', 'no-show could not be reversed to Showed up')
    UNDO_SHOW_TO_NOSHOW = btns.Alpha.includes('No show')
  })

  await step(page, '10.4 cover slip PDF: page per candidate, own school/seat/room/papers; Chinese title', async () => {
    const b64 = await page.evaluate(async id => { const r = await fetch(`/api/exams/cover-slip/pdf?booking=${id}`); if (!r.ok) return 'ERR' + r.status; const buf = new Uint8Array(await r.arrayBuffer()); let s = ''; for (const c of buf) s += String.fromCharCode(c); return btoa(s) }, G)
    assert(!b64.startsWith('ERR'), b64)
    fs.writeFileSync(`${OUT}/slip-group.pdf`, Buffer.from(b64, 'base64'))
    const t = execFileSync('/opt/homebrew/bin/pdftotext', ['-layout', `${OUT}/slip-group.pdf`, '-'], { encoding: 'utf8' })
    const pages = t.split('\f').filter(p => p.trim())
    assert(pages.length === 3, `pages ${pages.length}`)
    const flat = p => p.replace(/\s+/g, ' ')
    const want = [['Alpha', SCH1, '11'], ['Bravo', SCH2, '12'], ['Charlie', SCH3, '13']]
    for (const [n, sch, seat] of want) {
      const p = flat(pages.find(p => flat(p).includes(n) && flat(p).includes(SUR)) ?? '')
      assert(p, `no page for ${n}`)
      assert(p.includes(SCHN(sch)), `${n}: school ${SCHN(sch)} not on its page: ${p.slice(0, 300)}`)
      assert(new RegExp(`Seat\\W*${seat}\\b`, 'i').test(p) || p.includes(seat), `${n}: seat ${seat}`)
      assert(p.includes('Exam Room'), `${n}: room`)
      assert(p.includes('English Reasoning') && p.replace(/\s/g, '').includes('数学Mathematics试卷'), `${n}: papers incl Chinese`)
      for (const other of want.filter(w => w[0] !== n)) assert(other[1] === sch || !p.includes(SCHN(other[1])) , `${n}: page shows another school ${SCHN(other[1])}`)
    }
    // no papers / no room: online individual exam
    const ok = await page.evaluate(async id => (await fetch(`/api/exams/cover-slip/pdf?booking=${id}`)).status, ON)
    assert(ok === 200, `online exam slip status ${ok}`)
  })

  await step(page, '10.5 exam papers attach/replace/print-current: covered by paper-versions.e2e.mjs (run separately)', async () => {})

  await step(page, '10.6 access document: attach, open, delete; staff outside exam team neither see nor open', async () => {
    await open(page, `/exams?from=${D2}&to=${D2}&q=${SUR}`)
    const row = await page.waitForFunction(() => [...document.querySelectorAll('tbody tr')].find(r => r.innerText.includes('Delta')) ?? null, { polling: 100 })
    await (await row.asElement().$('button[aria-label="More actions"]')).click()
    await click(page, 'Add access document', '[role=menu]'); await seeText(page, 'Access document', '[role=dialog]'); await pause(500)
    const input = await page.waitForSelector('[role=dialog] input[type="file"]:not([aria-label])'); await input.uploadFile('/tmp/aa-localdb/fixtures/english-v1.pdf')
    await seeText(page, 'english-v1.pdf', '[role=dialog]')
    assert(sql(`select count(*) from public.student_documents where attachable_type='student_individual_exams' and student_id='${S4}'`) === '1', 'not stored')
    // open: server action returns signed url, new tab
    const opened = new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('no tab opened')), 15000); browser.once('targetcreated', x => { clearTimeout(t); res(x) }) })
    await page.click('[role=dialog] button[aria-label="Download file"]')
    const target = await opened; for (let i = 0; i < 60 && !target.url().includes('/storage/'); i++) await pause(150)
    const url = target.url(); await (await target.page().catch(() => null))?.close().catch(() => {}); await page.bringToFront()
    assert(url.includes('/storage/'), `url ${url}`)
    const head = await fetch(url); assert(head.status === 200 && (await head.arrayBuffer()).byteLength > 100, `signed url status ${head.status}`)
    // staff outside the exam team
    const staff = (await signIn(browser, 'staff@aa.test')).page
    await open(staff, `/exams?from=${D2}&to=${D2}`)
    const staffText = await staff.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 300))
    console.log('   staff /exams page:', staffText.slice(0, 160))
    const seesIcon = await staff.$('tbody button[aria-label="Access document"]'); assert(!seesIcon, 'staff sees access doc icon')
    const hasMenu = await staff.evaluate(() => [...document.querySelectorAll('button[aria-label="More actions"]')].length)
    console.log('   staff more-actions buttons:', hasMenu)
    await open(staff, `/students/${S4}?tab=documents`); await pause(800)
    const doc = await staff.evaluate(() => document.body.innerText.includes('english-v1.pdf')); assert(!doc, 'staff sees access doc in Documents tab')
    // backend: can a non-exam-team staff list the row / sign a URL directly with their own session?
    const pw = process.env.E2E_PASSWORD, base = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
    const tok = (await (await fetch(`${base}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'staff@aa.test', password: pw }) })).json()).access_token
    const rowsRes = await (await fetch(`${base}/rest/v1/student_documents?select=file_path,file_name&attachable_type=eq.student_individual_exams&student_id=eq.${S4}`, { headers: { apikey: key, Authorization: `Bearer ${tok}` } })).json()
    console.log('   DIRECT REST as staff, rows visible:', Array.isArray(rowsRes) ? rowsRes.length : JSON.stringify(rowsRes).slice(0, 100))
    let signed = 'n/a'
    if (Array.isArray(rowsRes) && rowsRes.length) {
      const s = await fetch(`${base}/storage/v1/object/sign/student-documents/${rowsRes[0].file_path}`, { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ expiresIn: 60 }) })
      signed = s.status; console.log('   DIRECT storage sign as staff status:', signed)
    }
    DIRECT_LEAK = Array.isArray(rowsRes) && rowsRes.length > 0
    // delete
    await page.bringToFront()
    await page.click('[role=dialog] button[aria-label="Remove attachment"]')
    for (let i = 0; i < 40 && sql(`select count(*) from public.student_documents where attachable_type='student_individual_exams' and student_id='${S4}'`) !== '0'; i++) await pause(250)
    assert(sql(`select count(*) from public.student_documents where attachable_type='student_individual_exams' and student_id='${S4}'`) === '0', 'not deleted')
  })

  await step(page, '10.7 All exams: statuses, filters (date range), completing an exam', async () => {
    await open(page, `/exams?view=all&from=${D}&to=${D2}`); await seeText(page, `Alpha ${SUR}`)
    const r = (await rows()).filter(t => t.includes(SUR)); console.log('   all-exams rows:', r.length)
    assert(r.length === 4, `rows ${r.length}`)
    const alpha = r.find(t => t.includes('Alpha')), charlie = r.find(t => t.includes('Charlie'))
    assert(/Completed/.test(alpha), 'Alpha (showed up) not Completed: ' + alpha)
    assert(!/Completed/.test(charlie), 'Charlie should not be Completed: ' + charlie)
    await open(page, `/exams?view=all&from=${D2}&to=${D2}`); await pause(600)
    const r2 = (await rows()).filter(t => t.includes(SUR)); assert(r2.length === 1 && r2[0].includes('Delta'), `date filter rows ${r2.length}`)
    const tabs = await page.evaluate(() => [...document.querySelectorAll('main [role=tab], main nav a')].map(e => e.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean))
    console.log('   status tabs:', tabs.join(' | '))
    const completedTab = tabs.find(t => /^Completed/.test(t)); assert(completedTab, 'no Completed tab')
    await click(page, completedTab, 'main'); await page.waitForFunction(() => location.search.includes('status='), { timeout: 15000 })
    await open(page, `/exams?view=all&from=${D}&to=${D2}&status=3`); await pause(600)
    const done = (await rows()).filter(t => t.includes(SUR)); assert(done.length >= 1 && done.every(t => /Completed/.test(t)), `completed tab rows ${done.length}`)
  })

  await step(page, '10.8 exam with no papers / no room shows without errors', async () => {
    await open(page, `/exams?from=${D2}&to=${D2}&q=${SUR}`); await seeText(page, `Delta ${SUR}`)
    const t = (await rows()).find(x => x.includes('Delta')); console.log('   row:', t.slice(0, 160))
    assert(!/error|undefined|null|NaN/i.test(t), 'row text: ' + t)
    await open(page, `/exams?view=all&from=${D2}&to=${D2}`); await seeText(page, `Delta ${SUR}`)
    await open(page, `/scheduler/bookings/${ON}`); await seeText(page, 'QAC ex online')
  })
  if (UNDO_SHOW_TO_NOSHOW === false) console.log('NOTE: after Showed up the row offers no way back to No show (only no-show -> Showed up).')
  if (DIRECT_LEAK) console.log('NOTE: a staff session can read the access-document rows through the REST API (RLS select = true).')
} finally {
  clean()
  await browser.close()
}
var UNDO_SHOW_TO_NOSHOW, DIRECT_LEAK
process.exit(summary() ? 1 : 0)
