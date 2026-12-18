import { isDay, mondayOf } from './calendar.js'

export const colors = ['teal', 'blue', 'purple', 'orange', 'coral', 'yellow']
const startHours = [8, 10, 14, 16, 19]
const parts = ['full', 'first', 'second']
export const weekdays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']

function timeText(minutes) {
  return [Math.floor(minutes / 60), minutes % 60]
    .map(value => String(value).padStart(2, '0')).join(':')
}

const inRange = (value, max) => Number.isSafeInteger(value) && value >= 1 && value <= max

export function slot(period, part = 'full') {
  if (!inRange(period, startHours.length) || !parts.includes(part)) {
    throw new RangeError('无效的上课节次')
  }
  const first = 2 * period - 1
  const second = part === 'second'
  const start = startHours[period - 1] * 60 + (second ? 45 + 10 : 0)
  const minutes = part === 'full' ? 45 + 10 + 45 : 45
  const label = part === 'full' ? `${first}–${first + 1}` : String(second ? first + 1 : first)
  return { start: timeText(start), end: timeText(start + minutes), minutes, label }
}

export function suggestColor(courses, name = '') {
  const trimmed = name.trim()
  const same = courses.find(course => course.name === trimmed)
  if (same) return same.color
  const counts = new Map(colors.map(color => [color, 0]))
  for (const { color } of courses) counts.set(color, counts.get(color) + 1)
  return colors.reduce((a, b) => counts.get(a) <= counts.get(b) ? a : b)
}

export function coursesForWeek(courses, week) {
  if (!Number.isSafeInteger(week)) return []
  return courses.filter(course => course.startWeek <= week && week <= course.endWeek)
}

export function validateCourse(course, termWeeks, courses = []) {
  if (typeof course?.name !== 'string' || !course.name.trim()) {
    return { field: 'name', error: '请填写课程名称。' }
  }
  if (typeof course.location !== 'string') return { field: 'location', error: '上课地点格式有误。' }
  if (!inRange(course.day, 7)) return { field: 'day', error: '请选择上课星期。' }
  if (!inRange(course.period, startHours.length)) return { field: 'period', error: '请选择上课节次。' }
  if (!parts.includes(course.part)) return { field: 'part', error: '请选择整个大节或一个小节。' }
  if (!inRange(course.startWeek, termWeeks)) return { field: 'startWeek', error: '请选择学期内的起始周。' }
  if (!inRange(course.endWeek, termWeeks)) return { field: 'endWeek', error: '请选择学期内的结束周。' }
  if (course.startWeek > course.endWeek) return { field: 'endWeek', error: '结束周不能早于起始周。' }
  if (!colors.includes(course.color)) return { field: 'color', error: '请选择课程颜色。' }

  for (const other of courses) {
    if (course.id && course.id === other.id) continue
    if (course.day !== other.day || course.period !== other.period) continue
    if (course.part !== 'full' && other.part !== 'full' && course.part !== other.part) continue
    const from = Math.max(course.startWeek, other.startWeek)
    const to = Math.min(course.endWeek, other.endWeek)
    if (from > to) continue
    const weeks = from === to ? from : `${from}–${to}`
    const { label } = slot(course.period, course.part === 'full' ? other.part : course.part)
    return {
      field: 'part',
      error: `第${weeks}周，${weekdays[course.day - 1]}第${label}节与「${other.name}」冲突。`,
    }
  }
  return null
}

export function courseKey(start) {
  return `timetable.courses.v1:${start}`
}

// 学期长度可能调整。读取时保留原有周次，只在编辑时校验当前学期上限。
export function validList(courses) {
  if (!Array.isArray(courses)) return false
  const seen = new Set()
  const checked = []
  for (const course of courses) {
    if (typeof course?.id !== 'string' || !course.id.trim() || seen.has(course.id)) return false
    if (validateCourse(course, Number.MAX_SAFE_INTEGER, checked)) return false
    seen.add(course.id)
    checked.push(course)
  }
  return true
}

export function loadCourses(start) {
  if (!start) return { courses: [], error: '' }
  if (!isDay(start) || mondayOf(start) !== start) {
    return { courses: [], error: '请先设置有效的学期起始日。' }
  }
  try {
    const raw = localStorage.getItem(courseKey(start))
    if (raw === null) return { courses: [], error: '' }
    const courses = JSON.parse(raw)
    if (validList(courses)) return { courses, error: '' }
  } catch (error) {
    if (!(error instanceof SyntaxError)) return { courses: [], error: '无法读取本机课程，请检查浏览器存储设置。' }
  }
  return { courses: [], error: '本机课程数据损坏，已保留原始数据。' }
}

export function saveCourses(start, courses) {
  if (!start || !validList(courses) || loadCourses(start).error) return false
  try {
    localStorage.setItem(courseKey(start), JSON.stringify(courses))
    return true
  } catch {
    return false
  }
}
