export const isDateKey = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split("-").map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}

export const dateKey = (date: Date) => {
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${date.getFullYear()}-${month}-${day}`
}

export const parseDateKey = (value: string) => {
  const [year, month, day] = value.split("-").map(Number)
  return new Date(year, month - 1, day)
}

export const addDays = (date: Date, amount: number) => {
  const next = new Date(date)
  next.setDate(next.getDate() + amount)
  return next
}

export const startOfWeek = (date: Date) => {
  const next = new Date(date)
  next.setHours(0, 0, 0, 0)
  const weekday = next.getDay()
  const mondayOffset = weekday === 0 ? -6 : 1 - weekday
  next.setDate(next.getDate() + mondayOffset)
  return next
}

export const planWindow = (selected: string) => {
  const start = startOfWeek(parseDateKey(selected))
  return {
    from: dateKey(start),
    to: dateKey(addDays(start, 27)),
  }
}

export const daySpan = (from: string, to: string) =>
  Math.round(
    (Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000,
  )

export const windowAround = (date: string) => ({
  from: shiftDateKey(date, -7),
  to: shiftDateKey(date, 14),
})

export const slideWindow = (
  bounds: { from: string; to: string },
  direction: -1 | 1,
  offscreenFar: number,
) => {
  const page = 7
  const maxSpan = 34
  const span = daySpan(bounds.from, bounds.to)
  const hidden = Math.max(0, offscreenFar)
  let drop = Math.min(page, hidden)
  const overflow = span + page - drop - maxSpan
  if (overflow > 0) {
    if (drop + overflow > hidden) return bounds
    drop += overflow
  }
  if (direction < 0) {
    return {
      from: shiftDateKey(bounds.from, -page),
      to: shiftDateKey(bounds.to, -drop),
    }
  }
  return {
    from: shiftDateKey(bounds.from, drop),
    to: shiftDateKey(bounds.to, page),
  }
}

export const weekStartKey = (date: string) => dateKey(startOfWeek(parseDateKey(date)))

export const weekBounds = (monday: string) => ({
  from: shiftDateKey(monday, -7),
  to: shiftDateKey(monday, 13),
})

export const weekRangeLabel = (monday: string) => {
  const end = shiftDateKey(monday, 6)
  const startDate = parseDateKey(monday)
  const endDate = parseDateKey(end)
  const day = new Intl.DateTimeFormat(undefined, { day: "numeric" })
  const month = new Intl.DateTimeFormat(undefined, { month: "short" })
  const startDay = day.format(startDate)
  const endDay = day.format(endDate)
  if (startDate.getFullYear() === endDate.getFullYear() && startDate.getMonth() === endDate.getMonth()) {
    return `${startDay}–${endDay} ${month.format(endDate)}`
  }
  if (startDate.getFullYear() === endDate.getFullYear()) {
    return `${startDay} ${month.format(startDate)} – ${endDay} ${month.format(endDate)}`
  }
  const year = new Intl.DateTimeFormat(undefined, { year: "numeric" })
  return `${startDay} ${month.format(startDate)} ${year.format(startDate)} – ${endDay} ${month.format(endDate)} ${year.format(endDate)}`
}

export const todayKey = () => dateKey(new Date())

export const shiftDateKey = (value: string, amount: number) =>
  dateKey(addDays(parseDateKey(value), amount))

export const weekdayLabel = (value: string) => {
  const name = new Intl.DateTimeFormat(undefined, { weekday: "short" })
    .format(parseDateKey(value))
    .replace(".", "")
  return name.slice(0, 3).toUpperCase()
}

export const longDateLabel = (value: string) =>
  new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(parseDateKey(value))
