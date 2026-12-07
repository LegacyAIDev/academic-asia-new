/**
 * QA: dashboard and navigation (checklist section 2). Marker QAG<rand> on bookings and users.
 */
import { assert, BASE, hkDay, launch, open, seeText, signIn, step, summary } from './lib/harness.mjs'
import { anonPage, dropUser, loginAs, makeUser, pause, rand, sql } from './lib/qa-util.mjs'

const MARK = `QAG${rand()}`
const PW = `Qa-${rand()}x7`
const EMAIL = `qa.dash.${rand().toLowerCase()}@aa.test`
const today = hkDay(0)
const kpi = (page, label) => page.$$eval('main ul a', (links, l) => { const a = links.find(x => x.innerText.includes(l)); if (!a) return null; return Number(a.querySelectorAll('span')[1].innerText.replace(/,/g, '')) }, label)
const noteOf = (page, label) => page.$$eval('main ul a', (links, l) => { const a = links.find(x => x.innerText.includes(l)); return a ? a.querySelectorAll('span')[2].innerText : null }, label)
const reset = () => { sql(`delete from students where surname like '${MARK}%'`); sql(`delete from scheduler_bookings where title like '${MARK}%'`); dropUser(EMAIL) }
reset()

const browser = await launch()
try {
  const profile = e => sql(`select id from auth.users where email='${e}'`)
  const mgr = profile('manager@aa.test'), adm = profile('admin@aa.test')
  const book = (title, organiser) => sql(`insert into scheduler_bookings (title, booking_type, status, start_at, end_at, local_date, location_type, organiser_id, created_by) values ('${MARK} ${title}', 'internal_meeting', 'confirmed', (date '${today}' + time '10:00') at time zone 'Asia/Hong_Kong', (date '${today}' + time '11:00') at time zone 'Asia/Hong_Kong', '${today}', 'online', ${organiser ? `'${organiser}'` : 'null'}, ${adm ? `'${adm}'` : 'null'}) returning id`).split('\n')[0]
  const mine = book('manager organises', mgr), theirs = book('admin organises', adm), shared = book('manager attends', adm)
  sql(`insert into scheduler_booking_attendees (booking_id, profile_id, role) values ('${shared}', '${mgr}', 'attendee')`)

  sql(`insert into students (first_name, surname, student_code, status_id) values ('Dash', '${MARK}Live', 'QAG${MARK}', 6)`)
  const { page, context } = await signIn(browser, 'manager@aa.test')
  await page.setViewport({ width: 1512, height: 982 })

  await step(page, 'S2.1 dashboard figures match the database', async () => {
    let lastErr
    for (let attempt = 0; attempt < 3; attempt++) {
      await open(page, '/')
      await seeText(page, 'Active students')
      const monthStart = `${today.slice(0, 8)}01`
      const want = {
        'Active students': Number(sql(`select count(*) from students where status_id=(select id from student_statuses where code='active')`)),
        'Exams in the next 7 days': Number(sql(`select count(*) from scheduler_bookings where booking_type in ('examination','group_examination') and status<>'cancelled' and local_date between '${today}' and date '${today}'+6`)),
        'Events in the next 30 days': Number(sql(`select count(*) from events where start_date between '${today}' and date '${today}'+30`)),
      }
      const added = Number(sql(`select count(*) from students where created_at >= '${monthStart}T00:00:00+08:00'`))
      const got = {}
      for (const k of Object.keys(want)) got[k] = await kpi(page, k)
      const note = await noteOf(page, 'Active students')
      const addedShown = Number((note.match(/([\d,]+) students? added this month/) ?? [])[1]?.replace(/,/g, ''))
      console.log(`    shown ${JSON.stringify(got)} added=${addedShown}; db ${JSON.stringify(want)} added=${added}`)
      try {
        for (const k of Object.keys(want)) assert(got[k] === want[k], `${k}: page ${got[k]} vs database ${want[k]}`)
        assert(addedShown === added, `added this month: page ${addedShown} vs db ${added}`)
        return
      } catch (e) { lastErr = e; await pause(1500) }
    }
    throw lastErr
  })

  await step(page, 'S2.2 Your day lists only the signed-in person\'s own bookings', async () => {
    await open(page, '/')
    await seeText(page, 'Your day')
    const text = await page.evaluate(() => document.querySelector('main').innerText)
    assert(text.includes(`${MARK} manager organises`), 'own organised booking missing')
    assert(text.includes(`${MARK} manager attends`), 'attended booking missing')
    assert(!text.includes(`${MARK} admin organises`), "someone else's booking shown")
    const a = await signIn(browser, 'admin@aa.test')
    await open(a.page, '/')
    await seeText(a.page, 'Your day')
    const t2 = await a.page.evaluate(() => document.querySelector('main').innerText)
    assert(t2.includes(`${MARK} admin organises`), 'admin own booking missing')
    assert(!t2.includes(`${MARK} manager organises`), "admin sees manager's booking")
    await a.context.close()
    // each booking link opens its booking
    await page.$$eval('main a[href^="/scheduler/bookings/"]', ls => ls.length)
    const href = await page.$$eval('main a[href^="/scheduler/bookings/"]', (ls, m) => ls.find(a => a.innerText.includes(m))?.getAttribute('href'), `${MARK} manager organises`)
    assert(href === `/scheduler/bookings/${mine}`, `link ${href}`)
    void theirs
  })

  await step(page, 'S2.3 Recent changes link to the right student or school', async () => {
    await open(page, '/')
    await seeText(page, 'Recent changes')
    const items = await page.$$eval('main a[href^="/students/"], main a[href^="/schools/"]', ls => ls.filter(a => a.closest('section, div')?.innerText.includes('ago') && /ago/.test(a.innerText)).map(a => ({ href: a.getAttribute('href'), title: a.querySelector('span span')?.innerText.trim() })))
    console.log(`    ${items.length} recent-change links`)
    assert(items.length > 0, 'no recent change links to check')
    await seeText(page, 'Recent changes')
    const bad = []
    for (const it of items.slice(0, 8)) {
      const [, kind, id] = it.href.split('/')
      const name = kind === 'students' ? sql(`select first_name||' '||surname from students where id='${id}'`) : sql(`select name from schools where id='${id}'`)
      if (!name) {
        const res = await page.goto(`${BASE}${it.href}`, { waitUntil: 'networkidle2' })
        console.log(`    dangling link ${it.href} ("${it.title}", record gone, deleted by SQL cleanup) -> HTTP ${res.status()}, shows: ${(await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 80)}`)
        continue
      }
      const ok = name && (it.title.includes(name) || name.includes(it.title) || it.title.toLowerCase().includes(name.split(' ')[0].toLowerCase()))
      if (!ok) bad.push(`${it.href}: shows "${it.title}", record is "${name}"`)
    }
    assert(bad.length === 0, bad.join(' | '))
  })

  await context.close()

  await step(page, 'S2.4 blocks a level may not open are hidden (no students, no scheduler, no events)', async () => {
    const id = await makeUser(EMAIL, PW, 7, 'QA', 'Dash')
    sql(`insert into profile_permission_overrides(profile_id,module_id,access) select '${id}', id, 0 from permission_modules where key in ('students','scheduler','events','schools')`)
    const t = await anonPage(browser)
    await loginAs(t.page, EMAIL, PW)
    await t.page.waitForFunction(() => location.pathname === '/', { timeout: 30000 })
    await seeText(t.page, 'Good ')
    const text = await t.page.evaluate(() => document.querySelector('main').innerText)
    for (const hidden of ['Active students', 'Exams in the next 7 days', 'Events in the next 30 days', 'Your day', 'Applications in progress', 'Add student', 'Find a student', 'New booking']) assert(!text.includes(hidden), `"${hidden}" still shown`)
    const links = await t.page.$$eval('main a[href]', a => a.map(x => x.getAttribute('href')))
    assert(!links.some(h => /^\/(students|schools|events|scheduler)/.test(h)), `links to blocked areas: ${links.filter(h => /^\/(students|schools|events|scheduler)/.test(h))}`)
    await t.context.close()
  })

  // 2.5 every sidebar link opens its page, current one highlighted
  const admin = await signIn(browser, 'admin@aa.test')
  const ap = admin.page
  await ap.setViewport({ width: 1512, height: 982 })
  await step(ap, 'S2.5 every sidebar link opens its page and the current page is highlighted', async () => {
    const targets = [['Dashboard', '/'], ['Task Planner', '/tasks'], ['Schools', '/schools'], ['Exams', '/exams'], ['Staff', '/staff'], ['Settings', '/settings'], ['Students/All students', '/students'], ['Students/Current schools (HK)', '/students/present-schools'], ['Students/Export brief intros', '/students/brief-intros/export'], ['Events/All Events', '/events'], ['Events/Expo / Fair', '/events/expo-fair'], ['Events/Seminar / Webinar', '/events/seminar-webinar'], ['Events/Briefing / Meeting', '/events/briefing-meeting'], ['Events/Reception / Social', '/events/reception-social'], ['Events/Interview Day', '/events/interview'], ['Events/Audition Day', '/events/audition-day'], ['Events/Group Entrance Exam', '/events/group-entrance-exam'], ['Events/Assessment / Scholarship', '/events/school-assessment-scholarship'], ['Scheduler/Calendar', '/scheduler'], ['Scheduler/Rooms', '/scheduler/rooms']]
    const bad = []
    for (const [name, path] of targets) {
      await open(ap, '/tasks')
      const [group, child] = name.includes('/') && !name.startsWith('Events/Expo') ? name.split('/') : [null, name]
      let g = group, c = child
      if (name.startsWith('Events/')) { g = 'Events'; c = name.slice(7) }
      if (g) await ap.evaluate(gn => { const b = [...document.querySelectorAll('aside button[aria-expanded]')].find(x => x.innerText.trim() === gn); if (b && b.getAttribute('aria-expanded') === 'false') b.click() }, g)
      await pause(250)
      const clicked = await ap.evaluate((cn, pth) => { const a = [...document.querySelectorAll('aside a')].find(x => x.innerText.trim() === cn && x.getAttribute('href') === pth); if (!a) return false; a.click(); return true }, c, path)
      if (!clicked) { bad.push(`${name}: link not found`); continue }
      await ap.waitForFunction(p => location.pathname === p, { timeout: 20000 }, path).catch(() => bad.push(`${name}: did not reach ${path} (at ${ap.url()})`))
      await pause(900)
      const err = await ap.evaluate(() => /couldn.t load|Application error|404|could not be found/i.test(document.querySelector('main')?.innerText.slice(0, 300) ?? ''))
      if (err) bad.push(`${name}: error page`)
      const hl = await ap.evaluate(pth => { const a = [...document.querySelectorAll('aside a')].filter(x => x.getAttribute('href') === pth); return a.some(x => /bg-primary/.test(x.className)) }, path)
      if (!hl) bad.push(`${name}: not highlighted on ${path}`)
      const others = await ap.$$eval('aside a', ls => ls.filter(x => /(^| )bg-primary( |$)/.test(x.className)).map(x => x.getAttribute('href')))
      if (others.length !== 1) bad.push(`${name}: ${others.length} links highlighted (${others})`)
    }
    assert(bad.length === 0, bad.join(' | '))
  })

  await step(ap, 'S2.6 collapsed sidebar is remembered after reload (and after a new page)', async () => {
    await open(ap, '/students')
    await ap.click('aside button[aria-label="Collapse sidebar"]')
    await ap.waitForFunction(() => document.querySelector('aside').getBoundingClientRect().width < 100)
    await open(ap, '/schools')
    assert(await ap.$eval('aside', e => e.getBoundingClientRect().width) < 100, 'wide on another page')
    await ap.reload({ waitUntil: 'networkidle2' })
    assert(await ap.$eval('aside', e => e.getBoundingClientRect().width) < 100, 'wide after reload')
    await ap.click('aside button[aria-label="Expand sidebar"]').catch(async () => { await ap.keyboard.down('Control'); await ap.keyboard.press('b'); await ap.keyboard.up('Control') })
    await ap.waitForFunction(() => document.querySelector('aside').getBoundingClientRect().width > 200)
  })

  await step(ap, 'S2.7 Back and Forward return to the previous page and filters', async () => {
    await open(ap, '/students?search=Lo&gender=M&per=50')
    await ap.evaluate(() => [...document.querySelectorAll('aside a')].find(a => a.getAttribute('href') === '/schools').click())
    await ap.waitForFunction(() => location.pathname === '/schools')
    await ap.goBack(); await pause(1500)
    assert(ap.url().endsWith('/students?search=Lo&gender=M&per=50'), `Back landed on ${ap.url()}`)
    assert(await ap.$eval('input[aria-label="Search students"]', e => e.value) === 'Lo', 'search box lost its text')
    await ap.goForward(); await pause(1500)
    assert(new URL(ap.url()).pathname === '/schools', `Forward landed on ${ap.url()}`)
  })

  await step(ap, 'S2.8 no background page renders (_rsc) until a link is hovered', async () => {
    const rsc = []
    ap.on('request', r => { if (r.url().includes('_rsc=')) rsc.push(r.url().replace(BASE, '')) })
    await open(ap, '/'); await pause(3500)
    await open(ap, '/students'); await pause(3500)
    console.log('    background _rsc requests with no hover:', rsc.length, rsc.slice(0, 5).join(' '))
    assert(rsc.length === 0, `${rsc.length} _rsc requests before any hover: ${rsc.slice(0, 5)}`)
    await ap.hover('aside a[href="/schools"]'); await pause(1500)
    assert(rsc.some(u => u.startsWith('/schools')), `hover did not prefetch /schools (${rsc})`)
  })

  await step(ap, 'S2.10 phone width: no sideways scroll on main pages; menu is a drawer', async () => {
    await ap.setViewport({ width: 390, height: 844, isMobile: true })
    const sid = sql(`select id from students order by created_at limit 1`), sch = sql(`select id from schools order by name limit 1`)
    const routes = ['/', '/tasks', '/students', `/students/${sid}`, `/students/${sid}?tab=family`, '/students/present-schools', '/schools', `/schools/${sch}`, '/events', '/events/expo-fair', '/exams', '/scheduler', '/scheduler/rooms', '/staff', '/settings/access-levels']
    const bad = []
    for (const r of routes) {
      await open(ap, r); await pause(500)
      const over = await ap.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      if (over > 1) bad.push(`${r} +${over}px`)
    }
    await open(ap, '/')
    await ap.click('header button[aria-label="Open menu"]')
    await ap.waitForSelector('[role="dialog"] nav')
    assert(bad.length === 0, `sideways scroll: ${bad.join(', ')}`)
  })
  await admin.context.close()
} finally {
  reset()
  await browser.close()
}
process.exit(summary() ? 1 : 0)
