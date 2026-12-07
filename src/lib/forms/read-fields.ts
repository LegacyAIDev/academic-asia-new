/**
 * The named fields inside an element, read like FormData. For a small form
 * that sits inside a larger one (a deposit inside an application): HTML does
 * not allow a form inside a form, so the inner one is a plain element saved by
 * a button, and this reads its values.
 */
export function readFields(container: HTMLElement | null): { get: (name: string) => string | null } {
  const values = new Map<string, string>()
  container?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input[name], textarea[name], select[name]').forEach(field => {
    if ((field as HTMLInputElement).type === 'checkbox' && !(field as HTMLInputElement).checked) return
    values.set(field.name, field.value)
  })
  return { get: name => values.get(name) ?? null }
}

/** Enter in a text field of an inner form saves that form instead of the outer one. */
export function saveOnEnter(event: React.KeyboardEvent<HTMLElement>, save: () => void) {
  if (event.key === 'Enter' && (event.target as HTMLElement).tagName === 'INPUT') {
    event.preventDefault()
    save()
  }
}
