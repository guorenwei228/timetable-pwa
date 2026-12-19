import { addDays, localDay, mondayOf, termWeek } from './calendar.js'
import { createTimetable } from './timetable.js'
import { bindSettings, loadTerm, storageKey } from './settings.js'
import { courseKey, loadCourses, preparePaste, saveCourses, slot, weekdays } from './courses.js'
import { createCourseEditor } from './course-editor.js'
import { bindPreferences } from './preferences.js'

const render = createTimetable(document.querySelector('#timetable'), openSlot)
const editCourse = createCourseEditor(commitCourse, beginCopy)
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
  render(selected ?? current, today, term, records.courses, copySource)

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

// 复制与撤销都只引用本页的课程对象，不持久化，也不读写系统剪贴板。
const copyBar = document.querySelector('#copy-bar')
const copyTitle = document.querySelector('#copy-title')
const feedback = document.querySelector('#paste-feedback')
const pasteStatus = document.querySelector('#paste-status')
const undoPaste = document.querySelector('#undo-paste')
const stale = '课表已在其他窗口更新，请取消并重新打开。'
let copySource, lastPaste, undoTimer

function clearPaste() {
  clearTimeout(undoTimer)
  lastPaste = null
  feedback.hidden = true
  pasteStatus.textContent = ''
}

function endCopy() {
  copySource = null
  copyBar.hidden = true
  copyTitle.textContent = ''
  clearPaste()
}

function beginCopy(original, openedTerm, courses) {
  if (openedTerm !== term || courses !== records.courses) return stale
  clearPaste()
  document.querySelector('#notice').textContent = ''
  copySource = original
  copyBar.hidden = false
  copyTitle.textContent = `正在复制「${original.name}」`
  refresh()
  copyBar.scrollIntoView({ block: 'nearest' })
}

function pasteFeedback(message, record = null) {
  clearTimeout(undoTimer)
  lastPaste = record
  feedback.hidden = false
  pasteStatus.textContent = message
  undoPaste.hidden = !record
  undoTimer = setTimeout(clearPaste, record ? 10000 : 5000)
}

function showPaste(record) {
  const { day, period, part, startWeek, endWeek } = record
  const when = `${weekdays[day - 1]} ${slot(period, part).label} 节`
  pasteFeedback(`已粘贴到${when}，共 ${endWeek - startWeek + 1} 次`, record)
}

document.querySelector('#end-copy').addEventListener('click', () => {
  endCopy()
  refresh()
})
undoPaste.addEventListener('click', () => {
  // 只移除刚才插入的那条记录。任何后续写入、切换学期或恢复都会取消旧撤销。
  if (!lastPaste || !records.courses.includes(lastPaste)) return
  const error = commitCourse({ original: lastPaste, record: null, term, courses: records.courses })
  pasteFeedback(error || '已撤销本次粘贴。')
})

let beforeRestore
const preparePanel = bindPreferences(undo => {
  endCopy()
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
  endCopy()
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
  const week = viewedWeek()
  const { courses } = records
  if (copySource && !selection.id) {
    const paste = preparePaste(copySource, selection, week, term.weeks, courses)
    if (paste.hint || paste.error) return editCourse(selection, week, term, courses, paste)
    const error = commitCourse({ record: paste.record, term, courses, pasting: true })
    if (error) pasteFeedback(error)
    return
  }
  editCourse(selection, week, term, courses)
}

function commitCourse({ original, record, term: openedTerm, courses, pasting }) {
  // 若编辑时其他窗口改了同一课表，保留新数据，避免覆盖或误删。
  if (openedTerm !== term || courses !== records.courses) return stale
  if (pasting || (lastPaste && original === lastPaste)) {
    const saved = loadTerm()
    if (saved?.start !== term.start || saved.weeks !== term.weeks) {
      return '本机学期已变化或无法读取，请重新打开课表后核对。'
    }
  }
  const next = courses.filter(c => c.id !== original?.id)
  if (record) next.push(record)
  if (!saveCourses(term.start, next, courses)) return '无法保存到本机，请核对课表是否已变化及本机存储空间。'
  records = { courses: next, error: '' }
  if (original && original === copySource) endCopy()
  else if (pasting) showPaste(record)
  else clearPaste()
  const week = viewedWeek()
  if (record && (week < record.startWeek || week > record.endWeek)) {
    selected = addDays(term.start, 7 * (record.startWeek - 1))
    if (!pasting) notify(`已前往第${record.startWeek}周查看课程。`)
  }
  refresh()
}

window.addEventListener('storage', event => {
  if (event.key === storageKey || event.key === null) term = loadTerm()
  else if (!term || event.key !== courseKey(term.start)) return
  endCopy()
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
