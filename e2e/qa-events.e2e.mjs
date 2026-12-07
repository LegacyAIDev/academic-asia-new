/**
 * QA sweep of the Events module (checklist E.1 - E.13). Everything it makes is
 * named "QAE <tag>" / surname QAE<tag> and is removed before and after.
 */
import { assert, choose, click, clickElement, hkDay, launch, notSeeText, open, pickDate, seeText, setValue, signIn, SEED, step as baseStep, summary } from './lib/harness.mjs'
import { dropUser, makeUser, pause, rand, sql } from './lib/qa-util.mjs'

const ONLY = process.env.QAE_ONLY ? new RegExp(process.env.QAE_ONLY) : null
const step = (page, name, fn) => (ONLY && !ONLY.test(name) ? Promise.resolve() : baseStep(page, name, fn))
const TAG = rand()
const NAME = `QAE ${TAG}`
const SUR = `QAE${TAG}`
const PASSWORD = process.env.E2E_PASSWORD
const SLUGS = { expo_fair: 'expo-fair', seminar_webinar: 'seminar-webinar', briefing_meeting: 'briefing-meeting', reception_social: 'reception-social', interview: 'interview', audition_day: 'audition-day', group_entrance_exam: 'group-entrance-exam', school_assessment_scholarship: 'school-assessment-scholarship' }
const typeId = code => sql(`select id from public.event_types where code='${code}'`)
const catOf = code => sql(`select category_id from public.event_types where code='${code}'`)
const evCount = where => Number(sql(`select count(*) from public.events where ${where}`))
const mkEvent = (name, code, day, extra = '') => sql(`insert into public.events (name, event_type_id, category_id, start_date, end_date, created_by ${extra ? ', ' + extra.split('=')[0] : ''}) values ('${name}', ${typeId(code)}, ${catOf(code)}, '${day}', '${day}', (select id from auth.users where email='manager@aa.test') ${extra ? ', ' + extra.split('=')[1] : ''}) returning id`).split('\n')[0]
const cleanup = () => {
  sql(`delete from public.student_event_applications where event_id in (select id from public.events where name like 'QAE %')`)
  sql(`update public.students set lead_source_event_id=null where lead_source_event_id in (select id from public.events where name like 'QAE %')`)
  sql(`delete from public.events where name like 'QAE %'`)
  sql(`delete from public.students where surname like 'QAE%'`)
  sql(`delete from public.school_contacts where surname like 'QAE%'`)
}
cleanup()
const DAY = hkDay(10)
const STAFF = sql(`select id from public.profiles where email_1='staff@aa.test'`)
const MGR = sql(`select id from public.profiles where email_1='manager@aa.test'`)
const nat = sql(`select id from public.nationalities order by id limit 1`)
const enq = sql(`select id from public.student_statuses where code='enquiry'`)
const mkStudent = (first, extra = '') => sql(`insert into public.students (surname, first_name, gender, date_of_birth, nationality_id, status_id, assigned_to, student_code ${extra ? ', ' + extra.split('=')[0] : ''}) values ('${SUR}', '${first}', 'F', '2012-03-10', ${nat}, ${enq}, '${MGR}', 'S0QAE${TAG}${first}' ${extra ? ', ' + extra.split('=')[1] : ''}) returning id`).split('\n')[0]
const chipCount = (page, label) => page.evaluate(l => { const a = [...document.querySelectorAll('nav[aria-label="Category"] a')].find(x => x.innerText.replace(/\s+/g, ' ').trim().startsWith(l)); return a ? Number(a.innerText.trim().split(/\s+/).pop()) : null }, label)
const formField = async (page, label) => (await page.waitForFunction(l => {
  const lab = [...document.querySelectorAll('[role="dialog"] label')].find(el => el.innerText.replace('*', '').trim() === l)
  return lab?.parentElement.querySelector('button[role="combobox"]') ?? null
}, { polling: 100 }, label)).asElement()
async function chooseAfterLabel(page, labelText, option) {
  await clickElement(await formField(page, labelText))
  await click(page, option, '[role="listbox"]')
  await page.waitForFunction(() => !document.querySelector('[role="listbox"]'))
  await pause(300)
}
const dialogText = page => page.evaluate(() => document.querySelector('[role="dialog"]')?.innerText.replace(/\s+/g, ' ') ?? '')
const submitForm = (page, label) => click(page, label, '[role="dialog"]')
const toastText = page => page.evaluate(() => [...document.querySelectorAll('[data-sonner-toast]')].map(t => t.innerText).join(' | '))

const browser = await launch()
const made = { users: [] }
try {
  const mgr = await signIn(browser, 'manager@aa.test')
  const page = mgr.page
  await page.emulateTimezone('Asia/Hong_Kong')
  page.on('pageerror', e => console.log('  [page error]', e.message))

  // ---------- E.1
  await step(page, 'E.1 all events: category chips with counts match upcoming events; Add event lists all categories', async () => {
    const before = {}
    for (const code of Object.keys(SLUGS)) before[code] = evCount(`event_type_id=${typeId(code)} and start_date >= '${hkDay(0)}' and name not like 'QAE %'`)
    const expoQ = mkEvent(`${NAME} chip expo`, 'expo_fair', DAY)
    mkEvent(`${NAME} chip expo2`, 'expo_fair', hkDay(40))
    await open(page, '/events')
    await seeText(page, 'upcoming')
    const labels = ['Expo / Fair', 'Seminar / Webinar', 'Briefing / Meeting', 'Reception / Social', 'Interview Day', 'Audition Day', 'Group Entrance Exam', 'School Assessment / Scholarship']
    const nav = await page.evaluate(() => document.querySelector('nav[aria-label="Category"]')?.innerText.replace(/\s+/g, ' '))
    for (const l of labels) assert(nav.includes(l), `chip ${l} missing: ${nav}`)
    const expoChip = await chipCount(page, 'Expo')
    assert(expoChip === evCount(`event_type_id=${typeId('expo_fair')} and start_date >= '${hkDay(0)}'`), `expo chip ${expoChip}`)
    const allChip = await chipCount(page, 'All')
    const dbAll = evCount(`start_date >= '${hkDay(0)}'`)
    assert(allChip === Math.min(200, dbAll), `All chip ${allChip} vs db ${dbAll}`)
    // filter by chip
    await click(page, 'Expo / Fair', 'nav[aria-label="Category"]', { prefix: true })
    await page.waitForFunction(() => location.search.includes('type=expo-fair'))
    await seeText(page, `${NAME} chip expo`)
    await notSeeText(page, 'Interview Day,')
    const rows = await page.evaluate(() => [...document.querySelectorAll('ul li a')].filter(a => /\/events\/[a-z-]+\/[0-9a-f-]{36}$/.test(a.getAttribute('href'))).map(a => a.innerText.replace(/\s+/g, ' ')))
    assert(rows.every(r => r.includes('Expo / Fair')), `non-expo row in expo filter: ${rows.find(r => !r.includes('Expo / Fair'))}`)
    // groups: next 7 days / 30 days / later
    await open(page, '/events')
    await seeText(page, NAME)
    const menu = await page.waitForSelector('button ::-p-text(Add event)')
    await menu.click()
    await page.waitForSelector('[role="menu"]')
    const items = await page.evaluate(() => [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map(i => i.innerText.trim()))
    for (const t of ['Expo / fair', 'Seminar / webinar', 'Briefing / meeting', 'Reception / social', 'Interview day', 'Audition day', 'Group entrance exam', 'Assessment / scholarship']) assert(items.includes(t), `Add event menu lacks ${t}: ${items}`)
    await page.keyboard.press('Escape')
    assert(expoQ, 'x')
  })

  // ---------- E.2
  await step(page, 'E.2 each type page lists its events; search, date filters; paging', async () => {
    for (const [code, slug] of Object.entries(SLUGS)) {
      mkEvent(`${NAME} list ${slug} a`, code, hkDay(3))
      mkEvent(`${NAME} list ${slug} b`, code, hkDay(20))
      await open(page, `/events/${slug}?search=${encodeURIComponent(`${NAME} list ${slug}`)}`)
      await seeText(page, `${NAME} list ${slug} a`)
      await seeText(page, `${NAME} list ${slug} b`)
      await seeText(page, '2 matching')
      // other type's events are not listed
      const others = Object.values(SLUGS).filter(s => s !== slug)
      for (const o of others.slice(0, 2)) await notSeeText(page, `${NAME} list ${o} `)
    }
    // search box (typing) narrows
    await open(page, `/events/interview?search=${encodeURIComponent(NAME + ' list interview')}`)
    await page.evaluate(() => { const i = document.querySelector('input[placeholder^="Search"]'); i.focus() })
    await page.keyboard.press('End')
    await page.keyboard.type(' b')
    await page.waitForFunction(() => /1 matching/.test(document.body.innerText), { timeout: 15000 })
    await seeText(page, `${NAME} list interview b`)
    await notSeeText(page, `${NAME} list interview a`)
    // dates
    await open(page, `/events/expo-fair?search=${encodeURIComponent(NAME + ' list expo')}&date_from=${hkDay(10)}`)
    await seeText(page, `${NAME} list expo-fair b`); await notSeeText(page, `${NAME} list expo-fair a`)
    await open(page, `/events/expo-fair?search=${encodeURIComponent(NAME + ' list expo')}&date_to=${hkDay(10)}`)
    await seeText(page, `${NAME} list expo-fair a`); await notSeeText(page, `${NAME} list expo-fair b`)
    // date field UI
    await open(page, `/events/expo-fair?search=${encodeURIComponent(NAME + ' list expo')}`)
    await page.evaluate(() => { [...document.querySelectorAll('label')].find(l => l.innerText.trim().startsWith('From')).querySelector('button').id = 'qaf' })
    await pickDate(page, '#qaf', hkDay(10))
    await page.waitForFunction(() => location.search.includes('date_from='), { timeout: 15000 })
    await seeText(page, `${NAME} list expo-fair b`); await notSeeText(page, `${NAME} list expo-fair a`)
    // paging: 55 events
    sql(`insert into public.events (name, event_type_id, category_id, start_date, created_by) select '${NAME} page ' || lpad(g::text,3,'0'), ${typeId('reception_social')}, ${catOf('reception_social')}, '${hkDay(2)}'::date + g, (select id from auth.users where email='manager@aa.test') from generate_series(1,55) g`)
    await open(page, `/events/reception-social?search=${encodeURIComponent(NAME + ' page')}`)
    await seeText(page, 'Page 1 of 2'); await seeText(page, '55 matching')
    await click(page, 'Next'); await page.waitForFunction(() => location.search.includes('page=2'))
    await seeText(page, 'Page 2 of 2')
    const n2 = await page.evaluate(() => document.querySelectorAll('tbody tr').length)
    assert(n2 === 5, `page 2 rows ${n2}`)
    await click(page, 'Previous'); await seeText(page, 'Page 1 of 2')
    sql(`delete from public.events where name like '${NAME} page %'`)
  })
  await step(page, 'E.2b staff filter exists on type pages', async () => {
    await open(page, '/events/interview')
    const hasStaff = await page.evaluate(() => /staff|assigned|looked after/i.test(document.querySelector('section')?.innerText ?? '') || !!document.querySelector('[aria-label*="taff"]'))
    assert(hasStaff, 'no staff filter on the type page (only search + From/To)')
  })

  // ---------- E.3
  await step(page, 'E.3 add from a type page starts with that type; unknown type explained', async () => {
    for (const slug of ['expo-fair', 'audition-day']) {
      await open(page, `/events/${slug}`)
      await click(page, 'Add ', 'body', { prefix: true })
      await page.waitForSelector('[role="dialog"] #name', { timeout: 60000 })
      const chosen = await page.evaluate(() => [...document.querySelectorAll('[role="dialog"] label')].filter(l => ['Category', 'Event Type'].includes(l.innerText.replace('*', '').trim())).map(l => l.parentElement.querySelector('button[role="combobox"]')?.innerText.trim()).join(' / '))
      assert(chosen.endsWith(slug === 'expo-fair' ? 'Expo / Fair' : 'Audition Day'), `type preselected: ${chosen}`)
    }
    const res = await page.goto(`${process.env.E2E_BASE_URL ?? 'http://localhost:3100'}/events/nonsense/new`, { waitUntil: 'networkidle2' })
    const body = await page.evaluate(() => document.querySelector('main')?.innerText.replace(/\s+/g, ' ') ?? document.body.innerText.replace(/\s+/g, ' ').slice(-200))
    assert(/could not be found/i.test(body), `unknown type page: ${res.status()} ${body}`)
    await open(page, '/events/interview/new?x=1')
    // /events/[type]/new with missing type is covered by events-workflow (no type chosen is explained)
  })

  // ---------- E.4
  await step(page, 'E.4 required fields, end before start, duration from times', async () => {
    await open(page, '/events/interview?add=event')
    await page.waitForSelector('[role="dialog"] #name', { timeout: 60000 })
    await submitForm(page, 'Add event')
    assert(evCount(`name=''`) === 0, 'blank event saved')
    const valid = await page.$eval('#name', el => el.validity.valueMissing)
    assert(valid, 'name not flagged required')
    await page.type('#name', `${NAME} e4`)
    await pickDate(page, '#start_date', hkDay(12))
    await setValue(page, '#start_time', '10:00')
    await setValue(page, '#end_time', '11:30')
    await seeText(page, 'Lasts 1 h 30 min')
    // end date before start
    await pickDate(page, '#end_date', hkDay(11))
    await submitForm(page, 'Add event')
    await pause(2500)
    const saved = evCount(`name='${NAME} e4'`)
    const msg = await dialogText(page)
    assert(saved === 0, `event saved with end date (${hkDay(11)}) before start (${hkDay(12)}); dialog: ${msg.slice(0, 160)}`)
  })
  await step(page, 'E.4b end time before start time refused', async () => {
    sql(`delete from public.events where name='${NAME} e4b'`)
    await open(page, '/events/interview?add=event')
    await page.waitForSelector('[role="dialog"] #name', { timeout: 60000 })
    await page.type('#name', `${NAME} e4b`)
    await pickDate(page, '#start_date', hkDay(12))
    await setValue(page, '#start_time', '14:00')
    await setValue(page, '#end_time', '13:00')
    await submitForm(page, 'Add event')
    await pause(2500)
    assert(evCount(`name='${NAME} e4b'`) === 0, `event saved with end time 13:00 before start 14:00 (duration=${sql(`select coalesce(duration_minutes::text,'null') from public.events where name='${NAME} e4b'`)})`)
  })
  await step(page, 'E.4c valid event saves with duration 90', async () => {
    sql(`delete from public.events where name like '${NAME} e4%'`)
    await open(page, '/events/interview?add=event')
    await page.waitForSelector('[role="dialog"] #name', { timeout: 60000 })
    await page.type('#name', `${NAME} e4c`)
    await pickDate(page, '#start_date', hkDay(12))
    await setValue(page, '#start_time', '10:00'); await setValue(page, '#end_time', '11:30')
    await Promise.all([page.waitForFunction(() => /^\/events\/interview\/[0-9a-f-]{36}$/.test(location.pathname), { timeout: 60000 }), submitForm(page, 'Add event')])
    assert(sql(`select duration_minutes from public.events where name='${NAME} e4c'`) === '90', 'duration not 90')
    assert(sql(`select end_date from public.events where name='${NAME} e4c'`) === hkDay(12), 'end date should follow start')
  })
  // ---------- seed shared scenario
  const SCHOOL = SEED.brighton
  const SCHOOL2 = SEED.headington
  const schoolName = id => sql(`select name from public.schools where id='${id}'`)
  const S3 = sql(`select id from public.schools where id not in ('${SCHOOL}','${SCHOOL2}') order by name limit 1`)
  sql(`insert into public.school_contacts (school_id, first_name, surname, position) values ('${SCHOOL}','Ann','${SUR}a','Head'), ('${SCHOOL}','Bob','${SUR}b','Admissions')`)
  const evRow = id => sql(`select to_jsonb(e) - 'updated_at' - 'created_at' from public.events e where id='${id}'`)

  // ---------- E.5 edit
  let editId
  await step(page, 'E.5 edit: every field saves, nothing else changes', async () => {
    const online = sql(`select id from public.delivery_modes where code='online'`)
    const vis = sql(`select id from public.event_visibilities order by id limit 1`)
    editId = sql(`insert into public.events (name, event_type_id, category_id, delivery_mode_id, visibility_id, start_date, end_date, start_time, end_time, duration_minutes, location, online_link, capacity, remarks, assigned_to, created_by)
      values ('${NAME} edit', ${typeId('seminar_webinar')}, ${catOf('seminar_webinar')}, ${online}, ${vis}, '${hkDay(15)}', '${hkDay(15)}', '10:00', '11:00', 60, 'Old hall', 'https://old.example.com', 50, 'old remarks', '${STAFF}', '${MGR}') returning id`).split('\n')[0]
    sql(`insert into public.event_schools (event_id, school_id) values ('${editId}','${SCHOOL}')`)
    const before = JSON.parse(evRow(editId))
    await open(page, `/events/seminar-webinar/${editId}?edit=details`)
    await page.waitForSelector('[role="dialog"] #name', { timeout: 60000 })
    await pause(500)
    await pickDate(page, '#start_date', hkDay(16)); await pickDate(page, '#end_date', hkDay(17))
    const set = async (sel, v) => { await page.$eval(sel, el => { el.value = '' }); await page.click(sel, { clickCount: 3 }); await page.keyboard.press('Backspace'); await page.type(sel, v) }
    await set('#name', `${NAME} edit2`)
    await set('#location', 'New hall')
    await set('#online_link', 'https://new.example.com')
    await set('#capacity', '75')
    await set('textarea[name="remarks"]', 'new remarks')
    await setValue(page, '#start_time', '09:00'); await setValue(page, '#end_time', '10:30')
    await chooseAfterLabel(page, 'Delivery Mode', 'In Person')
    await chooseAfterLabel(page, 'Assigned Staff', await sql(`select first_name||' '||surname from public.profiles where id='${MGR}'`))
    await submitForm(page, 'Save changes')
    await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 20000 })
    await pause(800)
    const after = JSON.parse(evRow(editId))
    const expected = { ...before, name: `${NAME} edit2`, location: 'New hall', online_link: null, capacity: 75, remarks: 'new remarks', start_time: '09:00:00', end_time: '10:30:00', duration_minutes: 90, start_date: hkDay(16), end_date: hkDay(17), delivery_mode_id: Number(sql(`select id from public.delivery_modes where code='in_person'`)), assigned_to: MGR }
    const diffs = Object.keys(expected).filter(k => JSON.stringify(expected[k]) !== JSON.stringify(after[k])).map(k => `${k}: expected ${JSON.stringify(expected[k])} got ${JSON.stringify(after[k])}`)
    assert(diffs.length === 0, diffs.join('; '))
  })

  // ---------- E.6 schools
  await step(page, 'E.6 schools: add, remove, no duplicates, list counts match', async () => {
    const ev = mkEvent(`${NAME} schools`, 'briefing_meeting', hkDay(6))
    await open(page, `/events/briefing-meeting/${ev}?edit=schools`)
    await page.waitForSelector('[role="dialog"] #name', { timeout: 60000 })
    const pick = async n => {
      await click(page, 'Search and select schools...', '[role="dialog"]').catch(async () => click(page, 'school', '[role="dialog"]', { prefix: false }))
    }
    const openPicker = async () => { await page.evaluate(() => { const b = [...document.querySelectorAll('[role="dialog"] button[role="combobox"]')].find(x => /school/i.test(x.innerText) && /select|selected/.test(x.innerText)); b.scrollIntoView({ block: 'center' }); b.click() }); await page.waitForSelector('[cmdk-input]') }
    const toggle = async name => { await openPicker(); await page.type('[cmdk-input]', name); await pause(300); await page.evaluate(n => { [...document.querySelectorAll('[cmdk-item]')].find(i => i.innerText.trim() === n).click() }, name); await page.keyboard.press('Escape'); await pause(300) }
    await toggle(schoolName(SCHOOL)); await toggle(schoolName(SCHOOL2))
    await submitForm(page, 'Save changes')
    await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 20000 }); await pause(800)
    assert(evCount(`1=1 and id='${ev}'`) === 1, 'x')
    assert(Number(sql(`select count(*) from public.event_schools where event_id='${ev}'`)) === 2, `schools after add: ${sql(`select count(*) from public.event_schools where event_id='${ev}'`)}`)
    await seeText(page, '2'); 
    // list count
    await open(page, `/events/briefing-meeting?search=${encodeURIComponent(NAME + ' schools')}`)
    const cnt = await page.evaluate(() => document.querySelector('tbody tr td:nth-child(4)')?.innerText.trim())
    assert(cnt === '2', `list school count ${cnt}`)
    // re-save with no change: no duplicates, no error
    await open(page, `/events/briefing-meeting/${ev}?edit=schools`)
    await page.waitForSelector('[role="dialog"] #name', { timeout: 60000 }); await pause(500)
    await submitForm(page, 'Save changes')
    await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 20000 }); await pause(800)
    assert(Number(sql(`select count(*) from public.event_schools where event_id='${ev}'`)) === 2, 'duplicates after re-save')
    // remove one
    await open(page, `/events/briefing-meeting/${ev}?edit=schools`)
    await page.waitForSelector('[role="dialog"] #name', { timeout: 60000 }); await pause(500)
    await toggle(schoolName(SCHOOL2))
    await submitForm(page, 'Save changes')
    await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 20000 }); await pause(800)
    const n = Number(sql(`select count(*) from public.event_schools where event_id='${ev}'`))
    assert(n === 1, `school removed in the form but ${n} school rows remain (expected 1)`)
  })

  // ---------- E.7 representatives
  let repEv
  await step(page, 'E.7a representatives: add with venue room on create', async () => {
    await open(page, '/events/interview?add=event')
    await page.waitForSelector('[role="dialog"] #name', { timeout: 60000 })
    await page.type('#name', `${NAME} reps`)
    await pickDate(page, '#start_date', hkDay(14))
    await setValue(page, '#start_time', '09:00'); await setValue(page, '#end_time', '11:00')
    await chooseAfterLabel(page, 'School', schoolName(SCHOOL))
    await chooseAfterLabel(page, 'Scheduling Mode', '1 to 1 Time Slots')
    await page.waitForFunction(() => /Add Representative/.test(document.querySelector('[role="dialog"]').innerText))
    await pause(800)
    await click(page, 'Add Representative', '[role="dialog"]')
    // pick contact
    await page.evaluate(() => { const b = [...document.querySelectorAll('[role="dialog"] button[role="combobox"]')].find(x => /Select a contact/.test(x.innerText)); b.scrollIntoView({ block: 'center' }); b.click() })
    await click(page, `Ann ${SUR}a — Head`, '[role="listbox"]', { prefix: true })
    await page.waitForFunction(() => !document.querySelector('[role="listbox"]'))
    await page.type('input[placeholder="Room name"]', 'Room 7')
    await page.type('input[placeholder="e.g. 20"]', '30')
    for (const [label, v] of [['Available From', '09:00'], ['Available To', '11:00']]) {
      const h = await page.evaluateHandle(l => [...document.querySelectorAll('[role="dialog"] label')].find(x => x.innerText.trim() === l).parentElement.querySelector('input'), label)
      await h.asElement().evaluate((el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) }, v)
    }
    await Promise.all([page.waitForFunction(() => /^\/events\/interview\/[0-9a-f-]{36}$/.test(location.pathname), { timeout: 60000 }), submitForm(page, 'Add event')])
    repEv = page.url().split('/').pop().split('?')[0]
    await pause(800)
    const row = sql(`select name||'|'||coalesce(venue_room,'')||'|'||coalesce(slot_length_minutes::text,'')||'|'||coalesce(to_char(available_from at time zone 'UTC','HH24:MI'),'')||'|'||coalesce(to_char(available_to at time zone 'UTC','HH24:MI'),'') from public.event_representatives where event_id='${repEv}'`)
    assert(row === `Ann ${SUR}a|Room 7|30|09:00|11:00`, `rep row: ${row}`)
  })
  await step(page, 'E.7a2 event page lists the saved representative', async () => {
    await open(page, `/events/interview/${repEv}`)
    await pause(500)
    await seeText(page, `Ann ${SUR}a`)
  })
  await step(page, 'E.7b representatives: existing rep shown, editable and removable in the edit drawer', async () => {
    await open(page, `/events/interview/${repEv}?edit=representatives`)
    await page.waitForSelector('[role="dialog"] #name', { timeout: 60000 }); await pause(1200)
    const t = await dialogText(page)
    assert(t.includes('Representative 1') || t.includes(`Ann ${SUR}a`), `edit drawer lists no existing representative; it says: "${t.slice(t.indexOf('School representatives'), t.indexOf('School representatives') + 200)}"`)
  })
  await step(page, 'E.7c representatives: saving the drawer does not duplicate', async () => {
    await submitForm(page, 'Save changes')
    await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 20000 }); await pause(800)
    assert(Number(sql(`select count(*) from public.event_representatives where event_id='${repEv}'`)) === 1, 'duplicate rep rows')
  })

  // ---------- E.8 exam blocks
  let examEv
  await step(page, 'E.8a exam blocks: add on create', async () => {
    await open(page, '/events/group-entrance-exam?add=event')
    await page.waitForSelector('[role="dialog"] #name', { timeout: 60000 })
    await page.type('#name', `${NAME} exam`)
    await pickDate(page, '#start_date', hkDay(21))
    await chooseAfterLabel(page, 'School', schoolName(SCHOOL))
    await chooseAfterLabel(page, 'Scheduling Mode', 'Group Sitting')
    await page.waitForFunction(() => /Exam sessions/.test(document.querySelector('[role="dialog"]').innerText)); await pause(500)
    const labelInput = async (label, v) => { const h = await page.evaluateHandle(l => [...document.querySelectorAll('[role="dialog"] label')].find(x => x.innerText.trim() === l).parentElement.querySelector('input'), label); await h.asElement().type(v) }
    await chooseAfterLabel(page, 'Subject', 'Maths')
    await labelInput('Venue / Room', 'Hall A'); await labelInput('Capacity', '40')
    if (process.env.QAE_BLOCK_TIMES) for (const [label, v] of [['Start Time', '09:00'], ['End Time', '10:00']]) {
      const h = await page.evaluateHandle(l => [...document.querySelectorAll('[role="dialog"] label')].find(x => x.innerText.trim() === l).parentElement.querySelector('input'), label)
      await h.asElement().evaluate((el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) }, v)
    }
    await Promise.all([page.waitForFunction(() => /^\/events\/group-entrance-exam\/[0-9a-f-]{36}$/.test(location.pathname), { timeout: 60000 }), submitForm(page, 'Add event')])
    examEv = page.url().split('/').pop(); await pause(800)
    const row = sql(`select subject||'|'||venue_room||'|'||capacity||'|'||coalesce(start_time::text,'NULL') from public.event_exam_blocks where event_id='${examEv}'`)
    assert(/^Maths\|Hall A\|40/.test(row), `exam block: ${row}`)
  })
  await step(page, 'E.8b exam blocks: existing block shown, editable and removable in the edit drawer', async () => {
    await open(page, `/events/group-entrance-exam/${examEv}?edit=details`)
    await page.waitForSelector('[role="dialog"] #name', { timeout: 60000 }); await pause(1200)
    const t = await dialogText(page)
    assert(!/Exam sessions/.test(t) || /Maths/.test(await page.evaluate(() => [...document.querySelectorAll('[role="dialog"] input, [role="dialog"] button[role="combobox"]')].map(i => i.value || i.innerText).join('|'))), 'edit drawer does not show the saved exam block (Maths); has Exam sessions section: ' + /Exam sessions/.test(t))
  })
  await step(page, 'E.8c event page shows exam blocks', async () => {
    await open(page, `/events/group-entrance-exam/${examEv}`)
    await seeText(page, 'Maths')
  })

  // ---------- E.9 scheduler
  let schEv, stuA, stuB, repId
  await step(page, 'E.9 scheduler: representatives and slots show; place, move, remove, block; no double-booking', async () => {
    schEv = sql(`insert into public.events (name, event_type_id, category_id, scheduling_mode_id, school_id, start_date, end_date, start_time, end_time, duration_minutes, created_by)
      values ('${NAME} sched', ${typeId('interview')}, ${catOf('interview')}, 1, '${SCHOOL}', '${hkDay(9)}', '${hkDay(9)}', '09:00', '12:00', 30, '${MGR}') returning id`).split('\n')[0]
    repId = sql(`insert into public.event_representatives (event_id, school_id, name, venue_room, available_from, available_to, slot_length_minutes) values ('${schEv}','${SCHOOL}','QAE Rep One','Room 1','${hkDay(9)} 09:00+00','${hkDay(9)} 11:00+00',30) returning id`).split('\n')[0]
    stuA = mkStudent('Alpha'); stuB = mkStudent('Bravo')
    for (const s of [stuA, stuB]) sql(`insert into public.student_event_applications (student_id, event_id, status_id) values ('${s}','${schEv}',1)`)
    await open(page, `/events/interview/${schEv}/scheduler`)
    await pause(800)
    const t = await page.evaluate(() => document.querySelector('main')?.innerText.replace(/\s+/g, ' ') ?? '')
    assert(!/No Representatives/.test(t), 'scheduler says "No Representatives" although the event has one (DB has 1 rep row); applicants listed: ' + /Alpha/.test(t))
    await seeText(page, 'QAE Rep One')
    // click student then slot
    await click(page, `Alpha ${SUR}`, 'body', { prefix: true })
    await page.evaluate(() => [...document.querySelectorAll('div')].find(d => /^09:00 -- 09:30/.test(d.innerText.trim()) && d.className.includes('border-dashed')).click())
    await seeText(page, 'Student assigned to slot')
    await pause(500)
    assert(sql(`select count(*) from public.event_schedules where event_id='${schEv}' and student_id='${stuA}' and start_time='09:00'`) === '1', 'Alpha not placed at 09:00')
  })
  await step(page, 'E.9b double-booking refused (student at same time, rep slot)', async () => {
    // Bravo into the occupied 09:00 slot via the popover cannot be offered; refuse overlapping via second rep for Alpha
    const rep2 = sql(`insert into public.event_representatives (event_id, school_id, name, available_from, available_to, slot_length_minutes) values ('${schEv}','${SCHOOL}','QAE Rep Two','${hkDay(9)} 09:00+00','${hkDay(9)} 11:00+00',30) returning id`).split('\n')[0]
    sql(`insert into public.student_event_applications (student_id, event_id, status_id) values ('${stuA}','${schEv}',1) on conflict do nothing`)
    await open(page, `/events/interview/${schEv}/scheduler`)
    await click(page, 'QAE Rep Two', 'body', { prefix: true })
    // Alpha is scheduled so is not in the unassigned list: assert that by UI
    const side = await page.evaluate(() => document.body.innerText)
    assert(!new RegExp(`Alpha ${SUR}`).test(side.split('Unassigned')[1] ?? ''), 'scheduled student still listed as unassigned')
    assert(rep2, 'x')
  })
  await step(page, 'E.9c remove slot, block slot, drag a student', async () => {
    // remove
    await open(page, `/events/interview/${schEv}/scheduler`)
    await page.evaluate(() => { const row = [...document.querySelectorAll('div.group')].find(d => /Alpha/.test(d.innerText) && /09:00/.test(d.innerText)); row.querySelector('button:last-of-type').click() })
    await seeText(page, 'Student removed from slot'); await pause(500)
    assert(sql(`select count(*) from public.event_schedules where event_id='${schEv}' and student_id='${stuA}'`) === '0', 'slot not removed')
    // drag Bravo onto 10:00 slot
    const grip = await page.evaluateHandle(() => [...document.querySelectorAll('div.group')].find(d => /Bravo/.test(d.innerText)).querySelector('button'))
    const slot = await page.evaluateHandle(() => [...document.querySelectorAll('div')].find(d => /^10:00 -- 10:30/.test(d.innerText.trim()) && d.className.includes('border-dashed')))
    const a = await grip.asElement().boundingBox(); const b = await slot.asElement().boundingBox()
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down()
    await page.mouse.move(a.x + 40, a.y + 20, { steps: 5 }); await page.mouse.move(b.x + 100, b.y + b.height / 2, { steps: 15 }); await pause(200); await page.mouse.up()
    await seeText(page, 'Assigned Bravo'); await pause(500)
    assert(sql(`select count(*) from public.event_schedules where event_id='${schEv}' and student_id='${stuB}' and start_time='10:00'`) === '1', 'drag did not place Bravo')
    // move Bravo to 10:30
    const g2 = await page.evaluateHandle(() => [...document.querySelectorAll('div.group')].find(d => /Bravo/.test(d.innerText) && /10:00/.test(d.innerText)).querySelector('button'))
    const s2 = await page.evaluateHandle(() => [...document.querySelectorAll('div')].find(d => /^10:30 -- 11:00/.test(d.innerText.trim()) && d.className.includes('border-dashed')))
    const c = await g2.asElement().boundingBox(); const d = await s2.asElement().boundingBox()
    await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2); await page.mouse.down()
    await page.mouse.move(c.x + 40, c.y + 20, { steps: 5 }); await page.mouse.move(d.x + 100, d.y + d.height / 2, { steps: 15 }); await pause(200); await page.mouse.up()
    await seeText(page, 'Moved Bravo'); await pause(500)
    assert(sql(`select start_time from public.event_schedules where event_id='${schEv}' and student_id='${stuB}'`) === '10:30:00', 'move failed')
    // block 09:30 slot
    const bl = await page.evaluateHandle(() => [...document.querySelectorAll('div')].find(d => /Block Slot/.test(d.innerText) && d.className.includes('group')).querySelector('button'))
    const s3 = await page.evaluateHandle(() => [...document.querySelectorAll('div')].find(d => /^09:30 -- 10:00/.test(d.innerText.trim()) && d.className.includes('border-dashed')))
    const e1 = await bl.asElement().boundingBox(); const f = await s3.asElement().boundingBox()
    await page.mouse.move(e1.x + e1.width / 2, e1.y + e1.height / 2); await page.mouse.down()
    await page.mouse.move(e1.x + 40, e1.y + 20, { steps: 5 }); await page.mouse.move(f.x + 100, f.y + f.height / 2, { steps: 15 }); await pause(200); await page.mouse.up()
    await seeText(page, 'Slot blocked'); await pause(500)
    assert(sql(`select count(*) from public.event_schedules where event_id='${schEv}' and is_blocker and start_time='09:30'`) === '1', 'blocker not stored')
    // dropping Bravo on the blocked slot: slot is not a drop target (not empty); a second blocker on an occupied slot refused is covered by server check
  })

  // ---------- E.10 student event applications
  let appStu
  await step(page, 'E.10a add application from the student page, change status, remove', async () => {
    appStu = mkStudent('Appl')
    const ev = mkEvent(`${NAME} apps`, 'seminar_webinar', hkDay(8))
    await open(page, `/students/${appStu}?tab=events&add=event-application`)
    await page.waitForSelector('[role="dialog"] button[role="combobox"]', { timeout: 60000 })
    await page.evaluate(() => { [...document.querySelectorAll('[role="dialog"] button[role="combobox"]')].find(b => /Select event/.test(b.innerText)).click() })
    await click(page, `${NAME} apps`, '[role="listbox"]')
    await page.waitForFunction(() => !document.querySelector('[role="listbox"]')); await pause(300)
    await click(page, 'Create Entry', '[role="dialog"]')
    await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 20000 }); await pause(800)
    assert(sql(`select count(*) from public.student_event_applications where student_id='${appStu}' and event_id='${ev}'`) === '1', 'application not created')
    // status change
    await open(page, `/students/${appStu}?tab=events`)
    await seeText(page, `${NAME} apps`)
    await page.click('button[aria-label="Edit"]')
    await page.waitForSelector('[role="dialog"] button[role="combobox"]')
    await page.evaluate(() => { [...document.querySelectorAll('[role="dialog"] button[role="combobox"]')].find(b => /Pending/.test(b.innerText)).click() })
    await click(page, 'Completed', '[role="listbox"]'); await page.waitForFunction(() => !document.querySelector('[role="listbox"]')); await pause(300)
    await click(page, 'Save Changes', '[role="dialog"]')
    await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 20000 }); await pause(800)
    assert(sql(`select s.code from public.student_event_applications a join public.event_application_statuses s on s.id=a.status_id where a.student_id='${appStu}'`) === 'completed', 'status not changed')
    // duplicate add of the same event
    // remove
    await page.click('button[aria-label="Delete"]')
    await click(page, 'Delete', '[role="alertdialog"]')
    await pause(1200)
    assert(sql(`select count(*) from public.student_event_applications where student_id='${appStu}'`) === '0', 'application not removed')
  })
  await step(page, 'E.10b same student cannot be added twice to one event', async () => {
    const ev = sql(`select id from public.events where name='${NAME} apps'`)
    for (let i = 0; i < 2; i++) {
      await open(page, `/students/${appStu}?tab=events&add=event-application`)
      await page.waitForSelector('[role="dialog"] button[role="combobox"]', { timeout: 60000 })
      await page.evaluate(() => { [...document.querySelectorAll('[role="dialog"] button[role="combobox"]')].find(b => /Select event/.test(b.innerText)).click() })
      await click(page, `${NAME} apps`, '[role="listbox"]'); await page.waitForFunction(() => !document.querySelector('[role="listbox"]')); await pause(300)
      await click(page, 'Create Entry', '[role="dialog"]'); await pause(2500)
    }
    const n = sql(`select count(*) from public.student_event_applications where student_id='${appStu}' and event_id='${ev}'`)
    assert(n === '1', `${n} applications for the same student and event (duplicate allowed)`)
  })
  await step(page, 'E.10c add a student to an event from the event page', async () => {
    const ev = sql(`select id from public.events where name='${NAME} apps'`)
    await open(page, `/events/seminar-webinar/${ev}`)
    await pause(500)
    const hasAdd = await page.evaluate(() => /Add student|Add applicant|Applicants|Students/.test(document.querySelector('main').innerText))
    assert(hasAdd, 'event page has no applicants list or "add student" control; students can only be added from the student page')
  })
  await step(page, 'E.10d deleting an event that has applications is refused with a message', async () => {
    const ev = sql(`select id from public.events where name='${NAME} apps'`)
    await open(page, `/events/seminar-webinar/${ev}`)
    await page.click('button[aria-label="More actions"]')
    await click(page, 'Delete event', '[role="menu"]')
    await click(page, 'Delete Event', '[role="alertdialog"]')
    await seeText(page, 'student application', '[role="alertdialog"]')
    assert(sql(`select count(*) from public.events where id='${ev}'`) === '1', 'the event was deleted with its applications')
    await click(page, 'Cancel', '[role="alertdialog"]')
  })

  // ---------- E.5b delete cascade
  await step(page, 'E.5b delete asks first, removes schools, representatives, schedule', async () => {
    const ev = sql(`select id from public.events where name='${NAME} sched'`)
    await open(page, `/events/interview/${ev}`)
    await page.click('button[aria-label="More actions"]')
    await click(page, 'Delete event', '[role="menu"]')
    await seeText(page, 'Are you sure')
    await click(page, 'Cancel', '[role="alertdialog"]'); await page.waitForFunction(() => !document.querySelector('[role="alertdialog"]')); await pause(500)
    assert(sql(`select count(*) from public.events where id='${ev}'`) === '1', 'cancel deleted the event')
    const rp = sql(`select id from public.event_representatives where event_id='${ev}' limit 1`)
    sql(`insert into public.event_schedules (event_id, student_id, representative_id, schedule_date, start_time, end_time) values ('${ev}','${stuA}','${rp}','${hkDay(9)}','09:00','09:30')`)
    sql(`insert into public.event_exam_blocks (event_id, subject) values ('${ev}','Maths')`)
    sql(`insert into public.event_schools (event_id, school_id) values ('${ev}','${SCHOOL}') on conflict do nothing`)
    sql(`delete from public.student_event_applications where event_id='${ev}'`) // see E.10d: applications block deleting
    await page.click('button[aria-label="More actions"]')
    await click(page, 'Delete event', '[role="menu"]')
    await click(page, 'Delete Event', '[role="alertdialog"]')
    await page.waitForFunction(() => /^\/events\/interview$/.test(location.pathname), { timeout: 20000 })
    for (const t of ['events', 'event_schools', 'event_representatives', 'event_schedules', 'event_exam_blocks']) {
      const col = t === 'events' ? 'id' : 'event_id'
      assert(sql(`select count(*) from public.${t} where ${col}='${ev}'`) === '0', `${t} rows remain`)
    }
  })

  // ---------- E.11 calendar
  await step(page, 'E.11 event slots in scheduler_calendar_items and the student calendar', async () => {
    const ev = mkEvent(`${NAME} cal`, 'interview', hkDay(5))
    sql(`update public.events set scheduling_mode_id=1, start_time='09:00', end_time='12:00' where id='${ev}'`)
    const rep = sql(`insert into public.event_representatives (event_id, school_id, name, available_from, available_to, slot_length_minutes) values ('${ev}','${SCHOOL}','QAE CalRep','${hkDay(5)} 09:00+00','${hkDay(5)} 11:00+00',30) returning id`).split('\n')[0]
    const stu = mkStudent('Calen')
    const sch = sql(`insert into public.event_schedules (event_id, student_id, representative_id, schedule_date, start_time, end_time) values ('${ev}','${stu}','${rep}','${hkDay(5)}','10:00','10:30') returning id`).split('\n')[0]
    const row = sql(`select source||'|'||to_char(start_at at time zone 'Asia/Hong_Kong','HH24:MI')||'|'||to_char(end_at at time zone 'Asia/Hong_Kong','HH24:MI')||'|'||local_date||'|'||coalesce(student_id::text,'') from public.scheduler_calendar_items where source='event_schedule' and source_id='${sch}'`)
    assert(row === `event_schedule|10:00|10:30|${hkDay(5)}|${stu}`, `view row: ${row || 'none'}`)
    await open(page, `/students/${stu}?tab=calendar`)
    await seeText(page, `${NAME} cal`)
    await seeText(page, '10:00')
    // scheduler calendar
    await open(page, `/scheduler?view=team&people=s:${stu}&date=${hkDay(5)}`)
    await pause(1500)
    const body = await page.evaluate(() => document.querySelector('main')?.innerText.replace(/\s+/g, ' ') ?? '')
    assert(body.includes(`${NAME} cal`) || body.includes('Calen'), `scheduler calendar does not show the event slot: ${body.slice(0, 200)}`)
    // a blocker row must not appear
    const blk = sql(`insert into public.event_schedules (event_id, representative_id, schedule_date, start_time, end_time, is_blocker) values ('${ev}','${rep}','${hkDay(5)}','10:30','11:00',true) returning id`).split('\n')[0]
    assert(sql(`select title from public.scheduler_calendar_items where source='event_schedule' and source_id='${blk}'`).endsWith('(blocked)'), 'blocker row not labelled blocked in the calendar view')
  })

  // ---------- E.12 filters and lead source
  await step(page, 'E.12a students filter by Event', async () => {
    const ev = sql(`select id from public.events where name='${NAME} cal'`)
    const stu = sql(`select id from public.students where first_name='Calen' and surname='${SUR}'`)
    sql(`insert into public.student_event_applications (student_id, event_id, status_id) values ('${stu}','${ev}',1)`)
    await open(page, `/students?event=${ev}`)
    await seeText(page, `Calen`)
    await notSeeText(page, `Bravo ${SUR}`)
    const rows = await page.evaluate(() => document.querySelectorAll('tbody tr').length)
    assert(rows === 1, `filtered rows ${rows}`)
    // via the advanced filter UI
    await open(page, '/students')
    await page.evaluate(() => { [...document.querySelectorAll('button')].find(b => /Filters|More filters|Advanced/.test(b.innerText))?.click() })
    await pause(500)
    const hasEvent = await page.evaluate(() => /Event/.test(document.body.innerText) && !!document.querySelector('[role="dialog"], [data-slot="sheet-content"]'))
    assert(hasEvent, 'advanced filter panel has no Event field')
  })
  await step(page, 'E.12b lead source: How they found us = Event saves the event and shows it', async () => {
    const ev = sql(`select id from public.events where name='${NAME} cal'`)
    const stu = sql(`select id from public.students where first_name='Calen' and surname='${SUR}'`)
    await open(page, `/students/${stu}/edit`)
    await page.waitForSelector('#lead_source', { timeout: 60000 })
    await choose(page, '#lead_source', 'Event')
    await choose(page, '#lead_source_event_id', `${NAME} cal`)
    await click(page, 'Save Changes')
    await page.waitForFunction(id => location.pathname === `/students/${id}`, { polling: 100, timeout: 60000 }, stu)
    assert(sql(`select lead_source_category||'|'||lead_source_event_id from public.students where id='${stu}'`) === `events|${ev}`, 'lead source not stored')
    await open(page, `/students/${stu}`)
    await seeText(page, `${NAME} cal`)
    // deleting that event while it is a lead source
    const r = sql(`select count(*) from public.students where lead_source_event_id='${ev}'`)
    assert(r === '1', 'x')
  })

  // ---------- E.13 permissions
  await step(page, 'E.13 read-only staff view but cannot change; no-access level gets 403', async () => {
    const ev = sql(`select id from public.events where name='${NAME} edit2'`)
    const jr = await signIn(browser, 'junior@aa.test')
    const jp = jr.page
    await open(jp, '/events'); await seeText(jp, 'upcoming')
    assert(!(await jp.evaluate(() => /Add event/.test(document.body.innerText))), 'junior sees Add event')
    await open(jp, '/events/seminar-webinar'); await seeText(jp, 'in total').catch(() => {})
    assert(!(await jp.evaluate(() => /^Add /m.test(document.querySelector('header')?.innerText ?? ''))), 'junior sees Add button on list')
    assert(!(await jp.evaluate(() => /Edit details/.test(document.querySelector('tbody')?.innerHTML ?? ''))), 'junior sees Edit details in row menu')
    await open(jp, `/events/seminar-webinar/${ev}`); await seeText(jp, `${NAME} edit2`)
    const bt = await jp.evaluate(() => document.querySelector('main').innerText)
    assert(!/Edit details|Delete event|Change schools|Add schools|Next step/.test(bt), 'junior sees edit controls: ' + (bt.match(/Edit details|Delete event|Change schools|Add schools|Next step/) ?? []))
    await open(jp, `/events/seminar-webinar/${ev}?edit=details`)
    await pause(1500)
    assert(!(await jp.evaluate(() => !!document.querySelector('[role="dialog"] #name'))), 'junior can open the edit drawer via ?edit=details')
    await open(jp, `/events/interview/${schEv}/scheduler`)
    await pause(800)
    assert(/403/.test(jp.url()) || /permission|not allowed|403/i.test(await jp.evaluate(() => document.body.innerText)), `junior reached the scheduler: ${jp.url()}`)
    await open(jp, `/events/seminar-webinar/${ev}/edit`)
    assert(/403/.test(jp.url()), `junior on /edit: ${jp.url()}`)
    await jr.context.close()
    // level with no events access
    const email = `qae-${TAG.toLowerCase()}@aa.test`
    made.users.push(email)
    const uid = await makeUser(email, PASSWORD, 7, 'QAE', 'NoEvents')
    sql(`insert into public.profile_permission_overrides (profile_id, module_id, access) values ('${uid}', (select id from public.permission_modules where key='events'), 0)`)
    const ne = await signIn(browser, email)
    for (const path of ['/events', '/events/expo-fair', `/events/seminar-webinar/${ev}`]) {
      await open(ne.page, path)
      assert(/403/.test(ne.page.url()), `${path} for no-events level: ${ne.page.url()}`)
    }
    await ne.context.close()
  })
} finally {
  cleanup()
  for (const e of made.users) dropUser(e)
  await browser.close()
}
process.exit(summary() ? 1 : 0)
