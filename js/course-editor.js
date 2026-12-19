import { colors, slot, suggestColor, validateCourse, weekdays } from './courses.js'

const colorNames = { teal: '青绿', blue: '蓝色', purple: '紫色', orange: '橙色', coral: '珊瑚红', yellow: '黄色' }

function choiceGroup(id, field, values, onChange) {
  const group = document.getElementById(id)
  const buttons = values.map(([value, label]) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset[field] = value
    if (field === 'color') button.setAttribute('aria-label', label)
    else button.textContent = label
    button.addEventListener('click', () => onChange(field, value))
    group.append(button)
    return button
  })
  return buttons
}

// 正常学期使用原生滚轮选择。异常长的旧学期避免一次创建海量选项。
function weekField(id, weeks, value) {
  const old = document.getElementById(id)
  const field = document.createElement(weeks <= 520 ? 'select' : 'input')
  field.id = id
  field.setAttribute('aria-label', old.getAttribute('aria-label'))
  if (field.tagName === 'SELECT') {
    for (let i = 1; i <= weeks; i++) field.add(new Option(`第${i}周`, i))
  } else {
    field.type = 'number'
    field.inputMode = 'numeric'
    field.min = 1
    field.max = weeks
  }
  field.value = value
  old.replaceWith(field)
  return field
}

export function createCourseEditor(commit, beginCopy) {
  const dialog = document.querySelector('#course-dialog')
  const form = document.querySelector('#course-form')
  const name = document.querySelector('#course-name')
  const location = document.querySelector('#course-location')
  const error = document.querySelector('#course-error')
  const hint = document.querySelector('#course-hint')
  const save = document.querySelector('#save-course')
  const copy = document.querySelector('#copy-course')
  const remove = document.querySelector('#delete-course')
  const confirmation = document.querySelector('#delete-panel')
  const cancelDelete = document.querySelector('#cancel-delete')
  const groups = {
    day: choiceGroup('course-days', 'day', weekdays.map((day, i) => [i + 1, day]), choose),
    period: choiceGroup('course-periods', 'period', [1, 2, 3, 4, 5].map(p => [p, slot(p).label + '节']), choose),
    part: choiceGroup('course-parts', 'part', [['full', '整个大节'], ['first', ''], ['second', '']], choose),
    color: choiceGroup('course-colors', 'color', colors.map(color => [color, colorNames[color]]), choose),
  }
  let original, draft, courses, term, start, end, manualColor, pasting

  function updateChoices() {
    for (const [field, buttons] of Object.entries(groups)) {
      for (const button of buttons) {
        button.setAttribute('aria-pressed', String(draft[field]) === button.dataset[field])
      }
    }
    const { period, part } = draft
    groups.part[1].textContent = `仅第${period * 2 - 1}节`
    groups.part[2].textContent = `仅第${period * 2}节`
    const time = slot(period, part)
    document.querySelector('#course-time').textContent = `${time.start}–${time.end}  ·  ${time.minutes}分钟`
  }

  function updateCount() {
    const count = Number(end.value) - Number(start.value) + 1
    const scope = original && !dialog.classList.contains('confirming') ? '修改整条排课 · ' : ''
    document.querySelector('#course-count').textContent =
      count > 0 && start.value && end.value ? `${scope}共${count}次` : '请调整周次'
  }

  function showError(message) {
    error.textContent = message
    error.scrollIntoView({ block: 'nearest' })
  }

  function setDeleting(active) {
    confirmation.hidden = !active
    remove.hidden = !original || active
    copy.hidden = !original || active
    dialog.classList.toggle('confirming', active)
    updateCount()
  }

  function clearWarnings() {
    error.textContent = ''
    name.removeAttribute('aria-invalid')
    if (!confirmation.hidden) setDeleting(false)
  }

  function choose(field, value) {
    clearWarnings()
    if (field === 'color') manualColor = true
    draft[field] = value
    updateChoices()
  }

  form.addEventListener('input', event => {
    clearWarnings()
    if (event.target === start || event.target === end) updateCount()
    if (event.target === name && !manualColor) {
      draft.color = suggestColor(courses, name.value)
      updateChoices()
    }
  })
  form.addEventListener('change', updateCount)

  function finish(record) {
    const message = commit({ original, record, term, courses, pasting })
    if (message) {
      setDeleting(false)
      showError(message)
    } else {
      dialog.close()
    }
  }

  function formRecord() {
    return {
      ...draft,
      name: name.value,
      location: location.value,
      startWeek: Number(start.value),
      endWeek: Number(end.value),
    }
  }

  copy.addEventListener('click', () => {
    // 复制的是已保存的独立记录，不能在切回网格时丢弃用户的编辑。
    const current = formRecord()
    if (original.endWeek > term.weeks && end.value === '') current.endWeek = original.endWeek
    if (Object.keys(current).some(key => current[key] !== original[key])) {
      return showError('有未保存的修改，请先保存修改或取消编辑后再复制。')
    }
    const message = beginCopy(original, term, courses)
    if (message) return showError(message)
    dialog.close()
  })

  form.addEventListener('submit', event => {
    event.preventDefault()
    clearWarnings()
    const record = formRecord()
    record.name = record.name.trim()
    record.location = record.location.trim()
    const issue = validateCourse(record, term.weeks, courses)
    if (issue) {
      if (issue.field === 'name') {
        name.setAttribute('aria-invalid', 'true')
        name.focus()
      }
      showError(issue.error)
      return
    }
    finish(record)
  })

  document.querySelector('#cancel-course').addEventListener('click', () => dialog.close())
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close()
  })
  dialog.addEventListener('cancel', event => {
    if (!confirmation.hidden) {
      event.preventDefault()
      cancelDelete.click()
    }
  })
  remove.addEventListener('click', () => {
    // 删除作用于已保存的排课，不能使用尚未保存的星期或周次。
    const { name, startWeek, endWeek, day } = original
    const range = startWeek === endWeek ? startWeek : `${startWeek}–${endWeek}`
    document.querySelector('#delete-title').textContent = `删除「${name}」？`
    document.querySelector('#delete-description').textContent = startWeek === endWeek
      ? `将删除第${range}周${weekdays[day - 1]}的这次课程。`
      : `将删除第${range}周每${weekdays[day - 1]}的全部${endWeek - startWeek + 1}次课程。`
    clearWarnings()
    setDeleting(true)
    cancelDelete.focus({ preventScroll: true })
    confirmation.scrollIntoView({ block: 'nearest' })
  })
  cancelDelete.addEventListener('click', () => {
    setDeleting(false)
    remove.focus()
  })
  document.querySelector('#confirm-delete').addEventListener('click', () => finish(null))

  return function openEditor(selection, week, activeTerm, records, paste) {
    term = activeTerm
    courses = records
    pasting = Boolean(paste)
    original = courses.find(c => c.id === selection.id)
    const inTerm = week >= 1 && week <= term.weeks
    draft = original ? { ...original } : paste?.record ?? {
      ...selection, id: crypto.randomUUID(), color: suggestColor(courses),
      startWeek: inTerm ? week : 1, endWeek: term.weeks,
    }
    manualColor = Boolean(original || pasting)
    name.value = draft.name ?? ''
    location.value = draft.location ?? ''
    start = weekField('start-week', term.weeks, draft.startWeek)
    end = weekField('end-week', term.weeks, draft.endWeek)
    document.querySelector('#course-title').textContent = original ? '编辑课程' : pasting ? '粘贴课程' : '添加课程'
    save.textContent = original ? '保存修改' : pasting ? '确认粘贴' : '保存课程'
    hint.textContent = pasting ? paste.hint
      : !inTerm ? '本周不在学期内，保存后将前往课程起始周。'
      : draft.endWeek > term.weeks ? '学期已缩短，请重新选择结束周。' : ''
    hint.hidden = !hint.textContent
    dialog.classList.toggle('editing', Boolean(original || pasting))
    setDeleting(false)
    clearWarnings()
    // 粘贴冲突随面板打开立即展示，小屏也无需滚到底部才能得知原因。
    if (pasting) hint.after(error)
    else save.before(error)
    if (paste?.error) error.textContent = paste.error
    updateChoices()
    dialog.showModal()
    dialog.scrollTop = 0
  }
}
