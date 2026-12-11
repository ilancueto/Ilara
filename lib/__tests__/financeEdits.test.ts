import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getExpenseStats, updateExpense } from '@/lib/expenseService'
import { updateSale } from '@/lib/saleService'

const { from, remove, upload } = vi.hoisted(() => ({ from: vi.fn(), remove: vi.fn(), upload: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({
  getUser: async () => ({ id: 'staff' }),
  getBrowserSupabase: () => ({
    from, auth: { getUser: async () => ({ data: { user: { id: 'staff' } } }) },
    storage: { from: () => ({ remove, upload }) },
  }),
}))

const query = {
  select: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
  update: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
  gte: vi.fn().mockReturnThis(), lte: vi.fn().mockReturnThis(),
  range: vi.fn(), single: vi.fn(),
}

beforeEach(() => {
  vi.clearAllMocks()
  from.mockReturnValue(query)
  remove.mockResolvedValue({ error: null })
  upload.mockResolvedValue({ error: null })
})
afterEach(() => vi.useRealTimers())

describe('Estadísticas de gastos', () => {
  it('suma varias páginas y separa los meses de los últimos 30 días', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2027-01-01T01:30:00Z'))
    query.range.mockResolvedValueOnce({ count: 3, data: [
      { date: '2026-11-30', category: 'otros', amount: 5 },
      { date: '2026-12-01', category: 'otros', amount: 10 },
    ] }).mockResolvedValueOnce({ count: 3, data: [
      { date: '2026-12-02', category: 'otros', amount: 20 },
    ] })
    const stats = await getExpenseStats()
    expect(query.gte).toHaveBeenCalledWith('date', '2026-07-01')
    expect(query.lte).toHaveBeenCalledWith('date', '2026-12-31')
    expect(query.range).toHaveBeenLastCalledWith(2, 1001)
    expect(stats.trend.map(item => item.total)).toEqual([0, 0, 0, 0, 5, 30])
    expect(stats.totalMonth).toBe(30)
    expect(stats.totalPrevMonth).toBe(5)
    expect(stats.byCategory).toEqual([{ category: 'otros', count: 1, total: 20 }])
  })

  it('propaga errores en lugar de mostrar ceros', async () => {
    query.range.mockResolvedValueOnce({ data: null, error: new Error('sin conexión') })
    await expect(getExpenseStats()).rejects.toThrow('sin conexión')
  })
})

describe('Cambios de comprobante', () => {
  const old = 'staff/old.pdf'
  const receipt = new File(['%PDF-1.4'], 'new.pdf', { type: 'application/pdf' })

  it('quita el archivo anterior tras confirmar el cambio de la venta', async () => {
    query.single.mockResolvedValueOnce({ data: { receipt_url: null } })
    await updateSale(1, { clearReceipt: true }, old)
    expect(query.eq).toHaveBeenCalledWith('receipt_url', old)
    expect(remove).toHaveBeenCalledWith([old])
    expect(remove.mock.invocationCallOrder[0]).toBeGreaterThan(query.single.mock.invocationCallOrder[0])
  })

  it('no borra archivos al editar solo notas', async () => {
    query.single.mockResolvedValueOnce({ data: { receipt_url: old } })
    await updateSale(1, { notes: 'nota' }, old)
    expect(remove).not.toHaveBeenCalled()
  })

  it('limpia el anterior al reemplazar el comprobante de un gasto', async () => {
    query.single.mockResolvedValueOnce({ data: { receipt_url: 'staff/new.pdf' } })
    await updateExpense('1', { receipt }, old)
    expect(remove).toHaveBeenCalledWith([old])
  })

  it('conserva ambos archivos si se desconoce el resultado de la escritura', async () => {
    query.single.mockResolvedValueOnce({ error: new Error('sin respuesta'), status: 0 })
    await expect(updateSale(1, { receipt }, old)).rejects.toThrow('sin respuesta')
    expect(remove).not.toHaveBeenCalled()
  })

  it('una edición desactualizada descarta solo el archivo nuevo', async () => {
    query.single.mockResolvedValueOnce({ error: new Error('conflicto'), status: 406 })
    await expect(updateSale(1, { receipt }, old)).rejects.toThrow('conflicto')
    expect(remove).toHaveBeenCalledExactlyOnceWith([upload.mock.calls[0][0]])
    expect(remove).not.toHaveBeenCalledWith([old])
  })
})
