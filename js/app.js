import { addDays, localDay, mondayOf, termWeek } from './calendar.js'
import { createTimetable } from './timetable.js'
import { bindSettings, loadTerm, storageKey } from './settings.js'
import { courseKey, loadCourses, saveCourses } from './courses.js'
import { createCourseEditor } from './course-editor.js'
import { bindPreferences } from './preferences.js'

const render = createTimetable(document.querySelector('#timetable'), openSlot)
const editCourse = createCourseEditor(commitCourse)
let term = loadTerm()
let records = loadCourses(term?.start)
// null 表示跟随本周。浏览其他周时，午夜更新高亮但不跳回本周。
let selected = null
let midnightTimer

function refresh() {
  const now = new Date()
  const today = localDay(now)
  const current = mondayOf(today)
  if (selected === current) selected = null
  render(selected ?? current, today, term, records.courses)

  const midnight = new Date(now)
  midnight.setHours(24, 0, 0, 0)
  clearTimeout(midnightTimer)
  midnightTimer = setTimeout(refresh, midnight - now + 50)
}

function turnWeek(direction) {
  selected = addDays(selected ?? mondayOf(localDay()), 7 * direction)
  refresh()
}

document.querySelector('#previous').addEventListener('click', () => turnWeek(-1))
document.querySelector('#next').addEventListener('click', () => turnWeek(1))
document.querySelector('#today').addEventListener('click', () => {
  selected = null
  refresh()
})

let noticeTimer
function notify(message) {
  const notice = document.querySelector('#notice')
  notice.textContent = message
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => { notice.textContent = '' }, 5000)
}

let beforeRestore
const preparePanel = bindPreferences(undo => {
  term = loadTerm()
  records = loadCourses(term?.start)
  if (undo) selected = beforeRestore
  else {
    beforeRestore = selected
    selected = null
    // 恢复往期课表时直接进入有课程的教学周，避免误以为导入了空表。
    const week = viewedWeek()
    if (term && (week < 1 || week > term.weeks)) {
      const starts = records.courses.map(course => course.startWeek).filter(w => w <= term.weeks)
      selected = addDays(term.start, 7 * ((starts.length ? Math.min(...starts) : 1) - 1))
    }
  }
  refresh()
}, notify)

const openSettings = bindSettings(() => term, (updated, saved) => {
  term = updated
  records = loadCourses(term.start)
  refresh()
  if (!saved) notify('无法保存到本机，学期设置仅在当前页面有效。')
  else if (records.error) notify(records.error)
}, preparePanel)

function viewedWeek() {
  return termWeek(selected ?? mondayOf(localDay()), term)
}

function openSlot(selection) {
  if (!term) return openSettings(() => openSlot(selection))
  if (records.error) {
    records = loadCourses(term.start)
    if (records.error) return notify(records.error)
    refresh()
  }
  editCourse(selection, viewedWeek(), term, records.courses)
}

function commitCourse({ original, record, term: openedTerm, courses }) {
  // 若编辑时其他窗口改了同一课表，保留新数据，避免覆盖或误删。
  if (openedTerm !== term || courses !== records.courses) {
    return '课表已在其他窗口更新，请取消并重新打开。'
  }
  const next = courses.filter(c => c.id !== original?.id)
  if (record) next.push(record)
  if (!saveCourses(term.start, next)) return '无法保存到本机，原课表未更改。请检查存储空间或浏览器设置。'
  records = { courses: next, error: '' }
  const week = viewedWeek()
  if (record && (week < record.startWeek || week > record.endWeek)) {
    selected = addDays(term.start, 7 * (record.startWeek - 1))
    notify(`已前往第${record.startWeek}周查看课程。`)
  }
  refresh()
}

window.addEventListener('storage', event => {
  if (event.key === storageKey || event.key === null) term = loadTerm()
  else if (!term || event.key !== courseKey(term.start)) return
  records = loadCourses(term?.start)
  refresh()
  if (records.error) notify(records.error)
})
window.addEventListener('pageshow', refresh)
window.addEventListener('focus', refresh)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh()
})
refresh()
if (records.error) notify(records.error)
