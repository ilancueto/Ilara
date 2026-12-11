import { addDays, format, parseISO, startOfMonth, startOfWeek } from 'date-fns'

export const BUSINESS_ZONE = 'America/Argentina/Buenos_Aires'

const clock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: BUSINESS_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

export function businessDateTime(at = new Date()) {
  return clock.format(at).replace(' ', 'T').slice(0, 16)
}

export function businessDate(at = new Date()) {
  return businessDateTime(at).slice(0, 10)
}

// datetime-local no incluye zona. Calculamos el desfase para la fecha elegida.
export function businessInstant(local: string) {
  const wall = new Date(local + 'Z')
  const displayed = clock.format(wall).replace(' ', 'T')
  const offset = Date.parse(displayed + 'Z') - Math.floor(wall.getTime() / 1000) * 1000
  return new Date(wall.getTime() - offset).toISOString()
}

export function businessRange(from: string, to: string) {
  const next = format(addDays(parseISO(to), 1), 'yyyy-MM-dd')
  return { start: businessInstant(from + 'T00:00'), end: businessInstant(next + 'T00:00') }
}

export function historyPeriod(filter: 'hoy' | 'semana' | 'mes' | 'todo') {
  const to = businessDate()
  const today = parseISO(to)
  const start = filter === 'mes' ? startOfMonth(today) : filter === 'semana' ? startOfWeek(today) : today
  return { from: filter === 'todo' ? '2016-01-01' : format(start, 'yyyy-MM-dd'), to }
}

export function editedSaleDate(original: string, selected: string) {
  if (!selected) return undefined
  if (!original) return businessInstant(selected + 'T00:00')
  const date = new Date(original)
  if (businessDate(date) === selected) return undefined
  const time = clock.format(date).slice(11)
  return businessInstant(selected + 'T' + time + date.toISOString().slice(19, 23))
}
