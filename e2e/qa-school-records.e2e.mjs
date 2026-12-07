/**
 * QA: school page (checklist 7.2 - 7.10). Needs psql and the service key (E2E env.sh).
 * Marker: school names QABSR<rnd>. Papers/versioning and the CSV import are covered by
 * paper-versions and results-import; this adds add/edit/delete flows, fees, contacts, notes, docs, etc.
 */
import { assert, click, launch, open, seeText, setValue, signIn, step, summary } from './lib/harness.mjs'
import { DIALOG, chooseNear, makeFixtures, pause, rnd, sql, typeAtEnd, until } from './lib/qab.mjs'

const R = rnd()
const FX = makeFixtures()
const NAME = `QABSR${R} School`
const cleanup = () => { sql(`delete from public.schools where name like 'QABSR%'`) }
cleanup()
const school = sql(`insert into public.schools (name, city) values ('${NAME}', 'Qabtown') returning id`).split('\n')[0]
const cnt = (table, extra = '') => Number(sql(`select count(*) from public.${table} where school_id='${school}' ${extra}`))
const closed = page => page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { polling: 100, timeout: 30000 })
const addUrl = (tab, add) => `/schools/${school}?tab=${tab}&add=${add}`
const waitForm = async (page, sel) => { await page.waitForSelector(`${DIALOG} ${sel}`); await pause(600) }
const confirmDelete = async (page, rowSel, delSel = 'button[aria-label="Delete"]') => {
  await page.click(`${rowSel} ${delSel}`)
  await page.waitForSelector('[role="alertdialog"]')
  await click(page, 'Cancel', '[role="alertdialog"]')
  await page.waitForFunction(() => !document.querySelector('[role="alertdialog"]'), { polling: 100 })
}
const hk = new Date(Date.now() + 8 * 3600000)
const YEAR = hk.getUTCFullYear()
const FY = y => `${y}-${String(y + 1).slice(-2)}`

const browser = await launch()
try {
  const { page } = await signIn(browser, 'manager@aa.test')
  page.on('dialog', d => d.accept())

  // ---------- 7.2 add, edit, delete a school ----------
  await step(page, 'S7.2 add a school from the list', async () => {
    await open(page, '/schools?add=school')
    await page.waitForSelector(`${DIALOG} #name`); await pause(600)
    await page.type(`${DIALOG} #name`, `QABSR${R} Added`)
    await page.type(`${DIALOG} #city`, 'Addedville')
    await page.type(`${DIALOG} #postcode`, 'AD1 1DD')
    await page.type(`${DIALOG} #pupil_count`, '321')
    await click(page, 'Create School', DIALOG)
    await page.waitForFunction(() => /^\/schools\/[0-9a-f-]{36}$/.test(location.pathname), { polling: 100, timeout: 30000 })
    const row = sql(`select name||'|'||city||'|'||postcode||'|'||pupil_count from public.schools where name='QABSR${R} Added'`)
    assert(row === `QABSR${R} Added|Addedville|AD1 1DD|321`, row)
    await seeText(page, `QABSR${R} Added`, 'main')
  })
  await step(page, 'S7.2 edit a school from the drawer', async () => {
    const id = sql(`select id from public.schools where name='QABSR${R} Added'`)
    await open(page, `/schools/${id}`)
    await click(page, 'Edit details')
    await page.waitForSelector(`[role="dialog"] #city`); await pause(800)
    await typeAtEnd(page, '[role="dialog"] #city', ' Edited')
    await click(page, 'Save Changes', DIALOG)
    await until(() => sql(`select city from public.schools where id='${id}'`) === 'Addedville Edited', 'city saved')
    assert(sql(`select pupil_count from public.schools where id='${id}'`) === '321', 'pupil_count changed')
  })
  await step(page, 'S7.2 delete a school asks first; Cancel keeps it', async () => {
    const id = sql(`select id from public.schools where name='QABSR${R} Added'`)
    await open(page, `/schools/${id}`)
    await page.click('button[aria-label="More actions"]')
    await click(page, 'Delete school')
    await seeText(page, 'Delete School', '[role="alertdialog"]')
    await click(page, 'Cancel', '[role="alertdialog"]'); await pause(500)
    assert(sql(`select count(*) from public.schools where id='${id}'`) === '1', 'Cancel deleted it')
    await page.click('button[aria-label="More actions"]')
    await click(page, 'Delete school')
    await click(page, 'Delete', '[role="alertdialog"]')
    await until(() => sql(`select count(*) from public.schools where id='${id}'`) === '0', 'school deleted')
  })

  // ---------- 7.2b exam papers: only the exam team may delete ----------
  await step(page, 'S7.2 a school holding exam papers cannot be deleted by non-exam staff, the exam team can', async () => {
    const SB = process.env.NEXT_PUBLIC_SUPABASE_URL, KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
    const email = `qab-${R.toLowerCase()}@aa.test`
    const res = await fetch(`${SB}/auth/v1/admin/users`, { method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'content-type': 'application/json' }, body: JSON.stringify({ email, password: process.env.E2E_PASSWORD, email_confirm: true }) })
    assert(res.ok, `create user ${res.status}`)
    const uid = (await res.json()).id
    try {
      sql(`update public.profiles set admin_level=6, first_name='QAB', surname='Schoolwriter', email_1='${email}' where id='${uid}'`)
      sql(`insert into public.profile_permission_overrides (profile_id, module_id, access) values ('${uid}', 3, 2) on conflict do nothing`)
      const papered = sql(`insert into public.schools (name) values ('QABSR${R} Papered') returning id`).split('\n')[0]
      const exam = sql(`insert into public.school_entrance_exams (school_id, subject, entry_year) values ('${papered}', 'QAB paper exam', '${FY(YEAR + 1)}') returning id`).split('\n')[0]
      sql(`insert into public.school_documents (school_id, category_id, title, file_name, file_path, attachable_type, attachable_id) values ('${papered}', (select id from public.document_categories where code='exam_paper' limit 1), 'paper', 'paper.pdf', 'qab/paper.pdf', 'school_entrance_exams', '${exam}')`)
      const { page: p2 } = await signIn(browser, email)
      await open(p2, `/schools/${papered}`)
      await p2.waitForSelector('button[aria-label="More actions"]')
      await p2.click('button[aria-label="More actions"]')
      await click(p2, 'Delete school')
      await click(p2, 'Delete', '[role="alertdialog"]')
      await seeText(p2, 'This school has exam papers', '[role="alertdialog"]')
      assert(sql(`select count(*) from public.schools where id='${papered}'`) === '1', 'non-exam staff deleted a school with papers')
      // the exam team (manager) can
      await open(page, `/schools/${papered}`)
      await page.click('button[aria-label="More actions"]')
      await click(page, 'Delete school')
      await click(page, 'Delete', '[role="alertdialog"]')
      await until(() => sql(`select count(*) from public.schools where id='${papered}'`) === '0', 'exam team delete')
      // and a school without papers is fine for the writer
      const plain = sql(`insert into public.schools (name) values ('QABSR${R} Plain') returning id`).split('\n')[0]
      await open(p2, `/schools/${plain}`)
      await p2.click('button[aria-label="More actions"]')
      await click(p2, 'Delete school')
      await click(p2, 'Delete', '[role="alertdialog"]')
      await until(() => sql(`select count(*) from public.schools where id='${plain}'`) === '0', 'writer deletes a paperless school')
    } finally {
      sql(`delete from public.profile_permission_overrides where profile_id='${uid}'`)
      await fetch(`${SB}/auth/v1/admin/users/${uid}`, { method: 'DELETE', headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } })
    }
  })

  // ---------- 7.4 fees ----------
  await step(page, 'S7.4 fees: one year level, several, All; financial-year picker; delete asks first', async () => {
    const addFee = async (fy, desc, levels, amount) => {
      await open(page, addUrl('fees', 'fee'))
      await waitForm(page, 'input[name="description"]')
      await chooseNear(page, 'Financial Year', fy)
      await chooseNear(page, 'Fee Type', 0)
      await page.type(`${DIALOG} input[name="description"]`, desc)
      await click(page, 'Select years', DIALOG)
      for (const l of levels) await page.evaluate(t => [...document.querySelectorAll('[data-slot="popover-content"] label')].find(x => x.innerText.trim() === t).click(), l)
      await page.keyboard.press('Escape'); await pause(300)
      assert(await page.$(DIALOG), 'Escape on the years list closed the fee form')
      await page.type(`${DIALOG} input[name="amount"]`, String(amount))
      await click(page, 'Create Fee', DIALOG); await closed(page)
    }
    const F1 = FY(YEAR + 1), F0 = FY(YEAR)
    await addFee(F1, 'QAB single', ['Year 9'], 1000)
    await addFee(F1, 'QAB several', ['Year 10', 'Year 11'], 2000)
    await addFee(F0, 'QAB all', ['All'], 3000)
    await until(() => cnt('school_fees') === 3, 'three fees')
    const levels = sql(`select string_agg(description||'='||coalesce(year_levels,''), ';' order by description) from public.school_fees where school_id='${school}'`)
    assert(levels === 'QAB all=All;QAB several=Year 10,Year 11;QAB single=Year 9', `year levels ${levels}`)
    await open(page, `/schools/${school}?tab=fees`)
    // default: newest year only
    await seeText(page, 'QAB single', 'main'); await seeText(page, 'QAB several', 'main')
    assert(!(await page.$eval('main', m => m.innerText)).includes('QAB all'), 'older year fee shown in the newest year')
    await chooseNear(page, 'Financial year', F0, 'main').catch(async () => {
      await page.click('[aria-label="Financial year"]'); await click(page, F0, '[role="listbox"]'); await pause(300)
    })
    await seeText(page, 'QAB all', 'main')
    assert(!(await page.$eval('main', m => m.innerText)).includes('QAB single'), 'newer year fee shown under the older year')
    await page.click('[aria-label="Financial year"]'); await click(page, 'All years (3)', '[role="listbox"]'); await pause(300)
    for (const t of ['QAB single', 'QAB several', 'QAB all']) await seeText(page, t, 'main')
    // delete asks first
    const tr = 'main tbody tr:has(button[aria-label="Delete"])'
    await confirmDelete(page, tr)
    assert(cnt('school_fees') === 3, 'Cancel deleted a fee')
    await page.click(`${tr} button[aria-label="Delete"]`)
    await click(page, 'Delete', '[role="alertdialog"]')
    await until(() => cnt('school_fees') === 2, 'fee deleted')
  })

  // ---------- 7.5 entrance exams ----------
  await step(page, 'S7.5 entrance exam: add, edit, delete', async () => {
    await open(page, addUrl('entrance-exams', 'entrance-exam'))
    await waitForm(page, 'input[name="subject"]')
    await chooseNear(page, 'Year Level', 3)
    await chooseNear(page, 'Exam Type', 0)
    await page.type(`${DIALOG} input[name="subject"]`, `QAB Maths ${R}`)
    await page.type(`${DIALOG} input[name="duration_minutes"]`, '45')
    await click(page, 'Create exam', DIALOG); await closed(page)
    await until(() => cnt('school_entrance_exams', `and subject='QAB Maths ${R}' and duration_minutes=45`) === 1, 'exam created')
    await open(page, `/schools/${school}?tab=entrance-exams`)
    await click(page, `QAB Maths ${R}`, 'main tbody', { prefix: true }).catch(async () => { await page.click('main tbody tr') })
    await waitForm(page, 'input[name="subject"]')
    await typeAtEnd(page, `${DIALOG} input[name="subject"]`, ' v2')
    await click(page, 'Save changes', DIALOG); await closed(page)
    await until(() => cnt('school_entrance_exams', `and subject='QAB Maths ${R} v2'`) === 1, 'exam edited')
    await confirmDelete(page, 'main tbody tr', 'button[aria-label^="Delete entrance exam"]')
    assert(cnt('school_entrance_exams') === 1, 'Cancel deleted the exam')
    await page.click('main tbody tr button[aria-label^="Delete entrance exam"]')
    await click(page, 'Delete', '[role="alertdialog"]')
    await until(() => cnt('school_entrance_exams') === 0, 'exam deleted')
  })

  // ---------- 7.6 exam results by hand ----------
  await step(page, 'S7.6 exam result added by hand, edited, deleted', async () => {
    await open(page, addUrl('academic-results', 'exam-result'))
    await waitForm(page, 'input[name="exam_year"]')
    await page.type(`${DIALOG} input[name="exam_year"]`, String(YEAR - 1))
    await chooseNear(page, 'Exam Type', 0)
    await chooseNear(page, 'Grade From', 0)
    await page.type(`${DIALOG} input[name="result_percentage"]`, '87.5')
    await click(page, 'Create Result', DIALOG); await closed(page)
    await until(() => cnt('school_academic_results', `and exam_year=${YEAR - 1} and result_percentage=87.5`) === 1, 'result created')
    await open(page, `/schools/${school}?tab=academic-results`)
    await click(page, 'All records', 'main', { prefix: true })
    await page.waitForSelector('main button[aria-label="Edit"]')
    await page.click('main button[aria-label="Edit"]')
    await waitForm(page, 'input[name="result_percentage"]')
    await page.$eval(`${DIALOG} input[name="result_percentage"]`, e => { e.focus(); e.select() }); await page.keyboard.type('91')
    await click(page, 'Save Changes', DIALOG); await closed(page)
    await until(() => cnt('school_academic_results', 'and result_percentage=91') === 1, 'result edited')
    await confirmDelete(page, 'main')
    assert(cnt('school_academic_results') === 1, 'Cancel deleted the result')
    await page.click('main button[aria-label="Delete"]')
    await click(page, 'Delete', '[role="alertdialog"]')
    await until(() => cnt('school_academic_results') === 0, 'result deleted')
  })

  // ---------- 7.7 contacts ----------
  await step(page, 'S7.7 contact: add, edit, deactivate, delete', async () => {
    await open(page, addUrl('contacts', 'contact'))
    await waitForm(page, 'input[name="first_name"]')
    await page.type(`${DIALOG} input[name="first_name"]`, 'Qab')
    await page.type(`${DIALOG} input[name="surname"]`, `Contact${R}`)
    await page.type(`${DIALOG} input[name="position"]`, 'Registrar')
    await page.type(`${DIALOG} input[name="email_1"]`, `c.${R.toLowerCase()}@school.example`)
    await click(page, 'Add Contact', DIALOG); await closed(page)
    await until(() => cnt('school_contacts', `and surname='Contact${R}'`) === 1, 'contact created')
    assert(sql(`select is_active from public.school_contacts where school_id='${school}'`) === 't', 'new contact not active')
    await open(page, `/schools/${school}?tab=contacts`)
    await page.click('main button[aria-label="Edit"]')
    await waitForm(page, 'input[name="position"]')
    await typeAtEnd(page, `${DIALOG} input[name="position"]`, ' Lead')
    await click(page, 'Save Changes', DIALOG); await closed(page)
    await until(() => sql(`select position from public.school_contacts where school_id='${school}'`) === 'Registrar Lead', 'contact edited')
    await page.waitForSelector('main button[aria-label^="Mark inactive"]')
    await page.click('main button[aria-label^="Mark inactive"]')
    await until(() => sql(`select is_active from public.school_contacts where school_id='${school}'`) === 'f', 'deactivated')
    await seeText(page, 'No active contacts', 'main')
    await page.click('#show-inactive-contacts')
    await page.waitForSelector('main button[aria-label^="Reactivate"]')
    await seeText(page, 'Inactive', 'main')
    await page.click('main button[aria-label^="Reactivate"]')
    await until(() => sql(`select is_active from public.school_contacts where school_id='${school}'`) === 't', 'reactivated')
    await confirmDelete(page, 'main')
    assert(cnt('school_contacts') === 1, 'Cancel deleted the contact')
    await page.click('main button[aria-label="Delete"]')
    await click(page, 'Delete', '[role="alertdialog"]')
    await until(() => cnt('school_contacts') === 0, 'contact deleted')
  })

  // ---------- 7.8 notes + background info ----------
  await step(page, 'S7.8 note under a category: add, edit, delete', async () => {
    await open(page, addUrl('notes', 'note'))
    await waitForm(page, 'textarea[name="detail"]')
    await chooseNear(page, 'Category', 0)
    await page.type(`${DIALOG} textarea[name="detail"]`, `QAB school note ${R}`)
    await click(page, 'Create Note', DIALOG); await closed(page)
    await until(() => cnt('school_notes', `and detail='QAB school note ${R}'`) === 1, 'note created')
    await open(page, `/schools/${school}?tab=notes`)
    await page.click('main button[aria-label="Edit"]')
    await waitForm(page, 'textarea[name="detail"]')
    await typeAtEnd(page, `${DIALOG} textarea[name="detail"]`, ' edited')
    await click(page, 'Save Changes', DIALOG); await closed(page)
    await until(() => cnt('school_notes', `and detail='QAB school note ${R} edited'`) === 1, 'note edited')
    await confirmDelete(page, 'main')
    assert(cnt('school_notes') === 1, 'Cancel deleted the note')
    await page.click('main button[aria-label="Delete"]')
    await click(page, 'Delete', '[role="alertdialog"]')
    await until(() => cnt('school_notes') === 0, 'note deleted')
  })
  await step(page, 'S7.8 background information under a category: add, edit, delete', async () => {
    await open(page, addUrl('notes', 'info'))
    await waitForm(page, '[name="info"]')
    await chooseNear(page, 'Category', 0)
    await page.type(`${DIALOG} [name="info"]`, `QAB info ${R}`)
    await click(page, 'Add Info', DIALOG); await closed(page)
    await until(() => cnt('school_supplementary_info', `and info='QAB info ${R}'`) === 1, 'info created')
    await open(page, `/schools/${school}?tab=notes`)
    await page.waitForSelector('main button[aria-label="Edit"]')
    // the notes tab also lists notes: pick the Edit button that sits in the background-information section
    await page.evaluate(() => { const rows = [...document.querySelectorAll('main tr, main li, main div')].filter(e => e.innerText?.includes('QAB info') && e.querySelector('button[aria-label="Edit"]')); rows.pop().querySelector('button[aria-label="Edit"]').click() })
    await waitForm(page, '[name="info"]')
    await typeAtEnd(page, `${DIALOG} [name="info"]`, ' edited')
    await click(page, 'Save Changes', DIALOG); await closed(page)
    await until(() => cnt('school_supplementary_info', `and info='QAB info ${R} edited'`) === 1, 'info edited')
    await page.evaluate(() => { const rows = [...document.querySelectorAll('main tr, main li, main div')].filter(e => e.innerText?.includes('QAB info') && e.querySelector('button[aria-label="Delete"]')); rows.pop().querySelector('button[aria-label="Delete"]').click() })
    await page.waitForSelector('[role="alertdialog"]')
    await click(page, 'Cancel', '[role="alertdialog"]'); await pause(500)
    assert(cnt('school_supplementary_info') === 1, 'Cancel deleted the info')
    await page.evaluate(() => { const rows = [...document.querySelectorAll('main tr, main li, main div')].filter(e => e.innerText?.includes('QAB info') && e.querySelector('button[aria-label="Delete"]')); rows.pop().querySelector('button[aria-label="Delete"]').click() })
    await click(page, 'Delete', '[role="alertdialog"]')
    await until(() => cnt('school_supplementary_info') === 0, 'info deleted')
  })

  // ---------- 7.9 documents ----------
  await step(page, 'S7.9 documents: upload, rename, download, delete', async () => {
    await open(page, `/schools/${school}?tab=documents`)
    const input = await page.waitForSelector('input[type="file"]', { hidden: true })
    await input.uploadFile(`${FX}/qab-doc.pdf`)
    await page.waitForSelector('input[placeholder="qab-doc.pdf"]')
    const name = await page.$('input[placeholder="qab-doc.pdf"]')
    await name.evaluate(e => { e.focus(); e.select() }); await name.type(`QAB sdoc ${R}`)
    await click(page, 'Upload 1 file')
    await until(() => cnt('school_documents', `and title='QAB sdoc ${R}'`) === 1, 'document stored')
    await seeText(page, `QAB sdoc ${R}`, 'main')
    await page.waitForFunction(() => !document.querySelector('[data-sonner-toaster] li'), { timeout: 15000 })
    const rowOf = t => `[...document.querySelectorAll('p.truncate')].find(p => p.innerText === ${JSON.stringify(t)}).closest('div.flex')`
    await page.evaluate(`${rowOf(`QAB sdoc ${R}`)}.querySelector('[aria-label="Rename"]').click()`)
    const ri = await page.waitForSelector('main input.h-8')
    await ri.evaluate(e => { e.focus(); e.select() }); await ri.type(`QAB sdoc renamed ${R}`)
    await page.evaluate(() => document.querySelector('main input.h-8').parentElement.querySelector('button.text-emerald-600').click())
    await until(() => cnt('school_documents', `and title='QAB sdoc renamed ${R}'`) === 1, 'renamed')
    await seeText(page, `QAB sdoc renamed ${R}`, 'main').catch(() => { throw new Error('the renamed title did not show in the list after saving (stale list)') })
    const opened = new Promise((resolve, reject) => { const t = setTimeout(() => reject(new Error('no tab for download')), 15000); browser.once('targetcreated', x => { clearTimeout(t); resolve(x) }) }); opened.catch(() => {})
    await page.evaluate(`${rowOf(`QAB sdoc renamed ${R}`)}.querySelector('[aria-label="Download document"]').click()`)
    const target = await opened
    const end = Date.now() + 10000
    while (!target.url().includes('/storage/') && Date.now() < end) await pause(100)
    const url = target.url()
    await (await target.page().catch(() => null))?.close().catch(() => {})
    await page.bringToFront()
    const res = await fetch(url)
    assert(res.ok && new TextDecoder().decode(new Uint8Array(await res.arrayBuffer()).slice(0, 5)) === '%PDF-', `download failed ${url}`)
    await page.evaluate(`${rowOf(`QAB sdoc renamed ${R}`)}.querySelector('[aria-label="Delete"]').click()`)
    await until(() => cnt('school_documents', `and title like 'QAB sdoc%'`) === 0, 'document deleted')
  })

  // ---------- 7.10 visits, courses, bank ----------
  await step(page, 'S7.10 visit: add, edit, delete', async () => {
    await open(page, addUrl('visits', 'visit'))
    await waitForm(page, 'textarea[name="visit_log"]')
    await setValue(page, `${DIALOG} input[name="visit_date"]`, '2026-03-31')
    await page.type(`${DIALOG} textarea[name="visit_log"]`, `QAB visit ${R}`)
    await page.type(`${DIALOG} input[name="result"]`, 'Good')
    await click(page, 'Log Visit', DIALOG); await closed(page)
    await until(() => cnt('school_visits', `and visit_log='QAB visit ${R}' and visit_date='2026-03-31'`) === 1, 'visit created')
    await open(page, `/schools/${school}?tab=visits`)
    await page.click('main button[aria-label="Edit"]')
    await waitForm(page, 'input[name="result"]')
    await typeAtEnd(page, `${DIALOG} input[name="result"]`, ' edited')
    await click(page, 'Save Changes', DIALOG); await closed(page)
    await until(() => cnt('school_visits', `and result='Good edited'`) === 1, 'visit edited')
    await confirmDelete(page, 'main')
    assert(cnt('school_visits') === 1, 'Cancel deleted the visit')
    await page.click('main button[aria-label="Delete"]')
    await click(page, 'Delete', '[role="alertdialog"]')
    await until(() => cnt('school_visits') === 0, 'visit deleted')
  })
  await step(page, 'S7.10 course: add, edit, delete', async () => {
    await open(page, addUrl('courses', 'course'))
    await waitForm(page, 'input[name="description"]')
    await chooseNear(page, 'Course', 0)
    await page.type(`${DIALOG} input[name="description"]`, `QAB course ${R}`)
    await click(page, 'Add Course', DIALOG); await closed(page)
    await until(() => cnt('school_courses', `and description='QAB course ${R}'`) === 1, 'course created')
    const yr = sql(`select school_year from public.school_courses where school_id='${school}'`)
    await open(page, `/schools/${school}?tab=courses&year=${encodeURIComponent(yr)}`)
    await page.waitForSelector('main button[aria-label="Edit"]')
    await page.click('main button[aria-label="Edit"]')
    await waitForm(page, 'input[name="description"]')
    await typeAtEnd(page, `${DIALOG} input[name="description"]`, ' edited')
    await click(page, 'Save Changes', DIALOG); await closed(page)
    await until(() => cnt('school_courses', `and description='QAB course ${R} edited'`) === 1, 'course edited')
    await confirmDelete(page, 'main')
    assert(cnt('school_courses') === 1, 'Cancel deleted the course')
    await page.click('main button[aria-label="Delete"]')
    await click(page, 'Delete', '[role="alertdialog"]')
    await until(() => cnt('school_courses') === 0, 'course deleted')
  })
  await step(page, 'S7.10 bank details: add, edit, delete', async () => {
    await open(page, addUrl('bank-details', 'bank-detail'))
    await waitForm(page, 'input[name="bank_name"]')
    await page.type(`${DIALOG} input[name="bank_name"]`, `QAB Bank ${R}`)
    await page.type(`${DIALOG} input[name="account_number"]`, '12345678')
    await click(page, 'Add Bank', DIALOG); await closed(page)
    await until(() => cnt('school_bank_details', `and bank_name='QAB Bank ${R}'`) === 1, 'bank created')
    await open(page, `/schools/${school}?tab=bank-details`)
    await page.click('main button[aria-label="Edit"]')
    await waitForm(page, 'input[name="bank_name"]')
    await typeAtEnd(page, `${DIALOG} input[name="bank_name"]`, ' Ltd')
    await click(page, 'Save Changes', DIALOG); await closed(page)
    await until(() => cnt('school_bank_details', `and bank_name='QAB Bank ${R} Ltd'`) === 1, 'bank edited')
    assert(sql(`select account_number from public.school_bank_details where school_id='${school}'`) === '12345678', 'account number changed by editing the name')
    await confirmDelete(page, 'main')
    assert(cnt('school_bank_details') === 1, 'Cancel deleted the bank details')
    await page.click('main button[aria-label="Delete"]')
    await click(page, 'Delete', '[role="alertdialog"]')
    await until(() => cnt('school_bank_details') === 0, 'bank deleted')
  })

  // ---------- 7.3 every tab opens with its count ----------
  await step(page, 'S7.3 every school tab opens and shows its count', async () => {
    sql(`insert into public.school_notes (school_id, category_id, detail) values ('${school}', (select id from public.school_note_categories order by id limit 1), 'c1'), ('${school}', (select id from public.school_note_categories order by id limit 1), 'c2')`)
    sql(`insert into public.school_contacts (school_id, first_name, surname) values ('${school}', 'A', 'B')`)
    sql(`insert into public.school_visits (school_id, visit_log) values ('${school}', 'v1'), ('${school}', 'v2'), ('${school}', 'v3')`)
    const keys = ['basic', 'entrance-exams', 'fees', 'academic-results', 'contacts', 'events', 'notes', 'documents', 'communications', 'courses', 'bank-details', 'visits']
    for (const key of keys) {
      await open(page, `/schools/${school}?tab=${key}`)
      await page.waitForSelector('nav[aria-label="School sections"] [aria-current="page"]')
      const href = await page.$eval('nav[aria-label="School sections"] [aria-current="page"]', e => e.getAttribute('href') ?? e.closest('li')?.querySelector('a')?.getAttribute('href') ?? e.innerText)
      assert(String(href).includes(key) || key === 'basic' || /^(Courses|Bank details|Visits)/.test(href), `tab ${key} -> ${href}`)
      assert(!/Something went wrong|couldn.t load/i.test(await page.evaluate(() => document.body.innerText)), `tab ${key} errored`)
    }
    await open(page, `/schools/${school}`)
    const labels = await page.$$eval('nav[aria-label="School sections"] ul > li > a, nav[aria-label="School sections"] button', els => els.map(e => e.innerText.replace(/\s+/g, ' ').trim()))
    console.log('   tabs:', JSON.stringify(labels))
    const has = (name, n) => assert(labels.some(l => l === `${name} ${n}`), `${name} count ${n} missing in ${JSON.stringify(labels)}`)
    has('Fees', 2); has('Contacts', 1); has('Notes', 2)
    assert(labels.some(l => /^More 3/.test(l)), `More count (3 visits) missing in ${JSON.stringify(labels)}`)
  })
} finally {
  cleanup()
  await browser.close()
}
process.exit(summary() ? 1 : 0)
