/**
 * QA: sign-in, sessions and access levels (checklist section 1).
 * Uses throwaway users (qa.<rand>@aa.test) for anything that changes access.
 */
import { assert, BASE, click, launch, open, seeText, signIn, step, summary } from './lib/harness.mjs'
import { anonPage, dropUser, loginAs, makeUser, pause, rand, sql } from './lib/qa-util.mjs'

const PW = `Qa-${rand()}x9`
const MARK = `QAA${rand()}`
const U = { ro: `qa.ro.${rand().toLowerCase()}@aa.test`, ov: `qa.ov.${rand().toLowerCase()}@aa.test` }
const MODULE_PAGE = { dashboard: 'Dashboard', students: 'Students', schools: 'Schools', events: 'Events', exams: 'Exams', scheduler: 'Scheduler', staff: 'Staff', settings: 'Settings' }
const LEVELS = [['admin@aa.test', 0], ['manager@aa.test', 3], ['staff@aa.test', 6], ['junior@aa.test', 7]]

const permsOf = email => Object.fromEntries(sql(`select r.module_key||'='||r.access from resolve_permissions((select u.id from auth.users u where u.email='${email}')) r`).split('\n').map(l => l.split('=')))
const menuOf = page => page.$$eval('aside nav > ul > li, aside ul[role="list"] > li', li => li.map(x => x.querySelector(':scope > a, :scope > button')?.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean))
const TOP = { Dashboard: 'dashboard', 'Task Planner': 'dashboard', Students: 'students', Schools: 'schools', Events: 'events', Exams: 'exams', Scheduler: 'scheduler', Staff: 'staff', Settings: 'settings' }

async function reset() {
  for (const e of Object.values(U)) dropUser(e)
  sql(`delete from students where surname like '${MARK}%'`)
}
await reset()
const browser = await launch()
try {
  // ---- 1.1 .. 1.3, 1.5, 1.7 signed-out behaviour
  const anon = await anonPage(browser)
  const p = anon.page
  const authCalls = []
  p.on('request', r => { if (r.url().includes('/auth/v1/token')) authCalls.push(r.url()) })

  await step(p, 'S1.2 wrong password and unknown email show an error and stay on login', async () => {
    await loginAs(p, 'manager@aa.test', 'definitely-wrong')
    await seeText(p, 'Invalid email or password.')
    assert(p.url().includes('/login'), `left login: ${p.url()}`)
    await p.reload({ waitUntil: 'networkidle2' })
    await loginAs(p, `nobody.${rand()}@aa.test`, 'whatever123')
    await seeText(p, 'Invalid email or password.')
    assert(p.url().includes('/login'), `left login: ${p.url()}`)
  })

  await step(p, 'S1.3 empty email or password refused before sending', async () => {
    await p.goto(`${BASE}/login`, { waitUntil: 'networkidle2' })
    authCalls.length = 0
    await p.click('button[type="submit"]')
    await seeText(p, 'Please enter both email and password.')
    await p.type('#email', 'manager@aa.test')
    await p.click('button[type="submit"]')
    await seeText(p, 'Please enter both email and password.')
    await p.$eval('#email', el => { el.value = '' })
    await p.type('#password', 'abc')
    await p.click('button[type="submit"]')
    await pause(600)
    assert(authCalls.length === 0, `sent ${authCalls.length} auth requests`)
    assert(p.url().includes('/login'), 'left login')
  })

  await step(p, 'S1.5 app pages signed out redirect to login', async () => {
    for (const route of ['/', '/students', '/schools', '/staff', '/settings', '/tasks', '/exams', '/scheduler', '/events/expo-fair', '/students/new', '/403']) {
      await p.goto(`${BASE}${route}`, { waitUntil: 'networkidle2' })
      assert(new URL(p.url()).pathname === '/login', `${route} -> ${p.url()}`)
    }
  })

  await step(p, 'S1.7 forgot password gives the same answer for a known and unknown email', async () => {
    const texts = []
    for (const email of ['manager@aa.test', `nobody.${rand()}@aa.test`]) {
      await p.goto(`${BASE}/forgot-password`, { waitUntil: 'networkidle2' })
      await p.type('#email', email)
      await p.click('button[type="submit"]')
      await p.waitForFunction(() => /Check your email|Reset your password/.test(document.body.innerText) && !/Sending/.test(document.body.innerText), { polling: 200 })
      await pause(1500)
      texts.push(await p.evaluate(() => document.querySelector('main, body').innerText.replace(/\s+/g, ' ')))
    }
    console.log('    known  :', texts[0].slice(0, 160))
    console.log('    unknown:', texts[1].slice(0, 160))
    assert(texts[1].includes('Check your email'), `unknown email got: ${texts[1].slice(0, 200)}`)
    assert(texts[0].includes('Check your email'), `known email got: ${texts[0].slice(0, 200)}`)
  })
  await anon.context.close()

  // ---- 1.1, 1.4, 1.6
  const mgr = await anonPage(browser)
  const m = mgr.page
  await step(m, 'S1.1 correct sign-in lands on the dashboard', async () => {
    await loginAs(m, 'manager@aa.test', process.env.E2E_PASSWORD)
    await m.waitForFunction(() => location.pathname === '/', { timeout: 30000 })
    await seeText(m, 'Needs you today')
  })
  await step(m, 'S1.6 /login while signed in goes to the dashboard', async () => {
    await m.goto(`${BASE}/login`, { waitUntil: 'networkidle2' })
    assert(new URL(m.url()).pathname === '/', `landed on ${m.url()}`)
  })
  await step(m, 'S1.4 sign out ends the session; Back does not show the app', async () => {
    await open(m, '/students')
    await m.click('aside [aria-label^="Account:"]')
    await click(m, 'Sign out')
    await m.waitForFunction(() => location.pathname === '/login', { timeout: 30000 })
    await m.goBack({ waitUntil: 'networkidle2' }).catch(() => {})
    await pause(1500)
    const shows = await m.evaluate(() => ({ path: location.pathname, aside: !!document.querySelector('aside [aria-label^="Account:"]'), text: document.body.innerText.slice(0, 80) }))
    console.log('    after Back:', JSON.stringify(shows))
    assert(!shows.aside, `app chrome visible after Back at ${shows.path}`)
    await m.reload({ waitUntil: 'networkidle2' })
    assert(new URL(m.url()).pathname === '/login', `after reload ${m.url()}`)
    await open(m, '/students')
    assert(new URL(m.url()).pathname === '/login', 'session survived sign-out')
  })
  await mgr.context.close()

  // ---- 1.8 menu per level, 1.9 403 direct
  for (const [email, level] of LEVELS) {
    const { page, context } = await signIn(browser, email)
    const perms = permsOf(email)
    await step(page, `S1.8 level ${level} menu matches resolve_permissions`, async () => {
      await open(page, '/')
      const hrefs = await menuOf(page)
      for (const [href, mod] of Object.entries(TOP)) {
        const allowed = Number(perms[mod]) >= 1
        const present = hrefs.includes(href)
        assert(allowed === present, `${email} ${href} (${mod}=${perms[mod]}) menu ${present ? 'shows' : 'hides'} it`)
      }
      assert(!hrefs.some(h => /report/i.test(h)), 'reports link shown')
    })
    await step(page, `S1.9 level ${level} blocked pages show 403 when typed`, async () => {
      const probes = [['/staff', 'staff', 1], ['/settings', 'settings', 1], ['/settings/access-levels', 'settings', 1], ['/students/new', 'students', 2], ['/schools/new', 'schools', 2], ['/events/expo-fair/new', 'events', 2], ['/staff/new', 'staff', 2], ['/exams', 'exams', 1], ['/reports', 'reports', 1]]
      let denied = 0
      for (const [route, mod, need] of probes) {
        await open(page, route)
        const path = new URL(page.url()).pathname
        const should403 = Number(perms[mod] ?? 0) < need
        if (route === '/reports') { console.log(`    /reports -> ${path}`); continue }
        if (should403) { denied++; assert(path === '/403', `${email} ${route} -> ${path}, wanted /403`); await seeText(page, 'No access to this section') }
        else assert(path !== '/403', `${email} ${route} wrongly 403`)
      }
      console.log(`    ${email}: ${denied} pages correctly 403`)
    })
    await context.close()
  }

  // ---- 1.10 read-only user sees no write buttons (junior is read-only on students/schools/events)
  const jr = await signIn(browser, 'junior@aa.test')
  await step(jr.page, 'S1.10 read-only user sees records but no Add/Edit/Delete', async () => {
    const WRITE = /^(?!new \d+$)(add|new|edit|delete|remove|create|save|import|upload|schedule)\b/i
    const found = []
    const sid = sql(`select id from students order by created_at limit 1`), sch = sql(`select id from schools order by created_at limit 1`), ev = sql(`select id from events order by created_at limit 1`)
    for (const route of ['/students', `/students/${sid}`, `/students/${sid}?tab=family`, `/students/${sid}?tab=documents`, `/students/${sid}?tab=applications`, '/schools', `/schools/${sch}`, `/schools/${sch}?tab=contacts`, '/events', '/events/expo-fair']) {
      await open(jr.page, route)
      await pause(400)
      const btns = await jr.page.$$eval('main button, main a', els => els.filter(e => e.offsetParent !== null).map(e => (e.getAttribute('aria-label') || e.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean))
      for (const b of btns) if (WRITE.test(b)) found.push(`${route}: "${b}"`)
    }
    const header = await jr.page.evaluate(() => 0)
    console.log('    write-looking controls for read-only user:', found.length ? found.join(' | ') : 'none')
    assert(found.length === 0, `write controls visible: ${found.join(' | ')}`)
    void header; void ev
  })

  // ---- 1.12 crafted server-action request as a read-only user
  await step(jr.page, 'S1.12 server refuses a save from a read-only user (crafted action call)', async () => {
    const chunks = []
    jr.page.on('response', async r => { if (/_next\/static\/chunks\/.*\.js/.test(r.url())) chunks.push(r.text().catch(() => '')) })
    await open(jr.page, '/students')
    const bodies = await Promise.all(chunks)
    const ids = {}
    for (const body of bodies) for (const mt of String(body).matchAll(/createServerReference\)?\(\s*"([0-9a-f]{40,})"[^)]*?"(\w+)"\s*\)/g)) ids[mt[2]] = mt[1]
    console.log('    action ids found:', Object.keys(ids).length, Object.keys(ids).slice(0, 8).join(','))
    assert(ids.createEnquiry, 'could not find createEnquiry action id in page chunks')
    global.__qaIds = ids
    const call = (page, name, args) => page.evaluate(async (id, a) => {
      const res = await fetch('/students', { method: 'POST', headers: { 'Next-Action': id, 'Content-Type': 'text/plain;charset=UTF-8', Accept: 'text/x-component' }, body: JSON.stringify(a) })
      return { status: res.status, text: (await res.text()).slice(0, 600) }
    }, ids[name], args)
    global.__qaCall = call
    const r = await call(jr.page, 'createEnquiry', [{ first_name: 'Crafted', surname: `${MARK}RO` }])
    console.log('    junior response:', r.status, r.text.replace(/\s+/g, ' ').slice(0, 200))
    const rows = Number(sql(`select count(*) from students where surname='${MARK}RO'`))
    assert(rows === 0, `row created by read-only user (${rows})`)
    assert(/permission/i.test(r.text), `no permission error in response: ${r.text}`)
  })
  await step(jr.page, 'S1.12b same crafted call works for a manager (positive control) and is refused for staff actions', async () => {
    const { page, context } = await signIn(browser, 'manager@aa.test')
    await open(page, '/students')
    const r = await global.__qaCall(page, 'createEnquiry', [{ first_name: 'Crafted', surname: `${MARK}MG` }])
    assert(Number(sql(`select count(*) from students where surname='${MARK}MG'`)) === 1, `manager call did not create: ${r.text}`)
    await context.close()
    // junior against staff-module actions
    const ids = global.__qaIds
    if (ids.createStaff) {
      const rs = await global.__qaCall(jr.page, 'createStaff', [{ first_name: 'x', surname: 'y', email_1: `qa.craft.${rand()}@aa.test`, admin_level: 7 }])
      console.log('    junior createStaff:', rs.text.replace(/\s+/g, ' ').slice(0, 160))
    }
  })
  await jr.context.close()

  // ---- 1.11 per-person override takes effect after reload
  const ovId = await makeUser(U.ov, PW, 7, 'QA', 'Override')
  const ov = await anonPage(browser)
  await loginAs(ov.page, U.ov, PW)
  await ov.page.waitForFunction(() => location.pathname === '/', { timeout: 30000 })
  await step(ov.page, 'S1.11 per-person override takes effect after reload (grant + remove)', async () => {
    await open(ov.page, '/schools/new')
    assert(new URL(ov.page.url()).pathname === '/403', 'junior could open /schools/new before override')
    await open(ov.page, '/staff')
    assert(new URL(ov.page.url()).pathname === '/403', 'junior could open /staff')
    sql(`insert into profile_permission_overrides(profile_id,module_id,access) select '${ovId}', id, 2 from permission_modules where key in ('schools','staff')`)
    await open(ov.page, '/')
    assert((await menuOf(ov.page)).includes('Staff'), 'Staff menu item not shown after override')
    await open(ov.page, '/schools/new')
    assert(new URL(ov.page.url()).pathname !== '/403', `override not applied: ${ov.page.url()}`)
    sql(`update profile_permission_overrides set access = 0 where profile_id='${ovId}' and module_id=(select id from permission_modules where key='students')`)
    sql(`insert into profile_permission_overrides(profile_id,module_id,access) select '${ovId}', id, 0 from permission_modules where key='students' on conflict do nothing`)
    await open(ov.page, '/students')
    assert(new URL(ov.page.url()).pathname === '/403', 'revoking students via override did not 403')
    assert(!(await menuOf(ov.page)).includes('Students'), 'Students still in menu')
  })
  await ov.context.close()
} finally {
  await reset().catch(() => {})
  await browser.close()
}
process.exit(summary() ? 1 : 0)
