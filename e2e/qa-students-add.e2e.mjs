/**
 * QA: adding students (checklist section 4): the Add menu, quick enquiry rules, cancel/Escape,
 * double click, Chinese and very long names, the full form, registration link edge cases and
 * student codes under concurrent adds. Marker: surname QAF<rand>.
 */
import { assert, choose, click, launch, open, seeText, signIn, step, summary } from './lib/harness.mjs'
import { pause, rand, sql } from './lib/qa-util.mjs'

const MARK = `QAF${rand()}`
const D = '[role="dialog"]'
const one = q => sql(q)
const reset = () => {
  sql(`delete from students where surname like '${MARK}%' or first_name like '${MARK}%'`)
  sql(`delete from registration_links where note like '${MARK}%'`)
}
reset()

async function openEnquiry(page) {
  await open(page, '/students?add=enquiry')
  await page.waitForSelector(`${D} #enquiry-first-name`)
  await pause(500)
}
const pick = async (page, sel, text) => choose(page, `${D} ${sel}`, text)

const browser = await launch()
try {
  const { page } = await signIn(browser, 'manager@aa.test')

  await step(page, 'S4.1 Add student offers Add enquiry / Add new student on Students and on the dashboard', async () => {
    for (const route of ['/students', '/']) {
      await open(page, route)
      await click(page, 'Add student', 'main')
      await seeText(page, 'Add enquiry', '[role="menu"]')
      await seeText(page, 'Add new student', '[role="menu"]')
      await page.keyboard.press('Escape')
    }
  })

  await step(page, 'S4.2 enquiry with a parent: Enquiry + code, parent contact has phone and email', async () => {
    await openEnquiry(page)
    await page.type(`${D} #enquiry-first-name`, 'Mia')
    await page.type(`${D} #enquiry-surname`, `${MARK}A`)
    await page.type(`${D} #enquiry-parent-name`, 'Mrs Chan')
    await pick(page, '#enquiry-relationship', 'Mother')
    await page.type(`${D} input[type="tel"]`, '91234567')
    await page.type(`${D} #enquiry-email`, 'mrs.chan@example.com')
    await click(page, 'Add enquiry', D)
    await page.waitForFunction(() => /^\/students\/[0-9a-f-]{36}$/.test(location.pathname), { timeout: 30000 })
    const row = one(`select st.code||'|'||(s.student_code ~ '^S[0-9]+$')||'|'||coalesce(s.mobile,'-')||'|'||coalesce(s.email,'-') from students s join student_statuses st on st.id=s.status_id where s.surname='${MARK}A'`)
    assert(row === 'enquiry|true|-|-', `student: ${row}`)
    const c = one(`select c.first_name||'|'||coalesce(c.mobile,'-')||'|'||coalesce(c.email_1,'-') from student_contacts c join students s on s.id=c.student_id where s.surname='${MARK}A'`)
    assert(/^Mrs Chan\|.*91234567.*\|mrs\.chan@example\.com$/.test(c), `contact: ${c}`)
  })

  await step(page, 'S4.3 enquiry without parent keeps phone and email on the student', async () => {
    await openEnquiry(page)
    await page.type(`${D} #enquiry-first-name`, 'Leo')
    await page.type(`${D} #enquiry-surname`, `${MARK}B`)
    await page.type(`${D} input[type="tel"]`, '60001111')
    await page.type(`${D} #enquiry-email`, 'leo@example.com')
    await click(page, 'Add enquiry', D)
    await page.waitForFunction(() => /^\/students\/[0-9a-f-]{36}$/.test(location.pathname), { timeout: 30000 })
    const row = one(`select coalesce(mobile,'-')||'|'||coalesce(email,'-')||'|'||(select count(*) from student_contacts where student_id=s.id) from students s where surname='${MARK}B'`)
    assert(/^.*60001111.*\|leo@example\.com\|0$/.test(row), row)
  })

  await step(page, 'S4.4 missing surname or first name (or only spaces) is refused and the form stays open', async () => {
    for (const [first, last] of [['Nobody', ''], ['', `${MARK}C`], ['   ', `${MARK}C`], ['Nobody', '   ']]) {
      await openEnquiry(page)
      if (first) await page.type(`${D} #enquiry-first-name`, first)
      if (last) await page.type(`${D} #enquiry-surname`, last)
      await click(page, 'Add enquiry', D)
      await pause(1500)
      assert(await page.$(`${D} #enquiry-first-name`), `form closed for first="${first}" last="${last}"`)
      assert(new URL(page.url()).pathname === '/students', `navigated to ${page.url()}`)
      const msg = await page.evaluate(() => document.querySelector('[role="dialog"] [role="alert"]')?.innerText ?? [...document.querySelectorAll('[role="dialog"] :invalid')].map(e => e.id).join(',') ?? '')
      console.log(`    first="${first}" last="${last}" -> ${JSON.stringify(msg)}`)
    }
    assert(Number(one(`select count(*) from students where surname like '${MARK}C%' or first_name='Nobody' and surname in ('','   ')`)) === 0, 'a student was saved')
  })

  await step(page, 'S4.5 invalid email is refused with a message', async () => {
    const seen = []
    for (const bad of ['not-an-email', 'a@b', 'x@y.']) {
      await openEnquiry(page)
      await page.type(`${D} #enquiry-first-name`, 'Em')
      await page.type(`${D} #enquiry-surname`, `${MARK}D`)
      await page.type(`${D} #enquiry-email`, bad)
      await click(page, 'Add enquiry', D)
      await pause(1500)
      const info = await page.evaluate(() => ({ alert: document.querySelector('[role="dialog"] [role="alert"]')?.innerText, native: document.querySelector('#enquiry-email')?.validationMessage, open: !!document.querySelector('[role="dialog"] #enquiry-email') }))
      seen.push(`${bad}: ${JSON.stringify(info)}`)
      assert(info.open, `form closed for ${bad}`)
      assert(info.alert || info.native, `no message for ${bad}`)
    }
    console.log('   ', seen.join('\n    '))
    assert(Number(one(`select count(*) from students where surname='${MARK}D'`)) === 0, 'saved with bad email')
  })

  await step(page, 'S4.6 Referred by shows only for Referral and is saved only for referrals', async () => {
    await openEnquiry(page)
    assert(!(await page.$(`${D} #enquiry-referral`)), 'Referred by visible before choosing a source')
    await page.type(`${D} #enquiry-first-name`, 'Ref')
    await page.type(`${D} #enquiry-surname`, `${MARK}E`)
    await pick(page, '#enquiry-lead-source', 'Referral')
    await page.waitForSelector(`${D} #enquiry-referral`)
    await page.type(`${D} #enquiry-referral`, 'Wong family')
    await pick(page, '#enquiry-lead-source', 'Walk-in')
    assert(!(await page.$(`${D} #enquiry-referral`)), 'Referred by still visible for Walk-in')
    await click(page, 'Add enquiry', D)
    await page.waitForFunction(() => /^\/students\/[0-9a-f-]{36}$/.test(location.pathname), { timeout: 30000 })
    const row = one(`select coalesce(lead_source_category,'-')||'|'||coalesce(lead_source_referral_detail,'-') from students where surname='${MARK}E'`)
    assert(row === 'walk_in|-', `walk-in kept referral text: ${row}`)
  })

  await step(page, 'S4.7 Cancel and Escape close without saving; reopening starts empty (typed text and chosen options)', async () => {
    const state = () => page.evaluate(() => ({ first: document.querySelector('#enquiry-first-name')?.value, surname: document.querySelector('#enquiry-surname')?.value, rel: document.querySelector('[role="dialog"] #enquiry-relationship')?.innerText.trim(), year: document.querySelector('[role="dialog"] #enquiry-entry-year')?.innerText.trim(), lead: document.querySelector('[role="dialog"] #enquiry-lead-source')?.innerText.trim() }))
    for (const how of ['Cancel', 'Escape']) {
      await openEnquiry(page)
      await page.type(`${D} #enquiry-first-name`, 'Gone')
      await page.type(`${D} #enquiry-surname`, `${MARK}F`)
      await pick(page, '#enquiry-relationship', 'Mother')
      await pick(page, '#enquiry-lead-source', 'Referral')
      if (how === 'Cancel') await click(page, 'Cancel', D); else await page.keyboard.press('Escape')
      await page.waitForFunction(() => !document.querySelector('[role="dialog"]'))
      assert(Number(one(`select count(*) from students where surname='${MARK}F'`)) === 0, `${how} saved a student`)
      await click(page, 'Add student', 'main header')
      await click(page, 'Add enquiry', '[role="menu"]', { prefix: true })
      await page.waitForSelector(`${D} #enquiry-first-name`)
      await pause(500)
      const s = await state()
      console.log(`    after ${how}, reopened:`, JSON.stringify(s))
      assert(!s.first && !s.surname, `${how}: typed text kept`)
      assert(s.rel === 'Select' && s.lead === 'Select', `${how}: chosen options kept (relationship="${s.rel}", source="${s.lead}")`)
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => !document.querySelector('[role="dialog"]'))
    }
  })

  await step(page, 'S4.8 double-clicking Add enquiry creates one student', async () => {
    await openEnquiry(page)
    await page.type(`${D} #enquiry-first-name`, 'Dbl')
    await page.type(`${D} #enquiry-surname`, `${MARK}G`)
    const btn = await page.evaluateHandle(() => [...document.querySelectorAll('[role="dialog"] button[type="submit"]')].pop())
    await btn.asElement().click({ count: 2, delay: 10 })
    await page.waitForFunction(() => /^\/students\/[0-9a-f-]{36}$/.test(location.pathname), { timeout: 30000 })
    await pause(1500)
    assert(Number(one(`select count(*) from students where surname='${MARK}G'`)) === 1, `rows: ${one(`select count(*) from students where surname='${MARK}G'`)}`)
    // keyboard: Enter held twice
    await openEnquiry(page)
    await page.type(`${D} #enquiry-first-name`, 'Dbl')
    await page.type(`${D} #enquiry-surname`, `${MARK}G2`)
    await page.keyboard.press('Enter'); await page.keyboard.press('Enter')
    await page.waitForFunction(() => /^\/students\/[0-9a-f-]{36}$/.test(location.pathname), { timeout: 30000 })
    await pause(1500)
    assert(Number(one(`select count(*) from students where surname='${MARK}G2'`)) === 1, 'Enter twice created two')
  })

  await step(page, 'S4.9 Chinese and very long names save and show correctly', async () => {
    const long = `${MARK}${'L'.repeat(90)}`
    for (const [first, last, label] of [['陳大文', `${MARK}陳`, 'chinese'], ['Averyveryverylongfirstname'.repeat(3), long, 'long']]) {
      await openEnquiry(page)
      await page.type(`${D} #enquiry-first-name`, first)
      await page.type(`${D} #enquiry-surname`, last)
      await click(page, 'Add enquiry', D)
      await page.waitForFunction(() => /^\/students\/[0-9a-f-]{36}$/.test(location.pathname), { timeout: 30000 })
      await seeText(page, last.slice(0, 20))
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      assert(overflow <= 1, `${label}: student page scrolls sideways by ${overflow}px (${page.url()})`)
      const stored = one(`select first_name from students where surname='${last}'`)
      assert(stored === first, `${label}: stored "${stored}"`)
      await open(page, `/students?search=${encodeURIComponent(last.slice(0, 30))}`)
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), `${label}: list scrolls sideways`)
    }
    // over the 100 character limit: refused with a message, not a crash
    await openEnquiry(page)
    await page.type(`${D} #enquiry-first-name`, 'X')
    await page.type(`${D} #enquiry-surname`, `${MARK}${'Z'.repeat(110)}`)
    await click(page, 'Add enquiry', D)
    await pause(1500)
    const alert = await page.evaluate(() => document.querySelector('[role="dialog"] [role="alert"]')?.innerText)
    console.log('    110-char surname ->', JSON.stringify(alert))
    assert(alert, 'no message for over-long surname')
  })

  await step(page, 'S4.10 full form: only the name is required; it opens the new student', async () => {
    await open(page, '/students?add=student')
    await page.waitForSelector(`${D} #surname`)
    await pause(600)
    await click(page, 'Create Student', D)
    await pause(1200)
    assert(new URL(page.url()).pathname === '/students', 'saved with no name')
    await page.type(`${D} #surname`, `${MARK}H`)
    await page.type(`${D} #first_name`, 'Full')
    const submit = await page.evaluateHandle(() => [...document.querySelectorAll('[role="dialog"] button')].filter(b => /^Create Student/i.test(b.innerText.trim())).pop())
    await submit.asElement().click()
    await page.waitForFunction(() => /^\/students\/[0-9a-f-]{36}$/.test(location.pathname), { timeout: 30000 })
    const row = one(`select (student_code is not null)||'|'||coalesce((select code from student_statuses where id=status_id),'-') from students where surname='${MARK}H'`)
    console.log('    full-form student:', row)
    assert(row.startsWith('true') || row.startsWith('false'), row)
  })

  await step(page, 'S4.12b registration link: expired link refused; two simultaneous submits create one student', async () => {
    await open(page, '/students')
    await click(page, 'Registration link')
    await page.waitForSelector('#registration-note'); await pause(300)
    await page.type('#registration-note', `${MARK} expiry`)
    await click(page, 'Create link', D)
    await page.waitForSelector('#registration-url')
    const url1 = await page.$eval('#registration-url', e => e.value)
    sql(`update registration_links set expires_at = now() - interval '1 hour' where note='${MARK} expiry'`)
    const ctx = await browser.createBrowserContext()
    const fam = await ctx.newPage()
    await fam.goto(url1, { waitUntil: 'networkidle2' })
    await seeText(fam, 'This link can no longer be used')
    // second link, submitted from two tabs at once
    await page.keyboard.press('Escape')
    await open(page, '/students')
    await click(page, 'Registration link')
    await page.waitForSelector('#registration-note'); await pause(300)
    await page.type('#registration-note', `${MARK} race`)
    await click(page, 'Create link', D)
    await page.waitForSelector('#registration-url')
    const url2 = await page.$eval('#registration-url', e => e.value)
    const tabs = [fam, await ctx.newPage()]
    for (const t of tabs) {
      await t.bringToFront()
      await t.goto(url2, { waitUntil: 'networkidle2' })
      await t.type('#first_name', 'Race'); await t.type('#surname', `${MARK}Reg`)
      await choose(t, '#gender', 'Female'); await choose(t, '#entry_year', `September ${new Date().getFullYear() + 2}`)
      await t.type('#mother_name', 'Mum Reg'); await t.type('#mother_mobile', '91112222'); await t.click('#consent')
    }
    await Promise.all(tabs.map(t => t.evaluate(() => { [...document.querySelectorAll('button')].find(b => b.innerText.trim() === 'Send registration').click() })))
    await pause(5000)
    const n = Number(one(`select count(*) from students where surname ilike '${MARK}Reg'`))
    const msgs = await Promise.all(tabs.map(t => t.bringToFront().then(() => t.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 1500)))))
    console.log('    race messages:', msgs.map(m => m.slice(100, 900)).join(' || '))
    assert(n === 1, `${n} students created from one link`)
    await ctx.close()
  })

  await step(page, 'S4.13 student codes stay unique when students are added at the same moment', async () => {
    // find the createEnquiry action id from the page's own scripts
    const bodies = []
    page.on('response', r => { if (/_next\/static\/chunks\/.*\.js/.test(r.url())) bodies.push(r.text().catch(() => '')) })
    await open(page, '/students')
    let id
    for (const b of await Promise.all(bodies)) { const m = String(b).match(/createServerReference\)?\(\s*"([0-9a-f]{40,})"[^)]*?"createEnquiry"\s*\)/); if (m) id = m[1] }
    assert(id, 'no createEnquiry id')
    const results = await page.evaluate(async (aid, mark) => {
      const call = i => fetch('/students', { method: 'POST', headers: { 'Next-Action': aid, 'Content-Type': 'text/plain;charset=UTF-8', Accept: 'text/x-component' }, body: JSON.stringify([{ first_name: `Par${i}`, surname: `${mark}P` }]) }).then(r => r.text())
      return Promise.all([0, 1, 2, 3, 4].map(call))
    }, id, MARK)
    const outcomes = results.map(t => (/"success":true/.test(t) ? 'ok' : (t.match(/"error":"([^"]+)"/)?.[1] ?? t.slice(0, 80))))
    console.log('    5 simultaneous adds ->', JSON.stringify(outcomes))
    const rows = Number(one(`select count(*) from students where surname='${MARK}P'`))
    const dup = Number(one(`select count(*) - count(distinct student_code) from students where student_code is not null`))
    assert(dup === 0, 'duplicate student codes exist')
    assert(rows === 5 && outcomes.every(o => o === 'ok'), `only ${rows} of 5 simultaneous adds saved; users saw: ${[...new Set(outcomes)].join(' / ')}`)
  })
} finally {
  reset()
  await browser.close()
}
process.exit(summary() ? 1 : 0)
