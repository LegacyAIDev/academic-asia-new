/**
 * End-to-end checks for the client's December test round: a deposit and an
 * exam added inside an application are saved and keep the application's
 * unsaved changes; the booking form finds a student by full name; a group
 * examination is one calendar item, not one per candidate.
 * Needs psql on PATH and E2E_DB_URL for the local test database.
 */
import { execFileSync } from 'node:child_process'
import { assert, click, hkDay, launch, open, SEED, seeText, signIn, step, summary } from './lib/harness.mjs'
import { chooseByLabel } from './lib/booking-form.mjs'

const DB = process.env.E2E_DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
const sql = query => execFileSync('psql', [DB, '-X', '-A', '-t', '-q', '-c', query], { encoding: 'utf8' }).trim()
const DIALOG = '[role="dialog"]'
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
const DAY = hkDay(6)

const reset = () => {
  sql(`delete from public.student_individual_exams where subject like 'UAT dec%'`)
  sql(`delete from public.scheduler_bookings where title like 'UAT dec%'`)
  sql(`delete from public.student_applications where aa_remarks like 'UAT dec%' or remarks_to_school = 'UAT dec seed'`)
}
reset()
const applicationId = sql(`insert into public.student_applications (student_id, school_id, entry_year, remarks_to_school)
  values ('${SEED.student}', '${SEED.brighton}', 2028, 'UAT dec seed') returning id`).split('\n')[0]

const browser = await launch()
try {
  const { page } = await signIn(browser, 'manager@aa.test')

  await step(page, 'a deposit and an exam added inside an application are saved, and the unsaved edit stays', async () => {
    await open(page, `/students/${SEED.student}/applications/${applicationId}`)
    await click(page, 'Edit application')
    await page.waitForSelector(`${DIALOG} textarea[name="aa_remarks"], ${DIALOG} input[name="aa_remarks"]`)
    await pause(500)
    await page.$$eval(`${DIALOG} details`, els => els.forEach(el => el.setAttribute('open', '')))
    const remarks = `${DIALOG} [name="aa_remarks"]`
    await page.type(remarks, 'UAT dec unsaved note')

    await click(page, 'Add Deposit', DIALOG)
    await page.waitForSelector(`${DIALOG} input[name="amount"]`)
    await page.type(`${DIALOG} input[name="amount"]`, '1234')
    await click(page, 'Add', DIALOG)
    await page.waitForFunction(() => !document.querySelector('[role="dialog"] input[name="amount"]'), { polling: 100, timeout: 20000 })
    assert(sql(`select count(*) from public.student_application_deposits where application_id = '${applicationId}' and amount = 1234`) === '1', 'deposit not saved')
    assert(await page.$(DIALOG), 'the application dialog closed')
    assert(await page.$eval(remarks, el => el.value) === 'UAT dec unsaved note', 'the unsaved application edit was lost')

    await click(page, 'Add Exam', DIALOG)
    await page.waitForSelector(`${DIALOG} input[name="exam_subject"]`)
    await page.type(`${DIALOG} input[name="exam_subject"]`, 'UAT dec maths')
    // Enter in the exam row saves the exam, not the application.
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => !document.querySelector('[role="dialog"] input[name="exam_subject"]'), { polling: 100, timeout: 20000 })
    assert(sql(`select count(*) from public.student_individual_exams where application_id = '${applicationId}' and subject = 'UAT dec maths'`) === '1', 'exam request not created')
    assert(await page.$eval(remarks, el => el.value) === 'UAT dec unsaved note', 'the unsaved application edit was lost after the exam')

    await click(page, 'Save changes', DIALOG)
    await page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { polling: 100, timeout: 60000 })
    assert(sql(`select aa_remarks from public.student_applications where id = '${applicationId}'`) === 'UAT dec unsaved note', 'application edit not saved')
    sql(`delete from public.student_application_deposits where application_id = '${applicationId}'`)
  })

  await step(page, 'the booking form finds a student by the full name as shown', async () => {
    await open(page, '/scheduler')
    await click(page, 'New booking')
    await page.waitForSelector(DIALOG)
    await pause(500)
    await chooseByLabel(page, 'Type', 'Consultation')
    await click(page, 'Search students...', DIALOG, { prefix: true })
    await page.waitForSelector('input[placeholder="Name or student code..."]')
    await page.type('input[placeholder="Name or student code..."]', 'Lucas Ng')
    await seeText(page, 'Lucas', '[role="listbox"], [cmdk-list]')
    await page.keyboard.press('Escape')
  })

  await step(page, 'a group examination is one calendar item, not one per candidate', async () => {
    const manager = sql(`select id from auth.users where email = 'manager@aa.test'`)
    const other = sql(`select id from public.students where id <> '${SEED.student}' order by created_at limit 1`)
    sql(`select set_config('request.jwt.claims', '{"sub":"${manager}","role":"authenticated"}', false);
      select public.scheduler_confirm_booking(public.scheduler_save_booking(jsonb_build_object(
        'title', 'UAT dec group', 'booking_type', 'group_examination', 'start_at', '${DAY}T02:00:00Z', 'end_at', '${DAY}T03:00:00Z',
        'location_type', 'room', 'room_id', (select id from public.scheduler_rooms where display_name = 'Exam Room'), 'seats_required', 2),
        jsonb_build_array(jsonb_build_object('student_id', '${SEED.student}', 'role', 'candidate', 'seat_no', 1),
                          jsonb_build_object('student_id', '${other}', 'role', 'candidate', 'seat_no', 2))))`)
    const exams = sql(`select count(*) from public.scheduler_booking_attendees a join public.scheduler_bookings b on b.id = a.booking_id
      where b.title = 'UAT dec group' and a.exam_id is not null`)
    assert(exams === '2', `exam records for the two candidates: ${exams}`)
    const items = sql(`select count(*) from public.scheduler_calendar_items where local_date = '${DAY}' and start_at = '${DAY}T02:00:00Z'`)
    assert(items === '1', `calendar items for one group exam: ${items}`)
  })
} finally {
  reset()
  await browser.close()
}
process.exit(summary() ? 1 : 0)
