/**
 * QA: staff, access-level matrix, per-person overrides and server-side seniority rules (checklist section 12).
 * Throwaway users qa.<x>@aa.test; level 8 ("Basic", nobody else on it) is the one whose matrix is edited and restored.
 */
import { assert, click, launch, open, seeText, signIn, step, summary } from './lib/harness.mjs'
import { anonPage, dropUser, loginAs, makeUser, pause, rand, sql } from './lib/qa-util.mjs'

const MARK = `QAH${rand()}`
const PW = `Qa-${rand()}x5`
const mail = k => `qa.${k}.${rand().toLowerCase()}@aa.test`
const E = { a: mail('a'), b: mail('b'), w: mail('w'), p: mail('p'), n: mail('n') }
const D = '[role="dialog"]'
const snapshot = sql(`select coalesce(string_agg(module_id||':'||access, ',' order by module_id),'') from admin_level_permissions where admin_level=8`)
const reset = () => {
  for (const e of Object.values(E)) dropUser(e)
  sql(`delete from admin_level_permissions where admin_level=8`)
  for (const kv of snapshot.split(',').filter(Boolean)) { const [m, a] = kv.split(':'); sql(`insert into admin_level_permissions values (8, ${m}, ${a})`) }
}
const menu = page => page.$$eval('aside ul[role="list"] > li', li => li.map(x => x.querySelector(':scope > a, :scope > button')?.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean))
const ids = {}
async function actionIds(page, route) {
  const bodies = []
  const h = r => { if (/_next\/static\/chunks\/.*\.js/.test(r.url())) bodies.push(r.text().catch(() => '')) }
  page.on('response', h)
  await open(page, route)
  const all = await Promise.all(bodies)
  page.off('response', h)
  for (const b of all) for (const m of String(b).matchAll(/createServerReference\)?\(\s*"([0-9a-f]{40,})"[^)]*?"(\w+)"\s*\)/g)) ids[m[2]] = m[1]
}
const call = (page, route, name, args) => page.evaluate(async (path, id, a) => {
  const res = await fetch(path, { method: 'POST', headers: { 'Next-Action': id, 'Content-Type': 'text/plain;charset=UTF-8', Accept: 'text/x-component' }, body: JSON.stringify(a) })
  const t = await res.text(); return (t.match(/"success":(true|false)(,"error":"([^"]*)")?/) ?? [t.slice(0, 120)]).slice(1).join(' ')
}, route, ids[name], args)

reset()
const browser = await launch()
try {
  const idA = await makeUser(E.a, PW, 8, 'Alpha', `${MARK}A`)
  const idB = await makeUser(E.b, PW, 6, 'Bravo', `${MARK}B`)
  const idW = await makeUser(E.w, PW, 3, 'Writer', `${MARK}W`)   // manager with staff write via override
  const idP = await makeUser(E.p, PW, 3, 'Peer', `${MARK}P`)      // manager peer
  sql(`update profiles set department_id=2 where id='${idA}'`); sql(`update profiles set department_id=3 where id in ('${idB}','${idW}')`)
  sql(`insert into profile_permission_overrides(profile_id,module_id,access) values ('${idW}', 6, 2)`)
  const adminId = sql(`select id from auth.users where email='admin@aa.test'`)

  const admin = await signIn(browser, 'admin@aa.test')
  const ap = admin.page
  await ap.setViewport({ width: 1512, height: 982 })
  const names = () => ap.$$eval('tbody tr', rows => rows.map(r => r.querySelector('td a')?.innerText.trim()))

  await step(ap, 'S12.1 staff list: search, level and department filters give the right people', async () => {
    const cases = [[`search=${MARK}`, `surname like '${MARK}%'`], [`search=${MARK}&level=8`, `surname like '${MARK}%' and admin_level=8`], [`search=${MARK}&level=3`, `surname like '${MARK}%' and admin_level=3`], [`search=${MARK}&department=3`, `surname like '${MARK}%' and department_id=3`], [`search=${MARK}&level=3&department=3`, `surname like '${MARK}%' and admin_level=3 and department_id=3`], [`search=bravo%20${MARK}b`, `first_name='Bravo'`], [`search=${E.a.split('@')[0]}`, `email_1='${E.a}'`], [`search=${MARK}&level=0`, `false`], ['level=8', `admin_level=8`], ['department=2', `department_id=2`]]
    const bad = []
    for (const [qs, where] of cases) {
      await open(ap, `/staff?${qs}`)
      const got = (await names()).filter(Boolean).sort()
      const want = sql(`select trim(coalesce(first_name,'')||' '||coalesce(surname,'')) from profiles where ${where}`).split('\n').filter(Boolean).sort()
      if (got.join('|') !== want.join('|')) bad.push(`${qs}: page [${got}] vs db [${want}]`)
    }
    assert(bad.length === 0, bad.join(' ;; '))
  })

  await step(ap, 'S12.2 add via drawer, deactivated cannot sign in, reactivate, delete (deletes the sign-in too)', async () => {
    const email = mail('ui')
    E.ui = email
    await open(ap, '/staff?add=staff')
    await ap.waitForSelector(`${D} input[name="first_name"]`); await pause(600)
    await ap.type(`${D} input[name="first_name"]`, 'Ui'); await ap.type(`${D} input[name="surname"]`, `${MARK}UI`)
    await ap.type(`${D} input[name="email_1"]`, email); await ap.type(`${D} input[name="password"]`, PW)
    const { choose } = await import('./lib/harness.mjs')
    await choose(ap, '#staff-access-level', 'Basic')
    await Promise.all([ap.waitForFunction(() => /^\/staff\/[0-9a-f-]{36}$/.test(location.pathname), { timeout: 60000 }), click(ap, 'Add staff member', D)])
    const id = ap.url().split('/').pop()
    // can sign in
    const t = await anonPage(browser); await loginAs(t.page, email, PW)
    await t.page.waitForFunction(() => location.pathname === '/', { timeout: 30000 }); await t.context.close()
    await ap.click('button[aria-label="More actions"]'); await click(ap, 'Deactivate', '[role="menu"]'); await click(ap, 'Deactivate', '[role="alertdialog"]'); await seeText(ap, 'Deactivated')
    const t2 = await anonPage(browser); await loginAs(t2.page, email, PW); await pause(2500)
    assert(new URL(t2.page.url()).pathname === '/login', 'deactivated person got in'); await t2.context.close()
    await ap.click('button[aria-label="More actions"]'); await click(ap, 'Reactivate', '[role="menu"]'); await click(ap, 'Reactivate', '[role="alertdialog"]'); await seeText(ap, 'Can sign in')
    await ap.click('button[aria-label="More actions"]'); await click(ap, 'Delete', '[role="menu"]')
    await click(ap, 'Delete', '[role="alertdialog"]')
    await ap.waitForFunction(() => location.pathname === '/staff', { timeout: 30000 })
    assert(sql(`select count(*) from auth.users where id='${id}'`) === '0' && sql(`select count(*) from profiles where id='${id}'`) === '0', 'rows remain after delete')
    await open(ap, `/staff?search=${MARK}UI`); assert((await names()).filter(Boolean).length === 0, 'deleted person still listed')
    const t3 = await anonPage(browser); await loginAs(t3.page, email, PW); await pause(2500)
    assert(new URL(t3.page.url()).pathname === '/login', 'deleted person can sign in'); await t3.context.close()
  })

  await step(ap, 'S12.3 password for a colleague works; a manager cannot change a more senior account (UI and crafted calls)', async () => {
    // admin sets Bravo's password through the UI
    await open(ap, `/staff/${idB}`)
    await ap.click('button[aria-label="More actions"]'); await click(ap, 'Reset password', '[role="menu"]')
    await ap.waitForSelector('#staff-new-password'); await pause(400)
    await ap.type('#staff-new-password', 'NewPass-123'); await click(ap, 'Set password', D); await seeText(ap, 'New password set')
    const t = await anonPage(browser); await loginAs(t.page, E.b, 'NewPass-123'); await t.page.waitForFunction(() => location.pathname === '/', { timeout: 30000 }); await t.context.close()
    // manager-level writer
    const w = await anonPage(browser); const wp = w.page
    await loginAs(wp, E.w, PW); await wp.waitForFunction(() => location.pathname === '/', { timeout: 30000 })
    await actionIds(wp, `/staff/${adminId}`)
    console.log('    action ids:', ['setStaffPassword', 'deleteStaff', 'setStaffActive', 'updateStaff', 'setProfilePermissions'].map(n => `${n}:${ids[n] ? 'y' : 'n'}`).join(' '))
    const route = `/staff/${adminId}`
    const out = {
      password: await call(wp, route, 'setStaffPassword', [adminId, 'Hacked-pass-1']),
      deactivate: await call(wp, route, 'setStaffActive', [adminId, false]),
      delete: await call(wp, route, 'deleteStaff', [adminId]),
      promote: await call(wp, route, 'updateStaff', [idW, { admin_level: 0 }]),
      override: await call(wp, route, 'setProfilePermissions', [adminId, { 1: 0 }]),
    }
    console.log('    manager vs admin:', JSON.stringify(out))
    for (const [k, v] of Object.entries(out)) assert(v.startsWith('false'), `${k} was not refused: ${v}`)
    assert(sql(`select count(*) from auth.users where id='${adminId}' and banned_until is null`) === '1', 'admin got banned/deleted')
    // admin password still works
    const chk = await anonPage(browser); await loginAs(chk.page, 'admin@aa.test', process.env.E2E_PASSWORD); await chk.page.waitForFunction(() => location.pathname === '/', { timeout: 30000 }); await chk.context.close()
    // UI: the same refusal shown to the person
    await open(wp, `/staff/${adminId}`)
    await wp.click('button[aria-label="More actions"]'); await click(wp, 'Reset password', '[role="menu"]')
    await wp.waitForSelector('#staff-new-password'); await pause(400)
    await wp.type('#staff-new-password', 'Hacked-pass-2'); await click(wp, 'Set password', D); await pause(1500)
    const msg = await wp.evaluate(() => document.body.innerText.replace(/\s+/g, ' '))
    assert(/cannot modify a staff member with a higher access level/i.test(msg), 'no refusal message shown in the UI')
    // peers are allowed
    const peer = await call(wp, route, 'setStaffPassword', [idP, 'Peer-pass-123'])
    console.log('    manager vs peer manager:', peer)
    assert(peer.startsWith('true'), `peer password change refused: ${peer}`)
    // level changes above own: refused
    const esc = await call(wp, route, 'updateStaff', [idB, { admin_level: 0 }])
    assert(esc.startsWith('false'), `escalation allowed: ${esc}`)
    await w.context.close()
  })

  await step(ap, 'S12.4 access-level matrix: changing a level changes what its staff can open (restored afterwards)', async () => {
    const u = await anonPage(browser); const up = u.page
    await loginAs(up, E.a, PW); await up.waitForFunction(() => location.pathname === '/', { timeout: 30000 })
    await open(up, '/schools/new'); assert(new URL(up.url()).pathname === '/403', 'level 8 could add schools before the change')
    await open(up, '/staff'); assert(new URL(up.url()).pathname === '/403', 'level 8 opens staff')
    await open(ap, '/settings/access-levels')
    await click(ap, 'Basic', '[role="tablist"]', { prefix: true }); await pause(500)
    await ap.click('button[role="radio"][aria-label="Schools: View and change"]')
    await ap.click('button[role="radio"][aria-label="Events: No access"]')
    await click(ap, 'Save Basic', 'main'); await seeText(ap, 'Access level saved')
    assert(sql(`select string_agg(module_id||':'||access, ',' order by module_id) from admin_level_permissions where admin_level=8`).includes('3:2'), 'schools not saved as write')
    await open(up, '/')
    assert(!(await menu(up)).includes('Events'), 'Events still in menu after removal')
    await open(up, '/events'); assert(new URL(up.url()).pathname === '/403', '/events still opens')
    await open(up, '/schools/new'); assert(new URL(up.url()).pathname !== '/403', '/schools/new still 403 after granting write')
    // restore through the UI
    await open(ap, '/settings/access-levels'); await click(ap, 'Basic', '[role="tablist"]', { prefix: true }); await pause(500)
    await ap.click('button[role="radio"][aria-label="Schools: View"]'); await ap.click('button[role="radio"][aria-label="Events: View"]')
    await click(ap, 'Save Basic', 'main'); await seeText(ap, 'Access level saved')
    const now = sql(`select coalesce(string_agg(module_id||':'||access, ',' order by module_id),'') from admin_level_permissions where admin_level=8`)
    assert(now === snapshot, `level 8 not restored: ${now} vs ${snapshot}`)
    await open(up, '/schools/new'); assert(new URL(up.url()).pathname === '/403', 'write still granted after restore')
    await u.context.close()
  })

  await step(ap, 'S12.5 per-person overrides on a staff record take effect and are removed again', async () => {
    const u = await anonPage(browser); const up = u.page
    await loginAs(up, E.a, PW); await up.waitForFunction(() => location.pathname === '/', { timeout: 30000 })
    await open(up, '/')
    assert((await menu(up)).includes('Events'), 'Events missing at baseline')
    await open(ap, `/staff/${idA}`)
    await click(ap, 'Edit details', 'main'); await ap.waitForSelector(`${D} input[name="surname"]`); await pause(600)
    await ap.evaluate(() => { const d = [...document.querySelectorAll('[role="dialog"] details')].find(x => x.innerText.includes('Advanced')); d.open = true })
    await ap.click(`${D} button[role="radio"][aria-label="Events: No access"]`)
    await seeText(ap, 'Changed', D)
    await click(ap, 'Save changes', D); await pause(2000)
    assert(sql(`select count(*) from profile_permission_overrides where profile_id='${idA}' and module_id=4 and access=0`) === '1', 'override not stored')
    await open(up, '/'); assert(!(await menu(up)).includes('Events'), 'override not applied after reload')
    await open(up, '/events'); assert(new URL(up.url()).pathname === '/403', 'override: /events still opens')
    // remove it
    await open(ap, `/staff/${idA}`)
    await click(ap, 'Edit details', 'main'); await ap.waitForSelector(`${D} input[name="surname"]`); await pause(600)
    await ap.evaluate(() => { const d = [...document.querySelectorAll('[role="dialog"] details')].find(x => x.innerText.includes('Advanced')); d.open = true })
    await click(ap, 'Reset', D); await click(ap, 'Save changes', D); await pause(2000)
    assert(sql(`select count(*) from profile_permission_overrides where profile_id='${idA}'`) === '0', 'override not removed')
    await open(up, '/'); assert((await menu(up)).includes('Events'), 'Events not back after removing override')
    await u.context.close()
  })
  await admin.context.close()
} finally {
  reset()
  await browser.close()
}
process.exit(summary() ? 1 : 0)
