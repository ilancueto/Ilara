import { describe, expect, it } from 'vitest'
import { businessDate, businessDateTime, businessInstant, businessRange, editedSaleDate } from '@/lib/domain/finance/businessTime'
import { formatDateCsv } from '@/lib/csvUtils'

describe('Día comercial en Argentina', () => {
  const late = new Date('2027-01-01T01:30:00.000Z')

  it('mantiene la fecha de ingresos y gastos hasta medianoche', () => {
    expect(businessDate(late)).toBe('2026-12-31')
    expect(businessDate(new Date('2027-01-01T03:00:00Z'))).toBe('2027-01-01')
    expect(formatDateCsv('2026-12-31')).toBe('31/12/2026')
    expect(formatDateCsv(late)).toBe('31/12/2026')
  })

  it('permite guardar la hora propuesta en pagos sin sumar tres horas', () => {
    expect(businessDateTime(late)).toBe('2026-12-31T22:30')
    expect(businessInstant(businessDateTime(late))).toBe(late.toISOString())
  })

  it('omite la fecha intacta y conserva la hora cuando cambia el día', () => {
    const original = '2027-01-01T01:30:45.123Z'
    expect(editedSaleDate(original, '2026-12-31')).toBeUndefined()
    expect(editedSaleDate(original, '2026-12-30')).toBe('2026-12-31T01:30:45.123Z')
  })

  it('incluye hasta el último instante del mes con límite superior exclusivo', () => {
    expect(businessRange('2026-12-01', '2026-12-31')).toEqual({
      start: '2026-12-01T03:00:00.000Z', end: '2027-01-01T03:00:00.000Z',
    })
  })
})
