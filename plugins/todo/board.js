export const groups = [
  ['active', '进行中'],
  ['review', '待验收'],
  ['pending', '待完成'],
  ['done', '已完成'],
]
export const status = (t) => (t.completedAt ? 'done' : t.work || 'pending')
export const ref = ({ id, revision }) => ({ id, revision })
export function deadline(amount, now = new Date()) {
  const d = new Date(now)
  if (amount === 'tomorrow') {
    d.setDate(d.getDate() + 1)
    d.setHours(9, 0, 0, 0)
  } else d.setTime(d.getTime() + amount * 60000)
  const two = (v) => String(v).padStart(2, '0')
  return (
    d.getFullYear() +
    '-' +
    two(d.getMonth() + 1) +
    '-' +
    two(d.getDate()) +
    'T' +
    two(d.getHours()) +
    ':' +
    two(d.getMinutes())
  )
}
export function dateLabel(value, now = new Date()) {
  const day = value.slice(0, 10)
  const time = value.slice(11)
  if (day === deadline(0, now).slice(0, 10)) return '今天 ' + time
  if (day === deadline('tomorrow', now).slice(0, 10)) return '明天 ' + time
  return (
    (day.startsWith(now.getFullYear() + '-') ? day.slice(5).replace('-', ' 月 ') + ' 日' : day) + ' ' + time
  )
}

export function boardView(tasks, { query, day, filter, folded, quick, now = new Date() }) {
  const today = deadline(0, now).slice(0, 10)
  const keyword = query.trim().toLowerCase()
  const buckets = Object.fromEntries(groups.map(([key]) => [key, []]))
  let overdue = 0
  for (const task of tasks) {
    const key = status(task)
    const late = task.due && !task.completedAt && new Date(task.due) <= now
    if (late) overdue++
    if (quick === 'today' && !task.due.startsWith(today)) continue
    if (quick === 'late' && !late) continue
    if (quick === 'none' && task.due) continue
    if (day && !task.due.startsWith(day)) continue
    if (keyword && ![task.title, task.result].some((v) => v?.toLowerCase().includes(keyword))) continue
    buckets[key].push(task)
  }
  // The status choices describe what switching to each one would show.
  const counts = groups.map(([key, label]) => [key, label, buckets[key].length])
  const all = counts.reduce((sum, [, , n]) => sum + n, 0)
  counts.unshift(['', '全部', all])
  const sections = groups
    .filter(([key]) => (!filter || filter === key) && buckets[key].length)
    .map(([key, label]) => ({
      key,
      label,
      rows: buckets[key],
      closed: !(keyword || day || filter || quick) && folded.includes(key),
    }))
  return { sections, counts, matched: filter ? buckets[filter].length : all, overdue }
}
