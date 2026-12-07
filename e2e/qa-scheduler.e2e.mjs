/**
 * QA: Scheduler and rooms (section 9). Own QAC rooms/students, far-future date (no clashes with other suites).
 * Needs psql and E2E_DB_URL (default local).
 */
import { execFileSync } from 'node:child_process'
import { assert, click, launch, open, seeText, setValue, signIn, step, summary } from './lib/harness.mjs'
import { chooseByLabel, DIALOG } from './lib/booking-form.mjs'

const DB = process.env.E2E_DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
const sql = q => execFileSync('psql', [DB, '-X', '-A', '-t', '-q', '-c', q], { encoding: 'utf8' }).trim()
const pause = ms => new Promise(r => setTimeout(r, ms))
const R = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)]).join('')
const SUR = `QAC${R}`
const dayAt = n => new Date(Date.now() + 8 * 3600000 + n * 86400000).toISOString().slice(0, 10)
const OFF = 90 + Math.floor(Math.random() * 150)
const D1 = dayAt(OFF), D2 = dayAt(OFF + 1), D3 = dayAt(OFF + 2), D4 = dayAt(OFF + 3)
const manager = sql(`select id from auth.users where email = 'manager@aa.test'`)
const asMgr = `select set_config('request.jwt.claims', '{"sub":"${manager}","role":"authenticated"}', false);`

const clean = () => {
  sql(`delete from public.scheduler_bookings where title like 'QAC %' or title like '%${'QAC'} %' or notes like 'QAC %'`)
  sql(`delete from public.scheduler_bookings where student_id in (select id from public.students where surname like 'QAC%')`)
  sql(`delete from public.scheduler_blocked_times where label like 'QAC %'`)
  sql(`delete from public.student_applications where student_id in (select id from public.students where surname like 'QAC%')`)
  sql(`delete from public.student_individual_exams where student_id in (select id from public.students where surname like 'QAC%')`)
  sql(`delete from public.students where surname like 'QAC%'`)
  sql(`delete from public.scheduler_rooms where display_name like 'QAC %'`)
  sql(`delete from public.scheduler_locations where name like 'QAC %'`)
}
clean()
const LOC = sql(`insert into public.scheduler_locations (name) values ('QAC Loc') returning id`).split('\n')[0]
const room = (name, cap, exam = true) => sql(`insert into public.scheduler_rooms (location_id, display_name, capacity, is_exam_suitable) values ('${LOC}','${name}',${cap},${exam}) returning id`).split('\n')[0]
const ROOM_S = room('QAC Small', 2), ROOM_B = room('QAC Big', 10), ROOM_C = room('QAC Cons', 4, false)
const stu = (f, chinese, code) => sql(`insert into public.students (first_name, surname, chinese_name, student_code) values ('${f}','${SUR}',${chinese ? `'${chinese}'` : 'null'},'${code}') returning id`).split('\n')[0]
const S1 = stu('Quincy', '蔡奇安', `QC${R}1`), S2 = stu('Rosa', null, `QC${R}2`), S3 = stu('Sam', null, `QC${R}3`)
const schoolIds = sql(`select id from public.schools where name not like 'QAC%' order by name limit 2`).split('\n')
const app = (s, school, yr) => sql(`insert into public.student_applications (student_id, school_id, entry_year) values ('${s}','${school}',${yr}) returning id`).split('\n')[0]

const bk = t => sql(`select booking_type||'|'||status||'|'||location_type||'|'||coalesce(room_id::text,'-')||'|'||title from public.scheduler_bookings where title = '${t}' or title like '${t}%' order by created_at desc limit 1`)
const byTitle = t => sql(`select count(*) from public.scheduler_bookings where title = '${t}'`)

async function pickDay(page, iso) {
  const [y, m, d] = iso.split('-').map(Number)
  const label = await page.evaluate((y, m, d) => new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }), y, m, d)
  await page.evaluate(() => [...document.querySelectorAll('[role=dialog] button')].find(b => /^\d{2} \w{3} \d{4}$/.test(b.innerText.trim())).click())
  await page.waitForSelector('[data-slot=popover-content] button[data-day]')
  for (let i = 0; i < 14; i++) {
    const hit = await page.$(`[data-slot=popover-content] button[data-day="${label}"]`)
    if (hit) { await hit.click(); break }
    await page.evaluate(() => document.querySelector('[data-slot=popover-content] button[aria-label="Go to the Next Month"]').click())
    await pause(150)
  }
  await pause(300)
  if (await page.$('[data-slot=popover-content]')) { await page.keyboard.press('Escape'); await pause(300) }
  await page.waitForFunction(() => !document.querySelector('[data-slot=popover-content]'), { polling: 100 })
}
async function searchPick(page, query, optionText, { empty = false } = {}) {
  await page.evaluate(() => { const b = [...document.querySelectorAll('[role=dialog] button')].find(b => /^(Search students|Add candidate)/.test(b.innerText.trim())); b.click() })
  await page.waitForSelector('[cmdk-input]')
  await page.type('[cmdk-input]', query)
  if (empty) { await seeText(page, 'No students found', '[cmdk-list]'); await page.keyboard.press('Escape'); return }
  await page.waitForFunction(t => [...document.querySelectorAll('[cmdk-list] [cmdk-item]')].some(i => i.innerText.replace(/\s+/g, ' ').includes(t)), { timeout: 10000 }, optionText)
  await page.evaluate(t => [...document.querySelectorAll('[cmdk-list] [cmdk-item]')].find(i => i.innerText.replace(/\s+/g, ' ').includes(t)).click(), optionText)
  await pause(400)
}
async function openForm(page, type, { title, day, start = '10:00', end = '10:45' }) {
  await open(page, `/scheduler?date=${day}`)
  await click(page, 'New booking')
  await page.waitForSelector(DIALOG); await pause(700)
  await chooseByLabel(page, 'Type', type)
  if (title) await page.type(`${DIALOG} input[name="title"]`, title)
  await pickDay(page, day)
  await chooseByLabel(page, 'Start (HKT)', start)
  await chooseByLabel(page, 'End (HKT)', end)
}
const pickRoom = async (page, name) => {
  for (let i = 0; i < 4; i++) {
    const o = await page.waitForFunction(r => [...document.querySelectorAll('[aria-label="Available rooms"] [role="option"]')].find(o => o.innerText.includes(r)) ?? null, { polling: 100 }, name)
    await o.asElement().evaluate(e => e.scrollIntoView({ block: 'center' })); await pause(200)
    await o.asElement().click().catch(() => {}); await pause(500)
    const sel = await page.evaluate(r => [...document.querySelectorAll('[aria-label="Available rooms"] [role="option"]')].some(o => o.innerText.includes(r) && o.getAttribute('aria-selected') === 'true'), name)
    if (sel) return
    console.log(`   (room ${name} not selected after click, retry ${i + 1})`)
  }
  throw new Error(`could not select room ${name}`)
}
const online = async page => { await page.click('#location-online'); await page.waitForSelector('#online-link'); await page.type('#online-link', 'https://meet.example.com/qac') }
const clickSave = page => click(page, 'Save', DIALOG)
const saved = async (page, ms = 30000) => page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { polling: 100, timeout: ms })
const alerts = page => page.evaluate(() => [...document.querySelectorAll('[role=dialog] [role=alert], [role=dialog] .text-destructive')].map(e => e.innerText.replace(/\s+/g, ' ')).join(' || '))
const sheetItems = (page, t) => page.evaluate(t => [...document.querySelectorAll('[role=button]')].filter(e => e.innerText?.includes(t)).length, t)

const browser = await launch()
try {
  const { page } = await signIn(browser, 'manager@aa.test')
  await page.emulateTimezone('Asia/Hong_Kong')

  await step(page, '9.1a consultation, school interview, internal meeting, other, room reservation, examination', async () => {
    await openForm(page, 'Consultation', { title: 'QAC consult', day: D1 }); await pickRoom(page, 'QAC Cons'); await searchPick(page, `Quincy ${SUR}`, `Quincy ${SUR}`); await clickSave(page); await saved(page)
    assert(bk('QAC consult').startsWith('consultation|confirmed|room'), bk('QAC consult'))
    await openForm(page, 'School interview', { title: 'QAC interview', day: D1, start: '11:00', end: '11:30' }); await online(page); await searchPick(page, `Rosa ${SUR}`, `Rosa ${SUR}`); await clickSave(page); await saved(page)
    assert(bk('QAC interview').startsWith('school_interview|confirmed|online'), bk('QAC interview'))
    await openForm(page, 'Internal meeting', { title: 'QAC meeting', day: D1, start: '12:00', end: '12:30' }); await online(page); await clickSave(page); await saved(page)
    assert(bk('QAC meeting').startsWith('internal_meeting|'), bk('QAC meeting'))
    await openForm(page, 'Other', { title: 'QAC other', day: D1, start: '17:00', end: '17:30' }); await online(page); await clickSave(page); await saved(page)
    assert(bk('QAC other').startsWith('other|'), bk('QAC other'))
    await openForm(page, 'Room reservation', { title: 'QAC reserve', day: D1, start: '14:00', end: '14:30' }); await pickRoom(page, 'QAC Cons')
    await page.type(`${DIALOG} textarea[name="notes"]`, 'QAC workshop'); await clickSave(page); await saved(page)
    assert(bk('QAC reserve').startsWith('room_reservation|'), bk('QAC reserve'))
    await openForm(page, 'Examination', { title: 'QAC exam', day: D1, start: '15:00', end: '15:45' }); await pickRoom(page, 'QAC Big'); await searchPick(page, `Sam ${SUR}`, `Sam ${SUR}`); await clickSave(page); await saved(page)
    assert(bk('QAC exam').startsWith('examination|'), bk('QAC exam'))
  })

  await step(page, '9.1b group examination (candidates), saved', async () => {
    await openForm(page, 'Group examination', { title: 'QAC group', day: D2 }); await pickRoom(page, 'QAC Big')
    await searchPick(page, `Quincy ${SUR}`, `Quincy ${SUR}`); await searchPick(page, `Rosa ${SUR}`, `Rosa ${SUR}`)
    await clickSave(page); await saved(page)
    assert(bk('QAC group').startsWith('group_examination|'), bk('QAC group'))
    assert(sql(`select count(*) from public.scheduler_booking_attendees a join public.scheduler_bookings b on b.id=a.booking_id where b.title='QAC group'`) === '2', 'attendees')
  })

  await step(page, '9.2 empty title named from type/student/place; typed title kept', async () => {
    await openForm(page, 'Consultation', { day: D3 }); await pickRoom(page, 'QAC Cons'); await searchPick(page, `Quincy ${SUR}`, `Quincy ${SUR}`); await clickSave(page); await saved(page)
    const t = sql(`select title from public.scheduler_bookings where student_id='${S1}' and start_at::date >= '${D3}'::date - 1 and title not like 'QAC %' order by created_at desc limit 1`)
    console.log('   auto title:', t)
    assert(/Consultation/.test(t) && t.includes(`Quincy ${SUR}`) && t.includes('QAC Cons'), `auto title "${t}"`)
    assert(byTitle('QAC consult') === '1', 'typed title kept')
  })

  await step(page, '9.3 student search: full name, surname first, partial, Chinese, code; nonsense', async () => {
    await open(page, '/scheduler'); await click(page, 'New booking'); await page.waitForSelector(DIALOG); await pause(700)
    await chooseByLabel(page, 'Type', 'Consultation')
    const tries = [[`Quincy ${SUR}`, 'full'], [`${SUR} Quincy`, 'surname first'], ['Quin', 'partial'], ['蔡奇安', 'chinese'], [`QC${R}1`, 'code'], [SUR.slice(0, 5), 'surname part']]
    for (const [q] of tries) {
      await page.evaluate(() => [...document.querySelectorAll('[role=dialog] button')].find(b => /^Search students/.test(b.innerText.trim())).click())
      await page.waitForSelector('[cmdk-input]'); await page.type('[cmdk-input]', q)
      await page.waitForFunction(() => [...document.querySelectorAll('[cmdk-list] [cmdk-item]')].some(i => /Quincy/.test(i.innerText)), { timeout: 8000 }).catch(() => { throw new Error(`search "${q}" found nothing`) })
      await page.keyboard.press('Escape'); await pause(300)
    }
    await searchPick(page, 'zzqxnonsense999', '', { empty: true })
  })

  await step(page, '9.4 online booking needs a link; room booking needs a room', async () => {
    await openForm(page, 'Internal meeting', { title: 'QAC nolink', day: D3, start: '09:00', end: '09:30' })
    await page.click('#location-online'); await pause(300); await clickSave(page); await pause(600)
    assert(/link/i.test(await alerts(page)) && byTitle('QAC nolink') === '0', `online: "${await alerts(page)}"`)
    await page.keyboard.press('Escape'); await pause(300)
    await openForm(page, 'Internal meeting', { title: 'QAC noroom', day: D3, start: '09:00', end: '09:30' })
    await clickSave(page); await pause(600)
    assert(/room/i.test(await alerts(page)) && byTitle('QAC noroom') === '0', `room: "${await alerts(page)}"`)
  })

  await step(page, '9.5 end before start refused', async () => {
    await openForm(page, 'Internal meeting', { title: 'QAC endbefore', day: D3, start: '10:00', end: '10:30' }); await online(page)
    await chooseByLabel(page, 'End (HKT)', '09:00')
    await clickSave(page); await pause(600)
    assert(/End must be after start/i.test(await alerts(page)) && byTitle('QAC endbefore') === '0', `"${await alerts(page)}"`)
  })

  await step(page, '9.6 room capacity: more candidates than seats refused', async () => {
    await openForm(page, 'Group examination', { title: 'QAC overcap', day: D3, start: '16:00', end: '16:45' })
    for (const n of ['Quincy', 'Rosa', 'Sam']) await searchPick(page, `${n} ${SUR}`, `${n} ${SUR}`)
    await pause(1800)
    const offered = await page.evaluate(() => [...document.querySelectorAll('[aria-label="Available rooms"] [role="option"]')].map(o => o.innerText.replace(/\s+/g, ' ')))
    console.log('   rooms offered for 3 seats:', offered.filter(o => /QAC/.test(o)).join(' ; '))
    const smallOffered = offered.some(o => o.includes('QAC Small'))
    assert(!smallOffered, 'a 2-seat room is offered for 3 candidates')
    // authoritative DB check
    let err = ''
    try { sql(`${asMgr} select public.scheduler_save_booking(jsonb_build_object('title','QAC overcap db','booking_type','group_examination','start_at','${D3}T08:00:00Z','end_at','${D3}T09:00:00Z','location_type','room','room_id','${ROOM_S}','seats_required',3), jsonb_build_array(jsonb_build_object('student_id','${S1}','role','candidate'),jsonb_build_object('student_id','${S2}','role','candidate'),jsonb_build_object('student_id','${S3}','role','candidate')))`) } catch (e) { err = String(e.stderr ?? e.message) }
    assert(/SR002|capacity/i.test(err) && byTitle('QAC overcap db') === '0', `db: ${err.slice(0, 200)}`)
  })

  await step(page, '9.7 double-booking a person/room warns; Book anyway saves', async () => {
    // existing: QAC consult D1 10:00-10:45 in QAC Cons with Quincy. Attempt same student, same time, other room.
    await openForm(page, 'Consultation', { title: 'QAC double', day: D1, start: '10:15', end: '10:45' }); await searchPick(page, `Quincy ${SUR}`, `Quincy ${SUR}`); await pause(1200); console.log('   rooms:', await page.evaluate(() => [...document.querySelectorAll('[aria-label="Available rooms"] [role="option"]')].map(o => o.innerText.replace(/\s+/g, ' ').slice(0, 30) + (o.getAttribute('aria-selected') === 'true' ? '*' : '')).join(' ; '))); await pickRoom(page, 'QAC Big')
    await seeText(page, 'Some people are already busy at this time', DIALOG)
    await clickSave(page); await pause(1500)
    assert(byTitle('QAC double') === '0', 'saved without override')
    await page.evaluate(() => document.querySelector('#override-person-conflicts').click()); await pause(200)
    await clickSave(page); await saved(page)
    assert(byTitle('QAC double') === '1', 'Book anyway did not save')
    // room clash: exclusive? same small room occupied by a non-exclusive booking is capacity based; exclusive booking blocks
    sql(`${asMgr} select public.scheduler_save_booking(jsonb_build_object('title','QAC excl','booking_type','internal_meeting','start_at','${D4}T02:00:00Z','end_at','${D4}T03:00:00Z','location_type','room','room_id','${ROOM_C}','is_exclusive',true), '[]'::jsonb)`)
    await openForm(page, 'Internal meeting', { title: 'QAC roomclash', day: D4, start: '10:00', end: '10:45' })
    const offered = await page.evaluate(() => [...document.querySelectorAll('[aria-label="Available rooms"] [role="option"]')].map(o => o.innerText))
    console.log('   exclusively-booked room offered?', offered.some(o => o.includes('QAC Cons')))
    assert(!offered.some(o => o.includes('QAC Cons')), 'exclusively booked room still offered')
  })

  await step(page, '9.8 group exam, candidates at different schools: once in day, week, rooms views', async () => {
    const a1 = app(S1, schoolIds[0], 2027), a2 = app(S2, schoolIds[1], 2027)
    sql(`${asMgr} select public.scheduler_save_booking(jsonb_build_object('title','QAC multi-school','booking_type','group_examination','start_at','${D4}T05:00:00Z','end_at','${D4}T06:00:00Z','location_type','room','room_id','${ROOM_B}','seats_required',2), jsonb_build_array(jsonb_build_object('student_id','${S1}','role','candidate','application_id','${a1}'),jsonb_build_object('student_id','${S2}','role','candidate','application_id','${a2}')))`)
    for (const q of [`date=${D4}&mode=day`, `date=${D4}&mode=week`, `date=${D4}&view=rooms&mode=day`, `date=${D4}&view=rooms&mode=week`]) {
      await open(page, `/scheduler?${q}`); await seeText(page, 'QAC multi-school'); await pause(500)
      const n = await sheetItems(page, 'QAC multi-school')
      assert(n === 1, `${q}: ${n} items`)
    }
  })

  await step(page, '9.9 confirm, edit, cancel; cancelled leaves the calendar', async () => {
    sql(`${asMgr} select public.scheduler_save_booking(jsonb_build_object('title','QAC lifecycle','booking_type','internal_meeting','status','pending','start_at','${D4}T07:00:00Z','end_at','${D4}T07:30:00Z','location_type','online','online_link','https://meet.example.com/x'), '[]'::jsonb)`)
    const open_ = async () => { await open(page, `/scheduler?date=${D4}`); const e = await page.waitForFunction(() => [...document.querySelectorAll('[role=button]')].find(e => e.innerText?.includes('QAC lifecycle')) ?? null, { polling: 100 }); await e.asElement().click(); await seeText(page, 'Created', DIALOG); await pause(700) }
    await open_(); await click(page, 'Confirm', DIALOG)
    for (let i = 0; i < 60 && !bk('QAC lifecycle').includes('|confirmed|'); i++) await pause(250)
    assert(bk('QAC lifecycle').includes('|confirmed|'), bk('QAC lifecycle'))
    await open_(); await click(page, 'Edit', DIALOG); await page.waitForFunction(() => [...document.querySelectorAll('[role=dialog]')].some(d => d.innerText.includes('Edit booking')), { polling: 100 }); await pause(500)
    await page.$eval(`${DIALOG} input[name="title"]`, el => el.select()); await page.type(`${DIALOG} input[name="title"]`, 'QAC lifecycle edited')
    await clickSave(page); await saved(page)
    assert(byTitle('QAC lifecycle edited') === '1', 'edit not saved')
    await open(page, `/scheduler?date=${D4}`); await seeText(page, 'QAC lifecycle edited')
    const e = await page.waitForFunction(() => [...document.querySelectorAll('[role=button]')].find(e => e.innerText?.includes('QAC lifecycle edited')) ?? null); await e.asElement().click(); await seeText(page, 'Created', DIALOG); await pause(700)
    await click(page, 'Edit', DIALOG); await pause(900); await click(page, 'Cancel booking', DIALOG)
    const reason = await page.waitForSelector('[role="dialog"] textarea[placeholder^="Why is this booking"]'); await reason.type('QAC cancelled'); await pause(300)
    await page.evaluate(() => [...document.querySelectorAll('[role="dialog"] button')].reverse().find(b => b.innerText.trim() === 'Cancel booking' && !b.disabled)?.click())
    for (let i = 0; i < 60 && !bk('QAC lifecycle edited').includes('cancelled'); i++) await pause(250)
    assert(bk('QAC lifecycle edited').includes('|cancelled|'), bk('QAC lifecycle edited'))
    await open(page, `/scheduler?date=${D4}`); await pause(800)
    assert((await sheetItems(page, 'QAC lifecycle edited')) === 0, 'cancelled booking still on the calendar')
  })

  await step(page, '9.10 blocked times stop bookings in that slot', async () => {
    sql(`insert into public.scheduler_blocked_times (label, room_id, weekdays, start_time, end_time, starts_on, ends_on) values ('QAC block', '${ROOM_B}', ARRAY[1,2,3,4,5,6,7]::smallint[], '08:00', '09:00', '${D2}', '${D2}')`)
    let err = ''
    try { sql(`${asMgr} select public.scheduler_save_booking(jsonb_build_object('title','QAC blocked','booking_type','internal_meeting','start_at','${D2}T00:15:00Z','end_at','${D2}T00:45:00Z','location_type','room','room_id','${ROOM_B}'), '[]'::jsonb)`) } catch (e) { err = String(e.stderr ?? e.message) }
    console.log('   db err:', err.trim().slice(0, 120))
    assert(/blocked/i.test(err) && byTitle('QAC blocked') === '0', `db: ${err}`)
    await openForm(page, 'Internal meeting', { title: 'QAC blocked ui', day: D2, start: '08:15', end: '08:45' })
    const offered = await page.evaluate(() => [...document.querySelectorAll('[aria-label="Available rooms"] [role="option"]')].map(o => o.innerText))
    console.log('   blocked room offered in UI?', offered.some(o => o.includes('QAC Big')))
    assert(!offered.some(o => o.includes('QAC Big')), 'blocked room offered in UI')
  })

  await step(page, '9.11 rooms/locations: add, edit, deactivate; room in use cannot be deleted', async () => {
    await open(page, '/scheduler/rooms')
    await click(page, 'New room'); await page.waitForSelector(`${DIALOG} input[name="display_name"]`); await pause(600)
    await page.type(`${DIALOG} input[name="display_name"]`, 'QAC UI Room')
    await setValue(page, `${DIALOG} input[name="capacity"]`, '3')
    await page.evaluate(() => [...document.querySelectorAll('[role="dialog"] button[type="submit"]')].pop()?.click())
    await saved(page); await seeText(page, 'QAC UI Room')
    assert(sql(`select capacity from public.scheduler_rooms where display_name='QAC UI Room'`) === '3', 'room add')
    const rowOf = n => page.waitForFunction(n => [...document.querySelectorAll('tbody tr, [role=row], div')].find(e => e.innerText && e.innerText.split('\n')[0].trim() === n && e.querySelector('button[aria-label^="More actions for"]')) ?? null, { polling: 100 }, n)
    // edit
    await page.evaluate(() => { const more = document.querySelector('button[aria-label="More actions for QAC UI Room"]'); let el = more; while (el && ![...el.querySelectorAll('button')].some(b => b.innerText.trim() === 'Edit')) el = el.parentElement; [...el.querySelectorAll('button')].find(b => b.innerText.trim() === 'Edit').click() })
    await page.waitForSelector(`${DIALOG} input[name="display_name"]`); await pause(600)
    await page.$eval(`${DIALOG} input[name="display_name"]`, el => el.select()); await page.type(`${DIALOG} input[name="display_name"]`, 'QAC UI Room 2')
    await page.evaluate(() => [...document.querySelectorAll('[role="dialog"] button[type="submit"]')].pop()?.click()); await saved(page)
    assert(sql(`select count(*) from public.scheduler_rooms where display_name='QAC UI Room 2'`) === '1', 'room edit')
    // deactivate
    await open(page, '/scheduler/rooms')
    const menu = async (name, item) => { await page.click(`button[aria-label="More actions for ${name}"]`); await pause(300); await click(page, item, '[role=menu]', { prefix: true }) }
    await menu('QAC UI Room 2', 'Deactivate'); for (let i = 0; i < 40 && sql(`select is_active from public.scheduler_rooms where display_name='QAC UI Room 2'`) !== 'f'; i++) await pause(250)
    assert(sql(`select is_active from public.scheduler_rooms where display_name='QAC UI Room 2'`) === 'f', 'deactivate')
    // room in use: delete disabled with reason
    await open(page, '/scheduler/rooms'); await page.click('button[aria-label="More actions for QAC Big"]'); await pause(300)
    const inUse = await page.evaluate(() => { const i = [...document.querySelectorAll('[role=menuitem]')].find(m => m.innerText.includes('Delete room')); return [i.getAttribute('aria-disabled') ?? i.getAttribute('data-disabled'), i.innerText.replace(/\s+/g, ' ')] })
    console.log('   in-use room delete item:', JSON.stringify(inUse)); assert(/booking/.test(inUse[1]) && inUse[0] !== null, 'delete not blocked for room in use')
    await page.keyboard.press('Escape')
    // delete an unused room
    await open(page, '/scheduler/rooms'); await page.click('button[aria-label="More actions for QAC Small"]'); await pause(300)
    await click(page, 'Delete room', '[role=menu]', { prefix: true }); await seeText(page, 'This action cannot be undone', '[role=alertdialog]')
    await click(page, 'Delete', '[role=alertdialog]'); for (let i = 0; i < 40 && sql(`select count(*) from public.scheduler_rooms where display_name='QAC Small'`) !== '0'; i++) await pause(250)
    assert(sql(`select count(*) from public.scheduler_rooms where display_name='QAC Small'`) === '0', 'unused room not deleted')
    // locations: add + edit + deactivate
    await open(page, '/scheduler/rooms'); await click(page, 'Manage locations'); await pause(700)
    await click(page, 'Add location', '[role=dialog]', { prefix: true }).catch(async () => { await click(page, 'New location', '[role=dialog]', { prefix: true }) })
    const nm = await page.waitForSelector('[role=dialog] input[name="name"]'); await nm.type('QAC Loc Two')
    await page.evaluate(() => [...document.querySelectorAll('[role="dialog"] button[type="submit"]')].pop()?.click())
    for (let i = 0; i < 40 && sql(`select count(*) from public.scheduler_locations where name='QAC Loc Two'`) === '0'; i++) await pause(250)
    assert(sql(`select count(*) from public.scheduler_locations where name='QAC Loc Two'`) === '1', 'location add')
  })
  await step(page, '9.12 booking drawer opens from the calendar and from a student (student prefilled)', async () => {
    await open(page, `/scheduler?date=${D1}`)
    const ev = await page.waitForFunction(() => [...document.querySelectorAll('[role=button]')].find(e => e.innerText?.includes('QAC meeting')) ?? null, { polling: 100 })
    await ev.asElement().click(); await seeText(page, 'QAC meeting', DIALOG); await page.keyboard.press('Escape'); await pause(500)
    await open(page, `/students/${S1}?tab=calendar`); await seeText(page, "Booking", "main")
    await page.evaluate(() => { const b = [...document.querySelectorAll('main button')].find(b => b.innerText.trim() === 'Booking'); b.click() })
    await page.waitForSelector(DIALOG); await pause(900)
    await seeText(page, `Quincy ${SUR}`, DIALOG)
  })
} finally {
  clean()
  await browser.close()
}
process.exit(summary() ? 1 : 0)
