import { weekDays, formatRange, termLabel, termWeek } from './calendar.js'
import { coursesForWeek, slot, weekdays } from './courses.js'

function makeElement(tag, text) {
  const el = document.createElement(tag)
  el.textContent = text
  return el
}

function slotButton(day, period, part, course, source) {
  const button = document.createElement('button')
  button.type = 'button'
  button.dataset.part = part
  if (!source || course) button.setAttribute('aria-haspopup', 'dialog')
  const time = slot(period, source && !course && part === 'full' ? source.part : part)
  const when = `${weekdays[day - 1]}第${time.label}节，${time.start} 至 ${time.end}`
  if (course) {
    button.className = 'course-card'
    button.dataset.id = course.id
    button.dataset.color = course.color
    button.append(makeElement('strong', course.name))
    if (course.location) button.append(makeElement('small', course.location))
    button.title = [course.name, course.location, when].filter(Boolean).join(' · ')
    if (course === source) button.classList.add('copy-source')
    button.setAttribute('aria-label', (course === source ? '复制来源，编辑' : '编辑') + button.title)
  } else {
    button.className = 'slot-empty'
    if (source) button.setAttribute('aria-describedby', 'copy-title')
    button.setAttribute('aria-label', (source ? '粘贴到' : '添加课程，') + when)
  }
  return button
}

function fillCell(cell, day, period, entries, source) {
  if (!entries.length || entries[0].part === 'full') {
    cell.replaceChildren(slotButton(day, period, 'full', entries[0], source))
    return
  }
  cell.replaceChildren(...['first', 'second'].map(part =>
    slotButton(day, period, part, entries.find(c => c.part === part), source)
  ))
}

export function createTimetable(table, onSlot) {
  const columns = weekdays.map(name => {
    const th = document.createElement('th')
    th.scope = 'col'
    const date = document.createElement('time')
    th.append(makeElement('span', name), date)
    table.tHead.rows[0].append(th)
    return { th, date }
  })

  const rows = [1, 2, 3, 4, 5].map(period => {
    const row = table.tBodies[0].insertRow()
    const heading = document.createElement('th')
    heading.scope = 'row'
    const { start, end, label } = slot(period)
    heading.setAttribute('aria-label', `第${label}节，${start} 至 ${end}`)
    const group = document.createElement('div')
    group.className = 'period'
    group.append(makeElement('time', start), makeElement('strong', label), makeElement('time', end))
    heading.append(group)
    row.append(heading)
    return columns.map((_, index) => {
      const cell = row.insertCell()
      cell.dataset.day = index + 1
      cell.dataset.period = period
      return cell
    })
  })

  table.addEventListener('click', event => {
    const button = event.target.closest('button[data-part]')
    if (!button) return
    const { day, period } = button.closest('td').dataset
    const { part, id } = button.dataset
    onSlot({ day: Number(day), period: Number(period), part, id })
  })

  const label = document.querySelector('#week-label')
  const range = document.querySelector('#date-range')
  let previous
  return function render(monday, today, term, courses, source) {
    // 窗口重新获得焦点时保留按钮和键盘焦点。
    if (previous && previous.monday === monday && previous.today === today &&
        previous.term === term && previous.courses === courses && previous.source === source) return
    previous = { monday, today, term, courses, source }
    const week = termLabel(monday, term)
    label.hidden = !week
    label.classList.toggle('term-status', week === '未开学' || week === '学期已结束')
    label.textContent = week

    const number = termWeek(monday, term)
    const visible = term && number >= 1 && number <= term.weeks ? coursesForWeek(courses, number) : []
    const [from, to] = formatRange(monday).split(' — ')
    range.replaceChildren(makeElement('span', from), ' — ', makeElement('span', to))
    range.classList.toggle('cross-year', to.includes('年'))
    weekDays(monday).forEach((day, i) => {
      const { th, date } = columns[i]
      const current = day === today
      date.dateTime = day
      const [year, month, dayNumber] = day.split('-').map(Number)
      date.textContent = dayNumber
      th.setAttribute('aria-label', `${year}年${month}月${dayNumber}日 ${weekdays[i]}${current ? '，今天' : ''}`)
      if (current) th.setAttribute('aria-current', 'date')
      else th.removeAttribute('aria-current')
      rows.forEach((row, j) => {
        row[i].classList.toggle('is-today', current)
        fillCell(row[i], i + 1, j + 1, visible.filter(c => c.day === i + 1 && c.period === j + 1), source)
      })
    })
  }
}
