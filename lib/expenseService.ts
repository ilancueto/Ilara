// ============================================
// SERVICIO DE GASTOS - SUPABASE
// ============================================

import { format, parseISO, startOfMonth, subDays, subMonths } from 'date-fns';
import { businessDate } from '@/lib/domain/finance/businessTime';
import { getBrowserSupabase } from '@/lib/supabase/browser';
import { cleanupReceipt, deleteReceiptObject, getReceiptSignedUrl, uploadReceiptFile } from '@/lib/receiptStorage';
import {
    Expense,
    ExpenseFormData,
    ExpenseFilters,
    ExpenseStats,
    ExpenseCategory
} from './types';
import { calculatePercentageChange, getMonthName } from './expenseUtils';
import { EXPENSE_LIST_COLUMNS } from '@/lib/domain/expenses/columns';

// Obtener gastos con filtros
export async function getExpenses(filters?: ExpenseFilters): Promise<Expense[]> {
    let query = getBrowserSupabase()
        .from('expenses')
        .select(EXPENSE_LIST_COLUMNS)
        .order('date', { ascending: false });

    // Aplicar filtros
    if (filters?.dateFrom) {
        query = query.gte('date', filters.dateFrom);
    }

    if (filters?.dateTo) {
        query = query.lte('date', filters.dateTo);
    }

    if (filters?.category) {
        query = query.eq('category', filters.category);
    }

    if (filters?.paymentMethod) {
        query = query.eq('payment_method', filters.paymentMethod);
    }

    if (filters?.minAmount !== undefined) {
        query = query.gte('amount', filters.minAmount);
    }

    if (filters?.maxAmount !== undefined) {
        query = query.lte('amount', filters.maxAmount);
    }

    const { data, error } = await query;

    if (error) {
        console.error('Error fetching expenses:', error);
        throw error;
    }

    return data || [];
}

// Crear nuevo gasto
export async function createExpense(formData: ExpenseFormData): Promise<Expense> {

    // Subir comprobante si existe
    let receiptUrl: string | undefined;
    if (formData.receipt) {
        receiptUrl = await uploadReceiptFile(formData.receipt, 'expense');
    }

    // Obtener user_id
    const { data: { user } } = await getBrowserSupabase().auth.getUser();
    if (!user) throw new Error('User not authenticated');

    const expenseData = {
        date: formData.date,
        category: formData.category,
        description: formData.description,
        amount: formData.amount,
        payment_method: formData.payment_method,
        receipt_url: receiptUrl,
        notes: formData.notes,
        user_id: user.id,
    };

    const { data, error } = await getBrowserSupabase()
        .from('expenses')
        .insert(expenseData)
        .select()
        .single();

    if (error) {
        console.error('Error creating expense:', error);
        // Si falla, eliminar el comprobante subido
        if (receiptUrl) {
            await deleteReceiptObject(receiptUrl);
        }
        throw error;
    }

    return data;
}

// Actualizar gasto
export async function updateExpense(id: string, formData: Partial<ExpenseFormData>, previousReceipt: string | null): Promise<Expense> {

    // Si hay un nuevo comprobante, subirlo
    let receiptUrl: string | undefined;
    if (formData.receipt) {
        receiptUrl = await uploadReceiptFile(formData.receipt, 'expense');
    }

    const { data: { user } } = await getBrowserSupabase().auth.getUser();
    const updateData: Record<string, unknown> = {
        ...(formData.date && { date: formData.date }),
        ...(formData.category && { category: formData.category }),
        ...(formData.description && { description: formData.description }),
        ...(formData.amount !== undefined && { amount: formData.amount }),
        ...(formData.payment_method && { payment_method: formData.payment_method }),
        ...(formData.notes !== undefined && { notes: formData.notes }),
        ...(receiptUrl && { receipt_url: receiptUrl }),
    };
    if (user?.id) updateData.updated_by = user.id;

    const query = getBrowserSupabase()
        .from('expenses')
        .update(updateData as Record<string, never>)
        .eq('id', id);
    if (receiptUrl) {
        if (previousReceipt === null) query.is('receipt_url', null);
        else query.eq('receipt_url', previousReceipt);
    }
    const { data, error, status } = await query.select().single();
    if (error) {
        if (receiptUrl && status >= 400 && status < 500) await cleanupReceipt(receiptUrl);
        throw error;
    }
    if (receiptUrl && data.receipt_url !== previousReceipt) await cleanupReceipt(previousReceipt);
    return data;
}

// Eliminar gasto
export async function deleteExpense(id: string): Promise<void> {

    // Primero obtener el gasto para eliminar el comprobante
    const { data: expense } = await getBrowserSupabase()
        .from('expenses')
        .select('receipt_url')
        .eq('id', id)
        .single();

    // Eliminar el gasto
    const { error } = await getBrowserSupabase()
        .from('expenses')
        .delete()
        .eq('id', id);

    if (error) {
        console.error('Error deleting expense:', error);
        throw error;
    }

    // Eliminar el comprobante si existe
    if (expense?.receipt_url) {
        await deleteReceiptObject(expense.receipt_url);
    }
}

/** URL temporal para ver comprobante de gasto (bucket privado). */
export async function getExpenseReceiptViewUrl(expense: Pick<Expense, 'receipt_url'>): Promise<string | null> {
    return getReceiptSignedUrl(expense.receipt_url);
}

// Obtener estadísticas de gastos
export async function getExpenseStats(): Promise<ExpenseStats> {

    const today = businessDate();
    const now = parseISO(today);
    const recentStart = format(subDays(now, 29), 'yyyy-MM-dd');
    const months = Array.from({ length: 6 }, (_, index) => {
        const date = subMonths(startOfMonth(now), 5 - index);
        return { key: format(date, 'yyyy-MM'), month: getMonthName(date), total: 0 };
    });
    const categories = new Map<ExpenseCategory, ExpenseStats['byCategory'][number]>();

    // Una lectura para todos los indicadores, paginada según el límite de PostgREST.
    let offset = 0;
    while (true) {
        const { data, error, count } = await getBrowserSupabase()
            .from('expenses')
            .select('date, category, amount', { count: 'exact' })
            .gte('date', months[0].key + '-01')
            .lte('date', today)
            .order('date').order('id')
            .range(offset, offset + 999);
        if (error) throw error;
        if (!data || count === null || (!data.length && offset < count)) {
            throw new Error('Respuesta incompleta al consultar gastos');
        }
        for (const row of data) {
            const amount = Number(row.amount);
            const month = months.find((item) => item.key === row.date.slice(0, 7));
            if (month) month.total += amount;
            if (row.date < recentStart) continue;
            const category = row.category as ExpenseCategory;
            const entry = categories.get(category) ?? { category, total: 0, count: 0 };
            entry.total += amount;
            entry.count++;
            categories.set(category, entry);
        }
        offset += data.length;
        if (offset >= count) break;
    }

    const totalMonth = months[5].total;
    const totalPrevMonth = months[4].total;
    const byCategory = [...categories.values()].sort((a, b) => b.total - a.total);
    return {
        totalMonth,
        totalPrevMonth,
        percentageChange: calculatePercentageChange(totalMonth, totalPrevMonth),
        byCategory,
        trend: months.map(({ month, total }) => ({ month, total })),
        topCategories: byCategory.slice(0, 5),
    };
}
