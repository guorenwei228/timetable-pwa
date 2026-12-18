import { localDay } from './calendar.js'
import { createBackup, previewBackup, applyBackup, MAX_BACKUP_BYTES } from './backup.js'
import { APP_VERSION, setupUpdates } from './updates.js'

const byId = id => document.getElementById(id)

function feedback(id, message, error = false) {
  const target = byId(id)
  target.textContent = message
  target.classList.toggle('error', error)
}

function summary({ semesters }) {
  const count = semesters.reduce((sum, entry) => sum + entry.courses.length, 0)
  return `${semesters.length} 个学期 · ${count} 条安排`
}

function makeFile() {
  const backup = createBackup()
  const now = new Date(backup.createdAt)
  const time = now.toTimeString().slice(0, 8).replaceAll(':', '')
  return new File([JSON.stringify(backup)], `课程表备份-${localDay(now)}-${time}.json`,
    { type: 'application/json' })
}

function download(file) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = file.name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
}

async function exportFile(direct = false) {
  const fallback = byId('download-backup')
  fallback.hidden = true
  feedback('backup-status', '')
  try {
    const file = makeFile()
    // 在用户点按事件内直接打开系统分享面板，避免丢失 iOS 的手势授权。
    let canShare = false
    if (!direct && navigator.share) {
      try { canShare = navigator.canShare?.({ files: [file] }) } catch { /* 改用文件下载 */ }
    }
    if (canShare) {
      fallback.hidden = false
      try {
        await navigator.share({ files: [file] })
        feedback('backup-status', '请在所选位置确认备份文件已保存。')
      } catch (error) {
        feedback('backup-status', error.name === 'AbortError'
          ? '已取消分享。' : '系统分享不可用，可改为直接下载。')
      }
    } else {
      download(file)
      feedback('backup-status', '已请求下载，请在下载位置确认 JSON 文件。')
    }
  } catch (error) {
    feedback('backup-status', error.message || '导出失败，请重试。', true)
  }
}

function renderPreview({ backup, localCounts, replacedCount, keptCount }) {
  const { term, semesters, createdAt } = backup
  byId('restore-count').textContent = summary(backup)
  const date = new Date(createdAt)
  byId('restore-date').textContent = `备份于 ${localDay(date)} ${date.toTimeString().slice(0, 5)}`
  const rows = [...semesters].sort((a, b) => b.start.localeCompare(a.start)).map(({ start, courses }) => {
    const row = document.createElement('li')
    const text = document.createElement('span')
    text.textContent = `${start} 开学`
    const replace = localCounts.has(start)
    const detail = document.createElement('small')
    const local = localCounts.get(start)
    const from = local === null ? '本机数据异常' : `本机 ${local} 条`
    detail.textContent = replace ? `${from} → 备份 ${courses.length} 条` : `备份 ${courses.length} 条`
    text.append(detail)
    const tag = document.createElement('em')
    tag.textContent = replace ? '替换' : '新增'
    tag.classList.toggle('replace', replace)
    row.append(text, tag)
    return row
  })
  byId('restore-list').replaceChildren(...rows)
  byId('restore-term').textContent = `恢复后选用 ${term.start} 的学期，共 ${term.weeks} 周。`
  const impact = byId('restore-impact')
  impact.classList.toggle('replace', replacedCount > 0)
  const change = replacedCount
    ? `将替换 ${replacedCount} 个学期的全部课程。请先确认需要保留的课程都在备份中。`
    : '将导入备份里的课程和学期设置。'
  impact.textContent = change + (keptCount ? `其余 ${keptCount} 个学期将保留。` : '')
  feedback('restore-error', '')
}

function bindVersion(notify) {
  const gear = byId('settings-button')
  const check = byId('check-update')
  const reload = byId('reload-update')
  byId('app-version').textContent = 'v' + APP_VERSION

  function showUpdate(version) {
    gear.dataset.update = version
    gear.setAttribute('aria-label', '课表设置，有新版本')
    check.hidden = true
    reload.hidden = false
    feedback('update-status', `新版 v${version} 已就绪，点击「立即更新」重新载入课表。`)
  }

  const updates = setupUpdates(showUpdate, notify)
  check.addEventListener('click', async () => {
    check.disabled = true
    feedback('update-status', '正在检查更新…')
    try {
      const version = await updates.check()
      if (version !== APP_VERSION) showUpdate(version)
      else if (reload.hidden) feedback('update-status', '已是最新版本')
    } catch (error) {
      if (reload.hidden) feedback('update-status', error.message, true)
    } finally {
      check.disabled = false
    }
  })
  reload.addEventListener('click', () => {
    if (!reload.disabled && !byId('settings-main').hidden) window.location.reload()
  })
}

export function bindPreferences(onRestore, notify) {
  bindVersion(notify)
  const dialog = byId('settings-dialog')
  const main = byId('settings-main')
  const preview = byId('restore-preview')
  const result = byId('restore-result')
  const picker = byId('backup-file')
  const { start, weeks } = byId('settings-form').elements
  let initialStart, initialWeeks, plan, undo
  let session = 0

  function show(view, heading) {
    for (const section of [main, preview, result]) section.hidden = view !== section
    dialog.setAttribute('aria-labelledby', heading)
    dialog.scrollTop = 0
    if (dialog.open) byId(heading).focus({ preventScroll: true })
  }

  function draftChanged() {
    const dirty = initialStart !== start.value || initialWeeks !== weeks.value
    byId('cancel-settings').textContent = dirty || !initialStart ? '取消' : '完成'
    byId('save-settings').hidden = !dirty && Boolean(initialStart)
    for (const id of ['open-restore', 'export-backup', 'download-backup', 'reload-update']) {
      byId(id).disabled = dirty
    }
    main.querySelector('.draft-tip').hidden = !dirty || byId('transfer-section').hidden
    return dirty
  }

  byId('settings-form').addEventListener('input', draftChanged)
  byId('export-backup').addEventListener('click', () => exportFile())
  byId('download-backup').addEventListener('click', () => exportFile(true))
  byId('open-restore').addEventListener('click', () => picker.click())
  picker.addEventListener('change', async () => {
    const file = picker.files[0]
    picker.value = ''
    if (!file || draftChanged()) return
    const request = ++session
    feedback('backup-status', '正在核对备份…')
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new Error('请选择不超过 2 MB 的备份。')
      const bytes = await file.arrayBuffer()
      if (!dialog.open || session !== request) return
      if (draftChanged()) return feedback('backup-status', '')
      let text
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
      catch { throw new Error('文件编码错误，请重新选择原始 JSON 备份。') }
      plan = previewBackup(text)
      renderPreview(plan)
      feedback('backup-status', '')
      show(preview, 'restore-title')
    } catch (error) {
      if (session === request) feedback('backup-status',
        error instanceof DOMException ? '文件读取失败，请重新选择。' : error.message, true)
    }
  })
  function cancelPreview() {
    plan = null
    show(main, 'settings-title')
    byId('open-restore').focus({ preventScroll: true })
  }
  byId('cancel-restore').addEventListener('click', cancelPreview)
  byId('confirm-restore').addEventListener('click', () => {
    if (!plan) return
    try {
      undo = applyBackup(plan)
      byId('result-text').textContent = '已恢复 ' + summary(plan.backup)
      plan = null
      onRestore(false)
      feedback('undo-error', '')
      show(result, 'result-title')
    } catch (error) {
      feedback('restore-error', error.message, true)
    }
  })
  byId('finish-restore').addEventListener('click', () => dialog.close())
  byId('undo-restore').addEventListener('click', () => {
    if (!undo) return
    try {
      undo()
      onRestore(true)
      dialog.close()
      notify('已撤销恢复，课表已还原。')
    } catch (error) {
      feedback('undo-error', error.message, true)
    }
  })
  dialog.addEventListener('cancel', event => {
    if (!preview.hidden) {
      event.preventDefault()
      cancelPreview()
    }
  })
  dialog.addEventListener('close', () => {
    if (dialog.open) return
    session++
    plan = undo = null
    show(main, 'settings-title')
  })

  return continuation => {
    session++
    initialStart = start.value
    initialWeeks = weeks.value
    byId('transfer-section').hidden = byId('version-section').hidden = continuation
    main.querySelector('.privacy').hidden = continuation
    draftChanged()
    show(main, 'settings-title')
    feedback('backup-status', '')
    byId('download-backup').hidden = true
    if (!byId('check-update').disabled && byId('reload-update').hidden) feedback('update-status', '')
    if (!continuation) {
      try {
        byId('backup-summary').textContent = summary(createBackup())
      } catch {
        byId('backup-summary').textContent = '保存所有学期的课程'
      }
    }
  }
}
