import type { SupabaseClient } from '@supabase/supabase-js'

/** The next student code after the highest in use: S000123 → S000124. */
export async function nextStudentCode(supabase: SupabaseClient): Promise<string> {
  const { data } = await supabase
    .from('students')
    .select('student_code')
    .like('student_code', 'S%')
    .order('student_code', { ascending: false })
    .limit(1)
  const latest = (data as { student_code: string | null }[] | null)?.[0]?.student_code
  if (!latest) return 'S000001'
  const num = parseInt(latest.replace('S', ''), 10)
  return `S${String(num + 1).padStart(6, '0')}`
}

const UNIQUE_VIOLATION = '23505'
const ATTEMPTS = 5

/**
 * Inserts a student with the next free code. Two people adding a student at
 * the same moment read the same "next" code; the unique index keeps one of
 * them, and the other retries with the code after it instead of failing
 * (UAT QA, Dec).
 */
export async function insertStudentWithCode<Row extends Record<string, unknown>>(
  supabase: SupabaseClient,
  row: Row,
): Promise<{ data: { id: string } | null; error: { code?: string; message: string } | null }> {
  let lastError: { code?: string; message: string } | null = null
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const student_code = await nextStudentCode(supabase)
    const { data, error } = await supabase.from('students').insert({ ...row, student_code }).select('id').single()
    if (!error) return { data: data as { id: string }, error: null }
    lastError = error
    if (error.code !== UNIQUE_VIOLATION || !error.message.includes('student_code')) break
    // Let the other save land, so the next read sees its code.
    await new Promise(resolve => setTimeout(resolve, 30 + Math.random() * 120))
  }
  return { data: null, error: lastError }
}
