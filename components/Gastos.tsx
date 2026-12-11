'use client';

// ============================================
// COMPONENTE PRINCIPAL: GASTOS (PASTEL)
// ============================================

import { businessDate } from '@/lib/domain/finance/businessTime'
import { useState, useEffect, useCallback, useRef } from 'react';
import { Expense, ExpenseFormData, ExpenseFilters } from '@/lib/types';
import { getExpenses, createExpense, updateExpense, deleteExpense, getExpenseStats, getExpenseReceiptViewUrl } from '@/lib/expenseService';
import { exportToCSV } from '@/lib/expenseUtils';
import ExpenseCard from './ExpenseCard';
import ExpenseForm from './ExpenseForm';
import ExpenseFiltersComponent from './ExpenseFilters';
import ExpenseStatsComponent from './ExpenseStats';
import Loader from './Loader';
import { EmptyState } from '@/components/ui/EmptyState';
import { Plus, Download, Wallet, BarChart3, Trash2, Filter } from 'lucide-react';
import { ExpenseStats as ExpenseStatsType } from '@/lib/types';
import { useToast } from '@/context/ToastContext';
import { useConfirm } from '@/hooks/useConfirm';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { BulkActionDialog, BulkSelectList } from '@/components/ui/BulkActionDialog';
import { trackError, ObservabilityEvent } from '@/lib/observability';

export default function Gastos() {
    const { showSuccess, showError } = useToast();
    const { confirm, confirmProps } = useConfirm();
    const [expenses, setExpenses] = useState<Expense[]>([]);
    const statsRequest = useRef(0);
    const [statsError, setStatsError] = useState(false);
    const [stats, setStats] = useState<ExpenseStatsType | null>(null);
    const [filters, setFilters] = useState<ExpenseFilters>({});
    const [isLoading, setIsLoading] = useState(true);
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [editingExpense, setEditingExpense] = useState<Expense | undefined>();
    const [showStats, setShowStats] = useState(true);
    const [mostrarEliminarGastosModal, setMostrarEliminarGastosModal] = useState(false);
    const [gastosSeleccionados, setGastosSeleccionados] = useState<Set<string>>(new Set());
    const [eliminandoGastos, setEliminandoGastos] = useState(false);
    const [bulkDeleteError, setBulkDeleteError] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [filtersPanelOpen, setFiltersPanelOpen] = useState(false);
    const [receiptPreviewForForm, setReceiptPreviewForForm] = useState<string | null>(null);

    // Cargar gastos
    const loadExpenses = useCallback(async () => {
        try {
            setIsLoading(true);
            const data = await getExpenses(filters);
            setExpenses(data);
        } catch (error) {
            console.error('Error loading expenses:', error);
            showError('Error al cargar gastos');
        } finally {
            setIsLoading(false);
        }
    }, [filters, showError]);

    // Cargar estadísticas
    const loadStats = async () => {
        const request = ++statsRequest.current;
        try {
            const data = await getExpenseStats();
            if (request !== statsRequest.current) return;
            setStatsError(false);
            setStats(data);
        } catch (error) {
            if (request !== statsRequest.current) return;
            setStatsError(true);
            console.error('Error loading stats:', error);
        }
    };

    useEffect(() => {
        loadExpenses();
    }, [loadExpenses]);

    useEffect(() => {
        loadStats();
    }, []);


    const refreshStats = () => {
        setStatsError(false);
        setStats(null);
        void loadStats();
    };

    // Manejar creación/edición (evita doble envío deshabilitando el botón mientras guarda)
    const handleSubmit = async (data: ExpenseFormData) => {
        if (isSubmitting) return;
        setIsSubmitting(true);
        try {
            if (editingExpense) {
                await updateExpense(editingExpense.id, data, editingExpense.receipt_url ?? null);
                showSuccess('Gasto actualizado correctamente');
            } else {
                await createExpense(data);
                showSuccess('Gasto creado correctamente');
            }
            setIsFormOpen(false);
            setEditingExpense(undefined);
            setReceiptPreviewForForm(null);
            loadExpenses();
            refreshStats();
        } catch (error: unknown) {
            console.error('Error saving expense:', error);
            const err = error as { message?: string; name?: string } | null;
            const isStorageError = err?.message?.includes('Storage') || err?.message?.includes('upload') || err?.name === 'StorageApiError';
            if (isStorageError) {
                showError('No se pudo subir el comprobante. Revisá que sea imagen o PDF y volvé a intentar.');
            } else {
                showError('Error al guardar gasto');
            }
        } finally {
            setIsSubmitting(false);
        }
    };

    // Manejar eliminación (uno solo, desde la tarjeta)
    const handleDelete = async (id: string) => {
        const ok = await confirm({
            title: '¿Eliminar este gasto?',
            description: 'Esta acción no se puede deshacer.',
            confirmLabel: 'Eliminar',
            danger: true,
        });
        if (!ok) return;
        try {
            await deleteExpense(id);
            showSuccess('Gasto eliminado correctamente');
            loadExpenses();
            refreshStats();
        } catch (error) {
            trackError(error, { event: ObservabilityEvent.SERVER_ERROR, route: '/gastos' });
            showError('Error al eliminar gasto');
        }
    };

    const toggleSeleccionGasto = (id: string) => {
        setGastosSeleccionados(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const seleccionarTodosGastos = () => {
        if (gastosSeleccionados.size === expenses.length) {
            setGastosSeleccionados(new Set());
        } else {
            setGastosSeleccionados(new Set(expenses.map(e => e.id)));
        }
    };

    const handleEliminarGastosSeleccionados = async () => {
        if (gastosSeleccionados.size === 0) {
            setBulkDeleteError('Seleccioná al menos un gasto.');
            return;
        }
        if (eliminandoGastos) return;
        setBulkDeleteError(null);
        setEliminandoGastos(true);
        try {
            for (const id of gastosSeleccionados) {
                await deleteExpense(id);
            }
            setExpenses(expenses.filter(e => !gastosSeleccionados.has(e.id)));
            setGastosSeleccionados(new Set());
            setMostrarEliminarGastosModal(false);
            refreshStats();
            showSuccess('Gastos eliminados correctamente.');
        } catch (error) {
            trackError(error, { event: ObservabilityEvent.SERVER_ERROR, route: '/gastos' });
            const msg = 'Error al eliminar algunos gastos. Podés reintentar.';
            setBulkDeleteError(msg);
            showError(msg);
        } finally {
            setEliminandoGastos(false);
        }
    };

    // Manejar edición
    const handleEdit = async (expense: Expense) => {
        setEditingExpense(expense);
        setReceiptPreviewForForm(null);
        if (expense.receipt_url) {
            const u = await getExpenseReceiptViewUrl(expense);
            setReceiptPreviewForForm(u);
        }
        setIsFormOpen(true);
    };

    // Exportar a CSV
    const handleExport = () => {
        exportToCSV(expenses, `gastos-${businessDate()}.csv`);
        showSuccess('Gastos exportados correctamente');
    };

    return (
        <div className="flex flex-col gap-10 animate-fade-in pb-12 text-ink">
            {/* Header */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                <div>
                    <h1 className="text-2xl sm:text-3xl font-extrabold text-ink tracking-tight flex items-center gap-2.5">
                        <span className="text-accent">✦</span>
                        Gestión de Gastos
                    </h1>
                    <p className="text-muted text-sm font-medium mt-1">Controla y optimiza tus egresos de forma simple.</p>
                </div>
                <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto">
                    <button
                        onClick={() => setShowStats(!showStats)}
                        className="btn-ghost bg-surface shadow-sm border-line text-muted hover:text-accent px-4 py-2.5 text-sm font-medium rounded-xl"
                    >
                        <BarChart3 size={18} />
                        <span className="hidden sm:inline">{showStats ? 'Ocultar' : 'Ver'} Stats</span>
                    </button>
                    <button
                        onClick={handleExport}
                        disabled={expenses.length === 0}
                        className="btn-ghost bg-surface shadow-sm border-line text-muted hover:text-accent px-4 py-2.5 text-sm font-medium rounded-xl"
                    >
                        <Download size={18} />
                        <span className="hidden sm:inline">Exportar</span>
                    </button>
                    <button
                        onClick={() => { setEditingExpense(undefined); setReceiptPreviewForForm(null); setIsFormOpen(true); }}
                        className="btn-primary px-5 py-2.5 text-sm font-bold rounded-full gap-2"
                    >
                        <Plus size={18} />
                        Nuevo Gasto
                    </button>
                </div>
            </div>

            {showStats && (
                <div className="animate-fade-in">
                    {statsError ? (
                        <div role="alert" className="mb-6">
                            No se pudieron cargar las estadísticas de gastos.{' '}
                            <button type="button" className="underline" onClick={refreshStats}>Reintentar</button>
                        </div>
                    ) : <ExpenseStatsComponent stats={stats} isLoading={!stats} />}
                </div>
            )}

            {/* Movimientos: layout de dos columnas cuando el panel de filtros está abierto */}
            <section className="flex flex-col gap-8">
                <header className="flex flex-col gap-4">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                        <div className="flex items-center gap-3 flex-wrap">
                            <h2 className="text-lg font-bold text-ink">Movimientos</h2>
                            <span className="bg-primary-soft px-2.5 py-0.5 rounded-lg text-xs font-bold text-accent">
                                {expenses.length}
                            </span>
                            {expenses.length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setMostrarEliminarGastosModal(true);
                                        setGastosSeleccionados(new Set());
                                        setBulkDeleteError(null);
                                    }}
                                    className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-danger hover:bg-danger-soft font-semibold text-sm transition-colors"
                                >
                                    <Trash2 size={16} />
                                    Eliminar gastos
                                </button>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={() => setFiltersPanelOpen(prev => !prev)}
                            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl transition-all font-medium text-sm border shrink-0 ${Object.keys(filters).length > 0
                                ? 'bg-primary-soft text-accent border-pink-200 dark:border-pink-800'
                                : 'bg-surface text-muted border-line hover:bg-canvas'
                            }`}
                        >
                            <Filter className="w-4 h-4" />
                            Filtros
                            {Object.keys(filters).length > 0 && (
                                <span className="bg-pink-500 dark:bg-pink-500 text-white text-[10px] font-bold rounded-full min-w-[20px] h-5 px-1.5 flex items-center justify-center">
                                    {Object.keys(filters).length}
                                </span>
                            )}
                        </button>
                    </div>
                </header>

                <div className={`flex flex-col ${filtersPanelOpen ? 'lg:flex-row' : ''} gap-6 lg:gap-8`}>
                    <div className="flex-1 min-w-0">
                        {isLoading ? (
                            <div className="flex justify-center py-12">
                                <Loader text="Cargando gastos..." />
                            </div>
                        ) : expenses.length === 0 ? (
                            <EmptyState
                                icon={<Wallet className="w-12 h-12 text-pink-400" />}
                                title="Sin movimientos registrados"
                                description="Comenzá a cargar gastos para ver el análisis y llevar el control."
                                action={
                                    <button onClick={() => setIsFormOpen(true)} className="btn-primary">
                                        <Plus size={18} />
                                        Crear primer gasto
                                    </button>
                                }
                            />
                        ) : (
                            <div className="flex flex-col gap-5">
                                {expenses.map((expense) => (
                                    <ExpenseCard
                                        key={expense.id}
                                        expense={expense}
                                        onEdit={handleEdit}
                                        onDelete={handleDelete}
                                    />
                                ))}
                            </div>
                        )}
                    </div>

                    {filtersPanelOpen && (
                        <aside className="w-full lg:w-[400px] lg:flex-shrink-0 lg:self-start">
                            <ExpenseFiltersComponent
                                filters={filters}
                                onFiltersChange={setFilters}
                                onClose={() => setFiltersPanelOpen(false)}
                            />
                        </aside>
                    )}
                </div>
            </section>

            {/* Formulario Modal */}
            {isFormOpen && (
                <ExpenseForm
                    expense={editingExpense}
                    storedReceiptPreviewUrl={receiptPreviewForForm}
                    onSubmit={handleSubmit}
                    onCancel={() => {
                        setIsFormOpen(false);
                        setEditingExpense(undefined);
                        setReceiptPreviewForForm(null);
                    }}
                    isLoading={isSubmitting}
                />
            )}

            <BulkActionDialog
                open={mostrarEliminarGastosModal}
                onClose={() => {
                    if (eliminandoGastos) return;
                    setMostrarEliminarGastosModal(false);
                    setBulkDeleteError(null);
                }}
                title="Eliminar gastos"
                description={`Seleccioná los gastos a eliminar (${gastosSeleccionados.size} seleccionado(s)). Esta acción no se puede deshacer.`}
                loading={eliminandoGastos}
                error={bulkDeleteError}
                testId="bulk-delete-gastos"
                footer={
                    <>
                        <button
                            type="button"
                            onClick={() => {
                                if (eliminandoGastos) return;
                                setMostrarEliminarGastosModal(false);
                                setBulkDeleteError(null);
                            }}
                            disabled={eliminandoGastos}
                            className="btn-ghost flex-1 sm:flex-none px-4 py-3 rounded-xl"
                            data-testid="bulk-delete-gastos-cancel"
                        >
                            Cancelar
                        </button>
                        <button
                            type="button"
                            onClick={() => void handleEliminarGastosSeleccionados()}
                            disabled={eliminandoGastos || gastosSeleccionados.size === 0}
                            className="flex-1 sm:flex-none px-4 py-3 rounded-xl font-bold text-sm bg-danger-soft text-danger hover:bg-danger-soft border border-danger-line disabled:opacity-50 disabled:cursor-not-allowed"
                            data-testid="bulk-delete-gastos-confirm"
                        >
                            {eliminandoGastos
                                ? 'Eliminando…'
                                : `Eliminar ${gastosSeleccionados.size} gasto(s)`}
                        </button>
                    </>
                }
            >
                <BulkSelectList
                    testId="bulk-delete-gastos-list"
                    allSelected={expenses.length > 0 && gastosSeleccionados.size === expenses.length}
                    onToggleAll={seleccionarTodosGastos}
                    emptyMessage="No hay gastos con los filtros actuales."
                    items={expenses.map((expense) => ({
                        id: expense.id,
                        label: expense.description || 'Sin descripción',
                        meta: `${expense.date} · $${expense.amount.toLocaleString()}`,
                        selected: gastosSeleccionados.has(expense.id),
                        onToggle: () => toggleSeleccionGasto(expense.id),
                    }))}
                />
            </BulkActionDialog>

            <ConfirmDialog {...confirmProps} testId="confirm-gasto" />
        </div>
    );
}
