import { addDays, isDay, mondayOf } from './calendar.js'

export const storageKey = 'timetable.term.v1'

export function validateTerm(start, weeks) {
  if (!isDay(start)) return { field: 'start', error: '请选择有效的开学日期。' }
  const monday = mondayOf(start)
  if (monday !== start) {
    const [, month, day] = monday.split('-').map(Number)
    return { field: 'start', error: `请选择星期一。所选日期所在周的周一是 ${month} 月 ${day} 日。` }
  }
  const count = typeof weeks === 'string' && /^\d+$/.test(weeks) ? Number(weeks) : weeks
  if (!Number.isSafeInteger(count) || count < 1) {
    return { field: 'weeks', error: '学期总周数必须是正整数。' }
  }
  // 课程可以从任意教学周跳转，最后一周必须能完整显示到周日。
  try {
    addDays(start, 7 * count - 1)
  } catch {
    return { field: 'weeks', error: '学期结束日期超出可显示的年份，请检查总周数。' }
  }
  return { term: { start, weeks: count } }
}

export function loadTerm() {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey))
    if (!Number.isSafeInteger(data?.weeks)) return null
    return validateTerm(data.start, data.weeks).term ?? null
  } catch {
    return null
  }
}

export function saveTerm(term) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(term))
    return true
  } catch {
    // 私密浏览、空间不足等情况仍允许在本次会话中使用设置。
    return false
  }
}

export function bindSettings(getTerm, onSave, preparePanel) {
  const dialog = document.querySelector('#settings-dialog')
  const form = document.querySelector('#settings-form')
  const { start, weeks } = form.elements
  const error = document.querySelector('#settings-error')
  const changeHint = document.querySelector('#term-change')
  let afterSave

  function clearError() {
    error.textContent = ''
    for (const input of [start, weeks]) {
      input.removeAttribute('aria-invalid')
      input.removeAttribute('aria-errormessage')
    }
  }

  function openSettings(continuation) {
    afterSave = continuation
    const current = getTerm()
    start.value = current?.start ?? ''
    weeks.value = current?.weeks ?? ''
    document.querySelector('#settings-context').hidden = !continuation
    changeHint.hidden = true
    clearError()
    preparePanel(Boolean(continuation))
    dialog.showModal()
    dialog.scrollTop = 0
  }
  document.querySelector('#settings-button').addEventListener('click', () => openSettings())
  start.addEventListener('input', () => {
    changeHint.hidden = !getTerm() || !start.value || getTerm().start === start.value
  })
  document.querySelector('#cancel-settings').addEventListener('click', () => dialog.close())
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close()
  })
  form.addEventListener('input', clearError)
  form.addEventListener('submit', event => {
    event.preventDefault()
    clearError()
    const result = validateTerm(start.value, weeks.value.trim())
    if (result.error) {
      const input = form.elements[result.field]
      input.setAttribute('aria-invalid', 'true')
      input.setAttribute('aria-errormessage', error.id)
      error.textContent = result.error
      input.focus()
      return
    }
    const saved = saveTerm(result.term)
    dialog.close()
    onSave(result.term, saved)
    afterSave?.()
  })
  return openSettings
}
