/**
 * QA: student record core (checklist 5.1, 5.2, 5.3, 5.5, 5.6, 5.13, 5.14).
 * Needs psql and E2E_DB_URL. Data marker: surname QABCORE<rnd>.
 */
import { assert, click, launch, notSeeText, open, pickDate, seeText, signIn, step, summary, SEED } from './lib/harness.mjs'
import { pause, pickNth, rnd, sql, until } from './lib/qab.mjs'

const R = rnd()
const SUR = `QABCORE${R}`
const cleanup = () => { sql(`delete from public.students where surname like 'QABCORE%'`); sql(`delete from public.present_schools where name ilike 'QAB Present%'`) }
cleanup()
const manager = sql(`select id from auth.users where email='manager@aa.test'`)
const nat = sql(`select id from public.nationalities order by id limit 1`)
const natLabel = sql(`select label from public.nationalities order by id limit 1`)
const enq = sql(`select id from public.student_statuses where code='enquiry'`)
const stu = sql(`insert into public.students (surname, first_name, chinese_name, gender, date_of_birth, nationality_id, status_id, placement_id, assigned_to, student_code)
  values ('${SUR}', 'Hdr', '陳測試', 'F', '2012-03-10', ${nat}, ${enq}, (select id from public.placement_statuses order by id limit 1), '${manager}', 'S0QAB${R}') returning id`).split('\n')[0]
const mgrName = sql(`select first_name || ' ' || surname from public.profiles where id='${manager}'`)
const plLabel = sql(`select label from public.placement_statuses order by id limit 1`)

const browser = await launch()
try {
  const { page } = await signIn(browser, 'manager@aa.test')
  await page.emulateTimezone('Asia/Hong_Kong')
  page.on('dialog', d => d.accept())

  await step(page, 'S5.1 header shows name, Chinese name, status, lead, code, age, nationality, consultant', async () => {
    await open(page, `/students/${stu}`)
    await seeText(page, `Hdr ${SUR}`, 'header')
    for (const t of ['陳測試', 'Enquiry', `${plLabel} lead`, `S0QAB${R}`, 'Born 10 March 2012', natLabel, 'Female', `Consultant: ${mgrName}`]) await seeText(page, t, 'header')
    const hk = new Date(Date.now() + 8 * 3600000)
    let age = hk.getUTCFullYear() - 2012
    if (hk.getUTCMonth() < 2 || (hk.getUTCMonth() === 2 && hk.getUTCDate() < 10)) age--
    await seeText(page, `(${age})`, 'header')
  })

  await step(page, 'S5.2 every section tab opens and shows its count; Tutoring & exams hidden', async () => {
    // seed one record per counted section
    sql(`insert into public.student_contacts (student_id, relationship_id, first_name, surname) values ('${stu}', (select id from public.contact_relationships where code='mother'), 'Mum', '${SUR}')`)
    sql(`insert into public.student_applications (student_id, school_id, entry_year) values ('${stu}', '${SEED.brighton}', 2029), ('${stu}', '${SEED.headington}', 2029)`)
    sql(`insert into public.student_visas (student_id) values ('${stu}')`)
    await open(page, `/students/${stu}`)
    const tabs = await page.$$eval('nav[aria-label="Student sections"] a', as => as.map(a => a.innerText.replace(/\s+/g, ' ').trim()))
    assert(!tabs.some(t => t.startsWith('Tutoring')), `Tutoring visible: ${tabs}`)
    const want = ['Overview', 'Applications 2', 'Family 1', 'Resume', 'Documents', 'Communications', 'Events', 'Calendar', 'Visas & travel 1']
    assert(JSON.stringify(tabs) === JSON.stringify(want), `tabs ${JSON.stringify(tabs)}`)
    for (const key of ['overview', 'applications', 'family', 'resume', 'documents', 'communications', 'events', 'calendar', 'immigration']) {
      await open(page, `/students/${stu}?tab=${key}`)
      await page.waitForSelector(`nav[aria-label="Student sections"] a[aria-current="page"]`)
      const cur = await page.$eval('nav[aria-label="Student sections"] a[aria-current="page"]', a => a.getAttribute('href'))
      assert(cur.endsWith(`tab=${key}`), `tab ${key} -> ${cur}`)
      await notSeeText(page, 'Something went wrong')
    }
    await open(page, `/students/${stu}?tab=education`) // hidden: falls back to overview
    const cur = await page.$eval('nav[aria-label="Student sections"] a[aria-current="page"]', a => a.getAttribute('href'))
    assert(cur.endsWith('tab=overview'), `education tab not hidden: ${cur}`)
  })

  await step(page, 'S5.3 Edit details saves every field (HK time, month-end dates)', async () => {
    await open(page, `/students/${stu}/edit`)
    await page.waitForSelector('#surname')
    await pause(500)
    const set = async (sel, val) => { await page.$eval(sel, el => { el.focus(); el.select() }); await page.keyboard.press('Backspace'); await page.type(sel, val) }
    await set('#first_name', 'Edited')
    await set('#chinese_name', '李測試')
    await set('#passport_type', 'BNO')
    await set('#passport_number', 'K7654321')
    await set('#email', `qab${R.toLowerCase()}@example.com`)
    await set('#address_line_1', '12 Month End Road')
    await set('#chinese_address', '月底道12號')
    await set('#exam_paper', 'Year 9')
    await set('#remarks', 'QAB remarks line')
    const mobile = await page.$$('input[type="tel"]')
    await mobile[0].focus(); await mobile[0].evaluate(e => e.select()); await page.keyboard.press('Backspace'); await mobile[0].type('9123 4567')
    await mobile[1].focus(); await mobile[1].evaluate(e => e.select()); await page.keyboard.press('Backspace'); await mobile[1].type('2577 8048')
    const got = {}
    got.gender = await pickNth(page, '#gender', 0)
    got.nat = await pickNth(page, '#nationality_id', 1)
    got.stype = await pickNth(page, '#present_school_type_id', 0)
    got.course = await pickNth(page, '#course_id', 0)
    got.year = await pickNth(page, '#entry_year', 1)
    got.month = await pickNth(page, '#entry_month', 0)
    got.lead = await pickNth(page, '#placement_id', 2)
    got.cons = await pickNth(page, '#assigned_to', 0)
    got.src = await pickNth(page, '#lead_source', 1) // Referral
    await page.waitForSelector('#lead_source_referral_detail')
    await page.type('#lead_source_referral_detail', 'Mr Referrer')
    console.log('   before school')
    // present school
    await page.click('#present_school')
    await page.waitForSelector('[cmdk-input]')
    await page.type('[cmdk-input]', `QAB Present ${R}`)
    await page.waitForFunction(() => [...document.querySelectorAll('[cmdk-item]')].some(i => /^Add/.test(i.innerText.trim())), { polling: 100 })
    await page.evaluate(() => [...document.querySelectorAll('[cmdk-item]')].find(i => /^Add/.test(i.innerText.trim())).click())
    await seeText(page, `QAB PRESENT ${R}`, '#present_school')
    console.log('   after school')
    // dates: DOB 31 Jan 2013 (month end), enrolment 29 Feb 2024 (leap day)
    await pause(800)
    await pickDate(page, '#date_of_birth', '2013-01-31')
    await pickDate(page, '#enrollment_date', '2024-02-29')
    console.log('   dates done')
    await page.click('#aa_news'); await page.click('#airport_pickup')
    // The "School added" toast sits over the Save button for a few seconds and swallows the click.
    await page.waitForFunction(() => !document.querySelector('[data-sonner-toaster] li'), { polling: 200, timeout: 15000 })
    await click(page, 'Save Changes')
    await page.waitForFunction(id => location.pathname === `/students/${id}` || document.querySelector('form [role="alert"]'), { polling: 100, timeout: 30000 }, stu)
    const alertText = await page.evaluate(() => document.querySelector('form [role="alert"]')?.innerText)
    assert(!alertText, `save refused: ${alertText}`)
    await pause(500)
    const row = sql(`select first_name||'|'||chinese_name||'|'||passport_type||'|'||passport_number||'|'||email||'|'||mobile||'|'||telephone||'|'||address_line_1||'|'||chinese_address||'|'||exam_paper||'|'||remarks||'|'||date_of_birth||'|'||enrollment_date||'|'||aa_news||'|'||airport_pickup||'|'||coalesce(lead_source_category,'')||'|'||coalesce(lead_source_referral_detail,'')||'|'||coalesce(present_school_id::text,'')||'|'||coalesce(present_school_type_id::text,'')||'|'||coalesce(course_id::text,'')||'|'||coalesce(entry_year::text,'')||'|'||coalesce(entry_month::text,'')||'|'||coalesce(gender,'') from public.students where id='${stu}'`)
    console.log('   row:', row)
    const f = row.split('|')
    assert(f[0] === 'Edited' && f[1] === '李測試', 'names')
    assert(f[2] === 'BNO' && f[3] === 'K7654321', 'passport')
    assert(f[4] === `qab${R.toLowerCase()}@example.com`, 'email ' + f[4])
    assert(f[5].replace(/\D/g, '').endsWith('91234567') && f[6].replace(/\D/g, '').endsWith('25778048'), `phones ${f[5]} ${f[6]}`)
    assert(f[7] === '12 Month End Road' && f[8] === '月底道12號' && f[9] === 'Year 9' && f[10] === 'QAB remarks line', 'text fields')
    assert(f[11] === '2013-01-31', `dob ${f[11]}`)
    assert(f[12] === '2024-02-29', `enrolment ${f[12]}`)
    assert(f[13] === 'true' && f[14] === 'true', 'checkboxes')
    assert(f[15] === 'referral' && f[16] === 'Mr Referrer', 'lead source')
    assert(f[17] && f[18] && f[19] && f[20] && f[21], 'school/type/course/year/month not saved')
    // reopen: values come back
    await open(page, `/students/${stu}/edit`)
    await seeText(page, '31 Jan 2013'); await seeText(page, '29 Feb 2024')
    // hdr shows edited
    await open(page, `/students/${stu}`)
    await seeText(page, `Edited ${SUR}`, 'header'); await seeText(page, '李測試', 'header'); await seeText(page, 'Born 31 January 2013', 'header')
  })

  await step(page, 'S5.5 status Enquiry -> New shows in the header and the list tab counts', async () => {
    const tabCount = async label => {
      await open(page, '/students')
      await page.waitForFunction(l => [...document.querySelectorAll('a')].some(a => a.innerText.replace(/\s+/g, ' ').trim().startsWith(l + ' ') && /\d/.test(a.innerText)), { polling: 200 }, label)
      return page.evaluate(l => Number([...document.querySelectorAll('a')].find(a => a.innerText.replace(/\s+/g, ' ').trim().startsWith(l + ' ')).innerText.replace(/\D/g, '')), label)
    }
    sql(`update public.students set status_id=${enq} where id='${stu}'`)
    const e0 = await tabCount('Enquiry'), n0 = await tabCount('New')
    await open(page, `/students/${stu}/edit`)
    await page.waitForSelector('#status_id'); await pause(500)
    await page.click('#status_id'); await click(page, 'New', '[role="listbox"]'); await pause(300)
    await Promise.all([page.waitForFunction(id => location.pathname === `/students/${id}`, { polling: 100, timeout: 60000 }, stu), click(page, 'Save Changes')])
    await seeText(page, 'New', 'header')
    await notSeeText(page, 'Enquiry', 'header')
    const e1 = await tabCount('Enquiry'), n1 = await tabCount('New')
    console.log(`   Enquiry ${e0}->${e1}, New ${n0}->${n1}`)
    assert(e1 === e0 - 1 && n1 === n0 + 1, `tab counts did not move by one: Enquiry ${e0}->${e1}, New ${n0}->${n1} (other agents may interfere)`)
    // and the student is found under New
    const newId = sql(`select id from public.student_statuses where code='new'`)
    await open(page, `/students?status=${newId}&q=${SUR}`)
    await seeText(page, SUR, 'table')
  })

  await step(page, 'S5.14 an unknown student id shows Not found', async () => {
    await open(page, '/students/00000000-0000-4000-8000-000000000000')
    await seeText(page, 'could not be found')
    await open(page, '/students/not-a-uuid')
    await page.waitForFunction(() => /not found|could not be found|404/i.test(document.body.innerText))
  })

  await step(page, 'S5.13 delete student asks first (Cancel keeps) and removes their records', async () => {
    await open(page, `/students/${stu}`)
    await page.click('button[aria-label="More actions"]')
    await click(page, 'Delete student')
    await seeText(page, 'Are you sure you want to delete', '[role="alertdialog"]')
    await click(page, 'Cancel', '[role="alertdialog"]')
    await pause(500)
    assert(sql(`select count(*) from public.students where id='${stu}'`) === '1', 'Cancel deleted the student')
    await page.click('button[aria-label="More actions"]')
    await click(page, 'Delete student')
    await seeText(page, 'Are you sure you want to delete', '[role="alertdialog"]')
    await click(page, 'Delete', '[role="alertdialog"]')
    await page.waitForFunction(() => location.pathname === '/students', { polling: 100, timeout: 30000 })
    await until(() => sql(`select count(*) from public.students where id='${stu}'`) === '0', 'student gone')
    for (const t of ['student_contacts', 'student_applications', 'student_visas']) {
      assert(sql(`select count(*) from public.${t} where student_id='${stu}'`) === '0', `${t} rows remain`)
    }
  })
} finally {
  cleanup()
  await browser.close()
}
process.exit(summary() ? 1 : 0)
