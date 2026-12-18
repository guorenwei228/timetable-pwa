// 只在读取“今天”时使用设备时区。后续运算将年月日放入 UTC 日历，
// 避免夏令时切换导致本地午夜之间相差 23 或 25 小时。
function dayString(year, month, date) {
  if (!(year >= 1 && year <= 9999)) throw new RangeError('日期超出范围')
  return [year, month, date]
    .map((value, i) => String(value).padStart(i === 0 ? 4 : 2, '0'))
    .join('-')
}

export function localDay(date = new Date()) {
  return dayString(date.getFullYear(), date.getMonth() + 1, date.getDate())
}

function dayOf(date) {
  return dayString(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
}

function parseDay(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null
  const [year, month, date] = day.split('-').map(Number)
  if (year === 0 || month < 1 || month > 12 || date < 1 || date > 31) return null

  // setUTCFullYear 保留 0001–0099 年，逐项回读避免把 2 月 30 日当作 3 月。
  const result = new Date(0)
  result.setUTCFullYear(year, month - 1, date)
  return dayOf(result) === day ? result : null
}

export function isDay(value) {
  return parseDay(value) !== null
}

function calendarDate(day) {
  const value = parseDay(day)
  if (!value) throw new RangeError('无效的日历日期')
  return value
}

export function addDays(day, count) {
  if (!Number.isSafeInteger(count)) throw new RangeError('天数必须是整数')
  const date = calendarDate(day)
  date.setUTCDate(date.getUTCDate() + count)
  return dayOf(date)
}

export function mondayOf(day) {
  const date = calendarDate(day)
  const offset = (date.getUTCDay() + 6) % 7
  date.setUTCDate(date.getUTCDate() - offset)
  return dayOf(date)
}

export function weekDays(monday) {
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index))
}

export function formatRange(monday) {
  const [year, month, date] = monday.split('-')
  const [endYear, endMonth, endDate] = addDays(monday, 6).split('-')
  const start = `${year}年${Number(month)}月${Number(date)}日`
  const end = `${year === endYear ? '' : endYear + '年'}${Number(endMonth)}月${Number(endDate)}日`
  return `${start} — ${end}`
}

export function termWeek(monday, term) {
  if (!term) return null
  // 两端都是日历周一的 UTC 零点，周差必为整数。
  return (calendarDate(monday) - calendarDate(term.start)) / (7 * 86400000) + 1
}

export function termLabel(monday, term) {
  const week = termWeek(monday, term)
  if (week === null) return ''
  if (week < 1) return '未开学'
  if (week > term.weeks) return '学期已结束'
  return `第${week}周`
}
