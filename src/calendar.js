export function calendarUrl(task) {
  if (!task.dueDate) return null
  const compact = date => date.replaceAll('-', '')
  let dates
  if (task.dueTime) {
    const deadline = new Date(task.dueDate + 'T' + task.dueTime + ':00')
    const start = new Date(deadline.getTime() - 60 * 60 * 1000)
    const local = date => [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('') + 'T' + [date.getHours(),date.getMinutes()].map(value=>String(value).padStart(2,'0')).join('') + '00'
    dates = local(start) + '/' + local(deadline)
  } else {
    const nextDay = new Date(task.dueDate + 'T00:00:00Z')
    nextDay.setUTCDate(nextDay.getUTCDate() + 1)
    dates = compact(task.dueDate) + '/' + compact(nextDay.toISOString().slice(0,10))
  }
  const query = new URLSearchParams({action:'TEMPLATE',text:task.title,dates,details:task.description || ''})
  return 'https://calendar.google.com/calendar/render?' + query
}
