/**
 * QA: schools list (checklist 7.1): search by name / city / county / postcode, every filter,
 * sort, paging. Needs psql. Marker: school names QABSCH<rnd> and QABPG<rnd>.
 */
import { assert, click, launch, open, seeText, signIn, step, summary } from './lib/harness.mjs'
import { pause, rnd, sql } from './lib/qab.mjs'

const R = rnd()
const cleanup = () => sql(`delete from public.schools where name like 'QABSCH%' or name like 'QABPG%'`)
cleanup()
const ins = (name, f) => sql(`insert into public.schools (name, city, county, postcode, country_id, gender_type_id, phase_id, institution_type_id, religious_affiliation_id, pupil_count, boarder_count, current_course_fee, county_normalised)
  values ('${name}', ${f.city ? `'${f.city}'` : 'null'}, '${f.county}', '${f.postcode}', ${f.country}, ${f.gender}, ${f.phase}, ${f.inst}, ${f.rel}, ${f.pupils}, ${f.boarders}, ${f.fee}, '${f.county}')`)
const ALPHA = `QABSCH${R} Alpha`, BETA = `QABSCH${R} Beta`, GAMMA = `QABSCH${R} Gamma`
ins(ALPHA, { city: `Qabcity${R}`, county: `Qabshire${R}`, postcode: `QB${R} 1AA`, country: 3, gender: 2, phase: 4, inst: 1, rel: 4, pupils: 500, boarders: 100, fee: 20000 })
ins(BETA, { city: 'Betaton', county: `Betashire${R}`, postcode: `ZZ${R} 9ZZ`, country: 4, gender: 3, phase: 2, inst: 5, rel: 11, pupils: 50, boarders: 0, fee: 40000 })
ins(GAMMA, { city: null, county: `Qabshire${R}`, postcode: 'GG1 1GG', country: 3, gender: 1, phase: 4, inst: 1, rel: 4, pupils: 1000, boarders: 10, fee: 10000 })

/** Names of the rows listed that carry our marker, in order. */
const listed = async (page, marker = `QABSCH${R}`) => {
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]') && document.querySelector('main'), { polling: 100 })
  return page.$$eval('table tbody tr', (rows, m) => rows.map(r => r.innerText.split('\n')[0]).filter(t => t.includes(m)), marker)
}
const expectSet = async (page, url, want, label) => {
  await open(page, url)
  const got = (await listed(page)).map(n => n.replace(`QABSCH${R} `, '').trim()).sort()
  assert(JSON.stringify(got) === JSON.stringify([...want].sort()), `${label}: expected ${want} got ${got}`)
}
const M = `QABSCH${R}`
const q = (extra = '') => `/schools?search=${encodeURIComponent(M)}${extra}`

const browser = await launch()
try {
  const { page } = await signIn(browser, 'manager@aa.test')

  await step(page, 'S7.1 search by name (typed in the box)', async () => {
    await open(page, '/schools')
    await page.type('input[placeholder="Search schools..."]', M)
    await page.waitForFunction(m => location.search.includes(m), { polling: 100 }, M)
    const got = await listed(page)
    assert(got.length === 3, `rows: ${got}`)
    await seeText(page, '3 matching')
  })
  await step(page, 'S7.1 search by city, county, postcode (case-insensitive, partial)', async () => {
    await expectSet(page, `/schools?search=${encodeURIComponent(`qabcity${R}`)}`, ['Alpha'], 'city')
    await expectSet(page, `/schools?search=${encodeURIComponent(`Qabshire${R}`)}`, ['Alpha', 'Gamma'], 'county')
    await expectSet(page, `/schools?search=${encodeURIComponent(`zz${R} 9`)}`, ['Beta'], 'postcode')
    await expectSet(page, `/schools?search=${encodeURIComponent(`QB${R} 1AA`)}`, ['Alpha'], 'postcode alpha')
  })
  await step(page, 'S7.1 every filter (country, gender, phase, county, religion, institution, pupils, boarders, max fee)', async () => {
    await expectSet(page, q('&country=4'), ['Beta'], 'country')
    await expectSet(page, q('&country=3'), ['Alpha', 'Gamma'], 'country 3')
    await expectSet(page, q('&gender=2'), ['Alpha'], 'gender')
    await expectSet(page, q('&phase=2'), ['Beta'], 'phase')
    await expectSet(page, q(`&county=${encodeURIComponent(`Qabshire${R}`)}`), ['Alpha', 'Gamma'], 'county')
    await expectSet(page, q('&religion=11'), ['Beta'], 'religion')
    await expectSet(page, q('&institution=5'), ['Beta'], 'institution')
    await expectSet(page, q('&minPupils=100'), ['Alpha', 'Gamma'], 'min pupils')
    await expectSet(page, q('&minBoarders=50'), ['Alpha'], 'min boarders')
    await expectSet(page, q('&maxFee=20000'), ['Alpha', 'Gamma'], 'max fee')
    await expectSet(page, q('&country=3&phase=4&minPupils=600'), ['Gamma'], 'combined')
  })
  await step(page, 'S7.1 filters driven from the Filters panel, with chips and Clear', async () => {
    await open(page, q())
    await click(page, 'Filters')
    await page.waitForSelector('[data-slot="popover-content"]')
    const labelOf = async text => page.evaluateHandle(t => [...document.querySelectorAll('[data-slot="popover-content"] label')].find(l => l.innerText.trim() === t).parentElement.querySelector('button[role="combobox"]'), text)
    const pickIn = async (label, option) => {
      await (await labelOf(label)).asElement().click()
      await page.waitForSelector('[role="listbox"]')
      await click(page, option, '[role="listbox"]')
      await page.waitForFunction(() => !document.querySelector('[role="listbox"]'))
      await pause(500)
    }
    await pickIn('Type', 'Boys')
    await page.waitForFunction(() => location.search.includes('gender=2'), { polling: 100 })
    let got = await listed(page)
    assert(got.length === 1 && got[0].includes('Alpha'), `after type: ${got}`)
    await seeText(page, 'Boys')
    await page.click('#minPupils'); await page.type('#minPupils', '9999')
    await page.waitForFunction(() => location.search.includes('minPupils=9999'), { polling: 100 })
    await page.waitForFunction(() => document.body.innerText.includes('No schools match'))
    await page.keyboard.press('Escape')
    await click(page, 'Clear')
    await page.waitForFunction(() => !location.search.includes('country') && !location.search.includes('minPupils'), { polling: 100 })
  })
  await step(page, 'S7.1 sort: pupils ascending/descending, name', async () => {
    await open(page, q('&sort=pupil_count'))
    let got = (await listed(page)).map(n => n.match(/(Alpha|Beta|Gamma)/)[1])
    assert(JSON.stringify(got) === '["Beta","Alpha","Gamma"]', `pupils asc ${got}`)
    await open(page, q('&sort=pupil_count&dir=desc'))
    got = (await listed(page)).map(n => n.match(/(Alpha|Beta|Gamma)/)[1])
    assert(JSON.stringify(got) === '["Gamma","Alpha","Beta"]', `pupils desc ${got}`)
    await open(page, q('&sort=current_course_fee'))
    got = (await listed(page)).map(n => n.match(/(Alpha|Beta|Gamma)/)[1])
    assert(JSON.stringify(got) === '["Gamma","Alpha","Beta"]', `fee asc ${got}`)
    // header click toggles
    await open(page, q())
    await click(page, 'Pupils', 'thead')
    await page.waitForFunction(() => location.search.includes('sort=pupil_count'), { polling: 100 })
    await click(page, 'Pupils', 'thead')
    await page.waitForFunction(() => location.search.includes('dir=desc'), { polling: 100 })
    got = (await listed(page)).map(n => n.match(/(Alpha|Beta|Gamma)/)[1])
    assert(JSON.stringify(got) === '["Gamma","Alpha","Beta"]', `header click desc ${got}`)
    await open(page, q('&sort=name&dir=desc'))
    got = (await listed(page)).map(n => n.match(/(Alpha|Beta|Gamma)/)[1])
    assert(JSON.stringify(got) === '["Gamma","Beta","Alpha"]', `name desc ${got}`)
  })
  await step(page, 'S7.1 paging: 55 schools = 50 + 5, Next/Previous/number links', async () => {
    sql(`insert into public.schools (name) select 'QABPG${R} ' || lpad(i::text, 3, '0') from generate_series(1, 55) i`)
    await open(page, `/schools?search=QABPG${R}`)
    assert((await listed(page, `QABPG${R}`)).length === 50, 'page 1 is not 50 rows')
    await seeText(page, '1–50 of 55')
    await click(page, 'Next')
    await page.waitForFunction(() => location.search.includes('page=2'), { polling: 100 })
    await page.waitForFunction(() => document.body.innerText.includes('51–55 of 55'))
    const got = await listed(page, `QABPG${R}`)
    assert(got.length === 5 && got[0].includes('051'), `page 2: ${got}`)
    await click(page, 'Previous')
    await page.waitForFunction(() => !location.search.includes('page=2'), { polling: 100 })
    await seeText(page, '1–50 of 55')
    await open(page, `/schools?search=QABPG${R}&page=2`)
    await click(page, '1', 'nav[aria-label="Pages"]')
    await page.waitForFunction(() => document.body.innerText.includes('1–50 of 55'))
  })
  await step(page, 'S7.1 extra: a search containing a comma or bracket does not crash the list', async () => {
    for (const term of [`${M}, x`, `(${M})`, `${M}%`]) {
      await open(page, `/schools?search=${encodeURIComponent(term)}`)
      const text = await page.evaluate(() => document.body.innerText)
      assert(!/Application error|Something went wrong|Failed to fetch schools/i.test(text), `search "${term}" crashed the list`)
      assert(/Schools/.test(text), `search "${term}" shows no list`)
    }
  })
} finally {
  cleanup()
  await browser.close()
}
process.exit(summary() ? 1 : 0)
