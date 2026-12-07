/** Helpers shared by the qa-*.e2e.mjs suites: SQL, throwaway users, the admin API. */
import { execFileSync } from 'node:child_process'
import { BASE } from './harness.mjs'

const DB = process.env.E2E_DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
export const sql = query => execFileSync('psql', [DB, '-X', '-A', '-t', '-q', '-c', query], { encoding: 'utf8' }).trim()
export const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
export const rand = () => Math.random().toString(36).slice(2, 8).toUpperCase()

const SUPA = process.env.NEXT_PUBLIC_SUPABASE_URL
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY

/** Creates a confirmed auth user (the trigger makes the profile) and sets its level. */
export async function makeUser(email, password, level, first = 'QA', surname = 'Throwaway') {
  const res = await fetch(`${SUPA}/auth/v1/admin/users`, {
    method: 'POST',
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { first_name: first, surname } }),
  })
  const body = await res.json()
  if (!body.id) throw new Error(`could not create ${email}: ${JSON.stringify(body)}`)
  sql(`update profiles set admin_level = ${level}, first_name='${first}', surname='${surname}', email_1='${email}' where id = '${body.id}'`)
  return body.id
}

export const dropUser = email => sql(`delete from auth.users where email = '${email}'`)

/** Fresh signed-out page in its own browser context. */
export async function anonPage(browser) {
  const context = await browser.createBrowserContext()
  const page = await context.newPage()
  page.setDefaultTimeout(20000)
  return { context, page }
}

export async function loginAs(page, email, password) {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle2', timeout: 120000 })
  await page.type('#email', email)
  await page.type('#password', password)
  await page.click('button[type="submit"]')
}
