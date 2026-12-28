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
export function boardRows(tasks, { query, day, filter, folded, quick, now = new Date() }) {
  const today = deadline(0, now).slice(0, 10)
  const keyword = query.trim().toLowerCase()
  const buckets = Object.fromEntries(groups.map(([key]) => [key, []]))
  for (const task of tasks) {
    const key = status(task)
    if (filter && filter !== key) continue
    if (quick === 'today' && !task.due.startsWith(today)) continue
    if (quick === 'late' && (!task.due || task.completedAt || new Date(task.due) > now)) continue
    if (quick === 'none' && task.due) continue
    if (day && !task.due.startsWith(day)) continue
    if (keyword && ![task.title, task.result].some((v) => v?.toLowerCase().includes(keyword))) continue
    buckets[key].push(task)
  }
  return groups
    .filter(([key]) => buckets[key].length)
    .map(([key, label]) => ({
      key,
      label,
      rows: buckets[key],
      closed: !(keyword || day || filter || quick) && folded.includes(key),
    }))
}
