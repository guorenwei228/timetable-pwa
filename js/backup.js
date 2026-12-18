import { courseKey, validList } from './courses.js'
import { storageKey, validateTerm } from './settings.js'

export const MAX_BACKUP_BYTES = 2 * 1024 * 1024
const FORMAT = 'timetable-pwa'
const VERSION = 1
const PREFIX = courseKey('')
const courseFields = ['id', 'name', 'location', 'day', 'period', 'part', 'startWeek', 'endWeek', 'color']
const plans = new WeakMap()

function checkSize(text) {
  if (text.length > MAX_BACKUP_BYTES || new TextEncoder().encode(text).length > MAX_BACKUP_BYTES) {
    throw new Error('备份文件不能超过 2 MB。')
  }
}

function matches(value, fields) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === fields.length && fields.every(key => Object.hasOwn(value, key))
}

function validateBackup(data) {
  if (!matches(data, ['format', 'version', 'createdAt', 'term', 'semesters']) || data.format !== FORMAT) {
    throw new Error('请选择由课程表导出的备份文件。')
  }
  if (data.version !== VERSION) throw new Error('不支持此备份版本，请检查课程表更新。')
  const { createdAt, term, semesters } = data
  if (typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt)) ||
      new Date(createdAt).toISOString() !== createdAt) {
    throw new Error('备份时间无效。')
  }
  if (!matches(term, ['start', 'weeks']) || !Number.isSafeInteger(term.weeks) ||
      !validateTerm(term.start, term.weeks).term) {
    throw new Error('备份中的学期设置无效。')
  }
  if (!Array.isArray(semesters) || semesters.length > 512) {
    throw new Error('学期列表无效或超过 512 个学期。')
  }
  const starts = new Set()
  for (const entry of semesters) {
    if (!matches(entry, ['start', 'courses']) || !validateTerm(entry.start, 1).term) {
      throw new Error('备份中的开学周一无效。')
    }
    const { start, courses } = entry
    if (starts.has(start)) throw new Error('备份中存在重复学期。')
    starts.add(start)
    // validList 会逐对校验冲突，先限制单个学期的输入规模。
    if (!Array.isArray(courses) || courses.length > 2048) {
      throw new Error('每个学期须为课程列表，最多 2048 条安排。')
    }
    if (!courses.every(course => matches(course, courseFields)) || !validList(courses)) {
      throw new Error(`${start} 的课程格式无效、编号重复或排课冲突。`)
    }
    // v0.2 允许缩短学期后仍保留隐藏课程。只检查课程日期是否落在可表示的年份。
    const lastWeek = courses.reduce((max, course) => Math.max(max, course.endWeek), 1)
    if (!validateTerm(start, lastWeek).term) throw new Error('课程结束周超出日期范围。')
  }
  if (!starts.has(term.start)) throw new Error('备份缺少当前学期的课程列表。')
}

function getStorage(storage) {
  try {
    return storage ?? localStorage
  } catch {
    throw new Error('无法访问本机存储，请检查浏览器设置。')
  }
}

// 只保存本应用的 v1 原始值。其他同源网站、其他数据版本均不读写。
function snapshot(storage) {
  const raw = new Map()
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (key === storageKey || (key.startsWith(PREFIX) && /^\d{4}-\d{2}-\d{2}$/.test(key.slice(PREFIX.length)))) {
        const value = storage.getItem(key)
        if (value === null) throw new Error()
        raw.set(key, value)
      }
    }
  } catch {
    throw new Error('无法读取本机课表，请检查浏览器设置。')
  }
  return raw
}

export function createBackup(storage) {
  const raw = snapshot(getStorage(storage))
  if (!raw.has(storageKey)) throw new Error('请先保存学期设置，再导出备份。')
  let term, semesters
  try {
    term = JSON.parse(raw.get(storageKey))
    raw.delete(storageKey)
    if (!raw.has(courseKey(term.start))) raw.set(courseKey(term.start), '[]')
    semesters = [...raw.keys()].sort().map(key => ({
      start: key.slice(PREFIX.length), courses: JSON.parse(raw.get(key)),
    }))
  } catch {
    throw new Error('本机课表数据损坏，无法完整导出。')
  }
  const backup = { format: FORMAT, version: VERSION, createdAt: new Date().toISOString(), term, semesters }
  validateBackup(backup)
  checkSize(JSON.stringify(backup))
  return backup
}

export function previewBackup(text, storage) {
  if (typeof text !== 'string') throw new Error('请选择有效的备份文件。')
  checkSize(text)
  let backup
  try {
    backup = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('无法读取备份，请选择完整的 JSON 文件。')
  }
  validateBackup(backup)
  const before = snapshot(getStorage(storage))
  const after = new Map(before)
  const localCounts = new Map()
  for (const { start, courses } of backup.semesters) {
    const key = courseKey(start)
    if (before.has(key)) {
      // 即使本机内容损坏，也允许通过完整备份恢复。撤销仍使用原始字符串。
      let previous
      try { previous = JSON.parse(before.get(key)) } catch { previous = null }
      localCounts.set(start, Array.isArray(previous) ? previous.length : null)
    }
    after.set(key, JSON.stringify(courses))
  }
  after.set(storageKey, JSON.stringify(backup.term))
  const replacedCount = localCounts.size
  const keptCount = before.size - Number(before.has(storageKey)) - replacedCount
  const preview = { backup, localCounts, replacedCount, keptCount }
  // 预览可供界面展示，实际写入仅使用已校验的字符串快照。
  plans.set(preview, { before, after })
  return preview
}

function same(a, b) {
  return a.size === b.size && [...a].every(([key, value]) => b.get(key) === value)
}

function write(storage, key, value) {
  if (value === undefined) storage.removeItem(key)
  else storage.setItem(key, value)
}

function replace(storage, from, to) {
  if (!same(snapshot(storage), from)) throw new Error('本机课表已变化，请重新核对后再操作。')
  const changed = []
  const keys = [...new Set([...from.keys(), ...to.keys()])]
  // 先缩小已有记录，最后才删除撤销时多余的键，避免禁止写入时先删数据。
  const delta = key => to.has(key) ? to.get(key).length - (from.get(key)?.length ?? 0) : Number.MAX_SAFE_INTEGER
  keys.sort((a, b) => delta(a) - delta(b))
  try {
    for (const key of keys) {
      if (from.get(key) === to.get(key)) continue
      if (storage.getItem(key) !== (from.get(key) ?? null)) throw new Error()
      changed.push(key)
      write(storage, key, to.get(key))
    }
    if (!same(snapshot(storage), to)) throw new Error()
  } catch {
    // localStorage 没有多键事务。倒序恢复已写入的键，遇到并发修改不覆盖。
    let restored = true
    for (const key of changed.reverse()) {
      try {
        const value = storage.getItem(key)
        if (value === (from.get(key) ?? null)) continue
        if (value === (to.get(key) ?? null)) write(storage, key, from.get(key))
        if (storage.getItem(key) !== (from.get(key) ?? null)) restored = false
      } catch {
        restored = false
      }
    }
    if (!restored) throw new Error('保存中断，部分数据可能已变化。请保留备份并核对课表。')
    throw new Error('写入失败，已取消本次操作。请检查存储空间和本机课表。')
  }
}

export function applyBackup(preview, storage) {
  const plan = plans.get(preview)
  if (!plan) throw new Error('预览已失效，请重新选择备份。')
  const target = getStorage(storage)
  replace(target, plan.before, plan.after)
  plans.delete(preview)
  let pending = true
  return () => {
    if (!pending) throw new Error('本次恢复已撤销。')
    replace(target, plan.after, plan.before)
    pending = false
  }
}
