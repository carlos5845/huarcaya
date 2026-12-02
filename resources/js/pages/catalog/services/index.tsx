import { Head, router, useForm } from '@inertiajs/react';
import {
    ArrowDown,
    ArrowUp,
    CheckCircle2,
    Edit,
    FileCheck2,
    Layers,
    ListChecks,
    Loader2,
    Plus,
    Power,
    Search,
    ShieldCheck,
    SlidersHorizontal,
    Trash2,
    Wrench,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import ConfirmDialog from '@/components/confirm-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { useConfirmDialog } from '@/hooks/use-confirm';
import AppLayout from '@/layouts/app-layout';

const breadcrumbs = [
    { title: 'Comercial y Ventas', href: '/quotations' },
    { title: 'Catálogo de Servicios', href: '/services' },
];

const SUGGESTED_UNITS = [
    'Servicio',
    'Hora',
    'Día',
    'Tramo',
    'Hilo',
    'Metro',
    'Kilómetro',
    'Unidad',
    'Proyecto',
    'Visita técnica',
    'Punto',
];

const SUGGESTED_CATEGORIES = [
    'Instalación',
    'Mantenimiento',
    'Certificación',
    'Desmontaje',
    'Soporte Técnico',
    'Consultoría',
    'Reparación',
    'General',
];

interface ActivityItem {
    order: number;
    text: string;
    notes?: string | null;
}

interface SpecItem {
    key: string;
    value: string;
}

interface CostBreakdown {
    labor: number;
    transport: number;
    consumables: number;
    others: number;
}

interface ServiceItem {
    id: number;
    uuid: string;
    code: string;
    category: string | null;
    name: string;
    description: string | null;
    default_unit: string;
    reference_price: number;
    estimated_unit_cost: number;
    accounting_account_code: string;
    subject_to_detraction: boolean;
    detraction_rate: number;
    default_cost_breakdown?: CostBreakdown | null;
    default_activities?: ActivityItem[] | null;
    default_specifications?: SpecItem[] | null;
    default_deliverables?: string[] | null;
    default_conditions?: string | null;
    is_active: boolean;
}

interface Props {
    services: {
        data: ServiceItem[];
        links: Array<{ url: string | null; label: string; active: boolean }>;
        total: number;
    };
    categories: string[];
    counts: {
        total: number;
        active: number;
        inactive: number;
        detraction: number;
    };
    filters: {
        search: string;
        category: string;
        status: string;
    };
}

export default function ServiceCatalogIndex({ services, categories, counts, filters }: Props) {
    const [search, setSearch] = useState(filters.search || '');
    const [categoryFilter, setCategoryFilter] = useState(filters.category || 'ALL');
    const [statusFilter, setStatusFilter] = useState(filters.status || 'ACTIVE');

    const [isOpen, setIsOpen] = useState(false);
    const [editingId, setEditingId] = useState<number | null>(null);
    const [activeModalTab, setActiveModalTab] = useState('general');

    const { confirm, dialogProps } = useConfirmDialog();

    const { data, setData, post, put, processing, errors, reset, clearErrors } = useForm<{
        code: string;
        category: string;
        name: string;
        description: string;
        default_unit: string;
        reference_price: string | number;
        estimated_unit_cost: string | number;
        accounting_account_code: string;
        subject_to_detraction: boolean;
        detraction_rate: string | number;
        default_cost_breakdown: CostBreakdown;
        default_activities: ActivityItem[];
        default_specifications: SpecItem[];
        default_deliverables: string[];
        default_conditions: string;
        is_active: boolean;
    }>({
        code: '',
        category: 'Instalación',
        name: '',
        description: '',
        default_unit: 'Servicio',
        reference_price: '',
        estimated_unit_cost: '',
        accounting_account_code: '70411',
        subject_to_detraction: true,
        detraction_rate: 12,
        default_cost_breakdown: { labor: 0, transport: 0, consumables: 0, others: 0 },
        default_activities: [],
        default_specifications: [],
        default_deliverables: [],
        default_conditions: '',
        is_active: true,
    });

    const applyFilters = (overrides?: Partial<typeof filters>) => {
        router.get(
            '/services',
            {
                search: overrides?.search !== undefined ? overrides.search : search || undefined,
                category: overrides?.category !== undefined ? overrides.category : categoryFilter,
                status: overrides?.status !== undefined ? overrides.status : statusFilter,
            },
            { preserveState: true, preserveScroll: true },
        );
    };

    const openCreate = () => {
        setEditingId(null);
        reset();
        clearErrors();
        setActiveModalTab('general');
        setIsOpen(true);
    };

    const openEdit = (svc: ServiceItem) => {
        setEditingId(svc.id);
        setData({
            code: svc.code || '',
            category: svc.category || 'General',
            name: svc.name || '',
            description: svc.description || '',
            default_unit: svc.default_unit || 'Servicio',
            reference_price: Number(svc.reference_price ?? 0),
            estimated_unit_cost: Number(svc.estimated_unit_cost ?? 0),
            accounting_account_code: svc.accounting_account_code || '70411',
            subject_to_detraction: Boolean(svc.subject_to_detraction),
            detraction_rate: Number(svc.detraction_rate ?? 12),
            default_cost_breakdown: {
                labor: Number(svc.default_cost_breakdown?.labor ?? 0),
                transport: Number(svc.default_cost_breakdown?.transport ?? 0),
                consumables: Number(svc.default_cost_breakdown?.consumables ?? 0),
                others: Number(svc.default_cost_breakdown?.others ?? 0),
            },
            default_activities: Array.isArray(svc.default_activities) ? svc.default_activities : [],
            default_specifications: Array.isArray(svc.default_specifications) ? svc.default_specifications : [],
            default_deliverables: Array.isArray(svc.default_deliverables) ? svc.default_deliverables : [],
            default_conditions: svc.default_conditions || '',
            is_active: Boolean(svc.is_active),
        });
        clearErrors();
        setActiveModalTab('general');
        setIsOpen(true);
    };

    const updateBreakdown = (field: keyof CostBreakdown, rawVal: string) => {
        const val = rawVal === '' ? 0 : Number(rawVal);
        const next = { ...data.default_cost_breakdown, [field]: Number.isNaN(val) ? 0 : val };
        const sum = Number((next.labor + next.transport + next.consumables + next.others).toFixed(2));
        setData((prev) => ({
            ...prev,
            default_cost_breakdown: next,
            estimated_unit_cost: sum,
        }));
    };

    const addActivity = () => {
        setData('default_activities', [
            ...data.default_activities,
            { order: data.default_activities.length + 1, text: '', notes: '' },
        ]);
    };

    const moveActivity = (index: number, direction: -1 | 1) => {
        const target = index + direction;
        if (target < 0 || target >= data.default_activities.length) return;
        const copy = [...data.default_activities];
        [copy[index], copy[target]] = [copy[target], copy[index]];
        setData(
            'default_activities',
            copy.map((item, idx) => ({ ...item, order: idx + 1 })),
        );
    };

    const submit = (e: React.FormEvent) => {
        e.preventDefault();
        if (editingId) {
            put(`/services/${editingId}`, {
                onSuccess: () => {
                    setIsOpen(false);
                    toast.success('Servicio actualizado correctamente');
                },
                onError: () => toast.error('Revisa los campos obligatorios del servicio'),
            });
        } else {
            post('/services', {
                onSuccess: () => {
                    setIsOpen(false);
                    reset();
                    toast.success('Servicio registrado en el catálogo');
                },
                onError: () => toast.error('Revisa los campos obligatorios del servicio'),
            });
        }
    };

    useEffect(() => {
        const handleQueued = (event: Event) => {
            const detail = (event as CustomEvent)?.detail;
            if (detail?.url?.includes('/services')) {
                setIsOpen(false);
                reset();
            }
        };
        window.addEventListener('simaq:offline-mutation-queued', handleQueued);
        return () => window.removeEventListener('simaq:offline-mutation-queued', handleQueued);
    }, [reset]);

    const toggleStatus = (svc: ServiceItem) => {
        confirm({
            title: svc.is_active ? '¿Desactivar servicio?' : '¿Reactivar servicio?',
            description: svc.is_active
                ? `El servicio "${svc.name}" dejará de aparecer en nuevas cotizaciones (las cotizaciones históricas no se alteran).`
                : `El servicio "${svc.name}" volverá a estar disponible para cotizaciones.`,
            variant: svc.is_active ? 'warning' : 'info',
            confirmLabel: svc.is_active ? 'Sí, desactivar' : 'Sí, reactivar',
            onConfirm: () => router.delete(`/services/${svc.id}`),
        });
    };

    return (
        <>
            <Head title="Catálogo de Servicios" />

            <div className="flex flex-1 flex-col gap-5 p-6">
                {/* Encabezado */}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                            <Wrench className="h-6 w-6 text-primary" />
                            Catálogo Maestro de Servicios
                        </h1>
                        <p className="text-sm text-muted-foreground mt-0.5">
                            Plantillas reutilizables con actividades, especificaciones técnicas, entregables, cuenta PCGE 704 y detracción SPOT.
                        </p>
                    </div>
                    <Button onClick={openCreate} className="gap-2">
                        <Plus className="h-4 w-4" />
                        Nuevo Servicio
                    </Button>
                </div>

                {/* Tarjetas Resumen */}
                <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-xl border bg-card p-4 shadow-xs">
                        <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Total Servicios</div>
                        <div className="mt-1 text-2xl font-bold text-foreground">{counts.total}</div>
                    </div>
                    <div className="rounded-xl border bg-card p-4 shadow-xs">
                        <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Activos</div>
                        <div className="mt-1 text-2xl font-bold text-emerald-600 dark:text-emerald-400">{counts.active}</div>
                    </div>
                    <div className="rounded-xl border bg-card p-4 shadow-xs">
                        <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Sujetos a SPOT (Detracción)</div>
                        <div className="mt-1 text-2xl font-bold text-amber-600 dark:text-amber-400">{counts.detraction}</div>
                    </div>
                    <div className="rounded-xl border bg-card p-4 shadow-xs">
                        <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Categorías</div>
                        <div className="mt-1 text-2xl font-bold text-primary">{categories.length}</div>
                    </div>
                </div>

                {/* Filtros */}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex flex-1 flex-wrap items-center gap-2">
                        <div className="relative flex-1 min-w-[220px] max-w-sm">
                            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                            <Input
                                type="search"
                                placeholder="Buscar por código, nombre o categoría..."
                                className="pl-8 h-9 text-xs"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                onKeyDown={(e) => e.key === 'Enter' && applyFilters()}
                            />
                        </div>

                        <Select
                            value={categoryFilter}
                            onValueChange={(val) => {
                                setCategoryFilter(val);
                                applyFilters({ category: val });
                            }}
                        >
                            <SelectTrigger className="w-[180px] h-9 text-xs">
                                <SelectValue placeholder="Categoría" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="ALL">Todas las categorías</SelectItem>
                                {categories.map((cat) => (
                                    <SelectItem key={cat} value={cat}>
                                        {cat}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>

                        <Button variant="secondary" size="sm" className="h-9 text-xs" onClick={() => applyFilters()}>
                            Filtrar
                        </Button>
                    </div>

                    <Tabs
                        value={statusFilter}
                        onValueChange={(val) => {
                            setStatusFilter(val);
                            applyFilters({ status: val });
                        }}
                    >
                        <TabsList className="h-9">
                            <TabsTrigger value="ACTIVE" className="text-xs">
                                Activos ({counts.active})
                            </TabsTrigger>
                            <TabsTrigger value="INACTIVE" className="text-xs">
                                Inactivos ({counts.inactive})
                            </TabsTrigger>
                            <TabsTrigger value="ALL" className="text-xs">
                                Todos ({counts.total})
                            </TabsTrigger>
                        </TabsList>
                    </Tabs>
                </div>

                {/* Tabla */}
                <div className="rounded-xl border bg-card shadow-xs overflow-hidden">
                    <div className="overflow-x-auto">
                        <Table>
                            <TableHeader>
                                <TableRow className="bg-muted/40">
                                    <TableHead className="text-xs font-bold uppercase">Código</TableHead>
                                    <TableHead className="text-xs font-bold uppercase">Servicio / Categoría</TableHead>
                                    <TableHead className="text-xs font-bold uppercase">Unidad</TableHead>
                                    <TableHead className="text-xs font-bold uppercase">PCGE / SPOT</TableHead>
                                    <TableHead className="text-xs font-bold uppercase text-right">Precio Ref.</TableHead>
                                    <TableHead className="text-xs font-bold uppercase text-right">Costo Est.</TableHead>
                                    <TableHead className="text-xs font-bold uppercase">Plantilla Técnica</TableHead>
                                    <TableHead className="text-xs font-bold uppercase text-right">Acciones</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {services.data.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={8} className="h-32 text-center text-sm text-muted-foreground">
                                            No hay servicios registrados con los filtros seleccionados. Haz clic en <strong>"Nuevo Servicio"</strong> para crear tu primera plantilla.
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    services.data.map((svc) => (
                                        <TableRow key={svc.id} className="hover:bg-muted/30">
                                            <TableCell className="font-mono text-xs font-semibold text-primary">
                                                {svc.code}
                                            </TableCell>
                                            <TableCell>
                                                <div className="font-medium text-sm text-foreground">{svc.name}</div>
                                                <div className="flex items-center gap-1.5 mt-0.5">
                                                    {svc.category && (
                                                        <Badge variant="outline" className="text-[10px]">
                                                            {svc.category}
                                                        </Badge>
                                                    )}
                                                    {!svc.is_active && (
                                                        <Badge variant="destructive" className="text-[10px]">
                                                            Inactivo
                                                        </Badge>
                                                    )}
                                                </div>
                                            </TableCell>
                                            <TableCell className="text-xs">{svc.default_unit}</TableCell>
                                            <TableCell>
                                                <div className="flex flex-col gap-1">
                                                    <span className="font-mono text-xs text-muted-foreground">
                                                        Cta. {svc.accounting_account_code || '70411'}
                                                    </span>
                                                    {svc.subject_to_detraction ? (
                                                        <Badge variant="secondary" className="w-fit text-[10px] bg-amber-500/15 text-amber-700 dark:text-amber-300">
                                                            SPOT {Number(svc.detraction_rate).toFixed(0)}%
                                                        </Badge>
                                                    ) : (
                                                        <span className="text-[10px] text-muted-foreground">Sin detracción</span>
                                                    )}
                                                </div>
                                            </TableCell>
                                            <TableCell className="text-right font-mono text-sm font-semibold">
                                                S/ {Number(svc.reference_price).toFixed(2)}
                                            </TableCell>
                                            <TableCell className="text-right font-mono text-xs text-muted-foreground">
                                                S/ {Number(svc.estimated_unit_cost).toFixed(2)}
                                            </TableCell>
                                            <TableCell>
                                                <div className="flex flex-wrap gap-1 text-[11px] text-muted-foreground">
                                                    <Badge variant="outline" className="text-[10px]">
                                                        {(svc.default_activities || []).length} act.
                                                    </Badge>
                                                    <Badge variant="outline" className="text-[10px]">
                                                        {(svc.default_specifications || []).length} espec.
                                                    </Badge>
                                                    <Badge variant="outline" className="text-[10px]">
                                                        {(svc.default_deliverables || []).length} entreg.
                                                    </Badge>
                                                </div>
                                            </TableCell>
                                            <TableCell className="text-right">
                                                <div className="flex items-center justify-end gap-1">
                                                    <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEdit(svc)} title="Editar">
                                                        <Edit className="h-4 w-4" />
                                                    </Button>
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        className="h-8 w-8"
                                                        onClick={() => toggleStatus(svc)}
                                                        title={svc.is_active ? 'Desactivar' : 'Reactivar'}
                                                    >
                                                        <Power className={`h-4 w-4 ${svc.is_active ? 'text-amber-500' : 'text-emerald-500'}`} />
                                                    </Button>
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ))
                                )}
                            </TableBody>
                        </Table>
                    </div>

                    {services.links && services.links.length > 3 && (
                        <div className="flex items-center justify-between border-t p-3">
                            <span className="text-xs text-muted-foreground">
                                Mostrando {services.data.length} de {services.total} servicios
                            </span>
                            <div className="flex gap-1">
                                {services.links.map((link, idx) => (
                                    <Button
                                        key={idx}
                                        variant={link.active ? 'default' : 'outline'}
                                        size="sm"
                                        disabled={!link.url}
                                        onClick={() => link.url && router.get(link.url, {}, { preserveState: true })}
                                        dangerouslySetInnerHTML={{ __html: link.label }}
                                    />
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                {/* Modal Crear / Editar Servicio */}
                <Dialog open={isOpen} onOpenChange={setIsOpen}>
                    <DialogContent className="sm:max-w-3xl max-h-[90vh] flex flex-col p-0 overflow-hidden bg-card text-card-foreground border-border">
                        <DialogHeader className="p-5 pb-3 border-b">
                            <DialogTitle className="text-lg font-bold flex items-center gap-2">
                                <Wrench className="h-5 w-5 text-primary" />
                                {editingId ? 'Editar Plantilla de Servicio' : 'Nuevo Servicio en Catálogo'}
                            </DialogTitle>
                            <DialogDescription className="text-xs">
                                Al usar este servicio en una cotización, sus datos se copiarán como snapshot independiente sin afectar cotizaciones anteriores.
                            </DialogDescription>
                        </DialogHeader>

                        <form onSubmit={submit} className="flex-1 overflow-y-auto p-5 space-y-4">
                            <Tabs value={activeModalTab} onValueChange={setActiveModalTab}>
                                <TabsList className="grid grid-cols-4 w-full">
                                    <TabsTrigger value="general" className="text-xs gap-1">
                                        <Layers className="h-3.5 w-3.5" /> General / SUNAT
                                    </TabsTrigger>
                                    <TabsTrigger value="activities" className="text-xs gap-1">
                                        <ListChecks className="h-3.5 w-3.5" /> Actividades ({data.default_activities.length})
                                    </TabsTrigger>
                                    <TabsTrigger value="specs" className="text-xs gap-1">
                                        <SlidersHorizontal className="h-3.5 w-3.5" /> Alcance / Entregables
                                    </TabsTrigger>
                                    <TabsTrigger value="costs" className="text-xs gap-1">
                                        <ShieldCheck className="h-3.5 w-3.5" /> Costos / Condic.
                                    </TabsTrigger>
                                </TabsList>

                                {/* TAB 1: GENERAL Y CONTABLE */}
                                <TabsContent value="general" className="space-y-4 pt-3">
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                        <div className="space-y-1.5">
                                            <Label className="text-xs">Código (opcional)</Label>
                                            <Input
                                                placeholder="Auto: SER-001"
                                                value={data.code}
                                                onChange={(e) => setData('code', e.target.value)}
                                            />
                                            {errors.code && <p className="text-xs text-red-500">{errors.code}</p>}
                                        </div>
                                        <div className="space-y-1.5 sm:col-span-2">
                                            <Label className="text-xs">Nombre del Servicio *</Label>
                                            <Input
                                                placeholder="Ej. Tendido de Fibra Óptica y Reconexión"
                                                value={data.name}
                                                onChange={(e) => setData('name', e.target.value)}
                                                required
                                            />
                                            {errors.name && <p className="text-xs text-red-500">{errors.name}</p>}
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                        <div className="space-y-1.5">
                                            <Label className="text-xs">Categoría</Label>
                                            <Input
                                                list="service-categories-list"
                                                value={data.category}
                                                onChange={(e) => setData('category', e.target.value)}
                                                placeholder="Instalación, Mantenimiento..."
                                            />
                                            <datalist id="service-categories-list">
                                                {SUGGESTED_CATEGORIES.map((c) => (
                                                    <option key={c} value={c} />
                                                ))}
                                            </datalist>
                                        </div>
                                        <div className="space-y-1.5">
                                            <Label className="text-xs">Unidad de Cobro *</Label>
                                            <Input
                                                list="service-units-list"
                                                value={data.default_unit}
                                                onChange={(e) => setData('default_unit', e.target.value)}
                                                required
                                            />
                                            <datalist id="service-units-list">
                                                {SUGGESTED_UNITS.map((u) => (
                                                    <option key={u} value={u} />
                                                ))}
                                            </datalist>
                                        </div>
                                        <div className="space-y-1.5">
                                            <Label className="text-xs">Precio Referencial (S/) *</Label>
                                            <Input
                                                type="number"
                                                step="0.01"
                                                min="0"
                                                value={data.reference_price}
                                                onChange={(e) => setData('reference_price', e.target.value)}
                                                required
                                            />
                                        </div>
                                    </div>

                                    <div className="space-y-1.5">
                                        <Label className="text-xs">Descripción Comercial</Label>
                                        <Textarea
                                            rows={2}
                                            placeholder="Descripción general del trabajo técnico ofrecido..."
                                            value={data.description}
                                            onChange={(e) => setData('description', e.target.value)}
                                        />
                                    </div>

                                    {/* Bloque Contable PCGE / SPOT */}
                                    <div className="rounded-lg border bg-muted/20 p-3.5 space-y-3">
                                        <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                            Configuración Contable y Tributaria (PCGE / SUNAT)
                                        </div>
                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                                            <div className="space-y-1.5">
                                                <Label className="text-xs">Cuenta Ingreso PCGE</Label>
                                                <Input
                                                    value={data.accounting_account_code}
                                                    onChange={(e) => setData('accounting_account_code', e.target.value)}
                                                    placeholder="70411"
                                                />
                                            </div>
                                            <div className="flex items-center gap-2 pb-2">
                                                <Checkbox
                                                    id="subject_to_detraction"
                                                    checked={data.subject_to_detraction}
                                                    onCheckedChange={(checked) => setData('subject_to_detraction', Boolean(checked))}
                                                />
                                                <Label htmlFor="subject_to_detraction" className="text-xs cursor-pointer">
                                                    Sujeto a Detracción SPOT (&gt; S/ 700)
                                                </Label>
                                            </div>
                                            <div className="space-y-1.5">
                                                <Label className="text-xs">Tasa Detracción (%)</Label>
                                                <Input
                                                    type="number"
                                                    step="0.5"
                                                    min="0"
                                                    max="100"
                                                    disabled={!data.subject_to_detraction}
                                                    value={data.detraction_rate}
                                                    onChange={(e) => setData('detraction_rate', e.target.value)}
                                                />
                                            </div>
                                        </div>
                                    </div>
                                </TabsContent>

                                {/* TAB 2: ACTIVIDADES */}
                                <TabsContent value="activities" className="space-y-3 pt-3">
                                    <div className="flex items-center justify-between">
                                        <p className="text-xs text-muted-foreground">
                                            Lista ordenada de actividades incluidas dentro del precio global del servicio.
                                        </p>
                                        <Button type="button" size="sm" variant="outline" onClick={addActivity} className="gap-1.5 text-xs">
                                            <Plus className="h-3.5 w-3.5" /> Añadir Actividad
                                        </Button>
                                    </div>
                                    {data.default_activities.length === 0 ? (
                                        <div className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
                                            Sin actividades predeterminadas. Agrega los pasos técnicos que comprende este servicio.
                                        </div>
                                    ) : (
                                        <div className="space-y-2">
                                            {data.default_activities.map((act, idx) => (
                                                <div key={idx} className="flex items-center gap-2">
                                                    <span className="text-xs font-mono text-muted-foreground w-6 text-center">
                                                        {idx + 1}.
                                                    </span>
                                                    <Input
                                                        className="flex-1 text-xs h-9"
                                                        placeholder="Ej. Identificación de nodos y tendido por ductería"
                                                        value={act.text}
                                                        onChange={(e) => {
                                                            const next = [...data.default_activities];
                                                            next[idx] = { ...next[idx], text: e.target.value };
                                                            setData('default_activities', next);
                                                        }}
                                                    />
                                                    <Button type="button" size="icon" variant="ghost" className="h-8 w-8" onClick={() => moveActivity(idx, -1)}>
                                                        <ArrowUp className="h-3.5 w-3.5" />
                                                    </Button>
                                                    <Button type="button" size="icon" variant="ghost" className="h-8 w-8" onClick={() => moveActivity(idx, 1)}>
                                                        <ArrowDown className="h-3.5 w-3.5" />
                                                    </Button>
                                                    <Button
                                                        type="button"
                                                        size="icon"
                                                        variant="ghost"
                                                        className="h-8 w-8 text-red-500"
                                                        onClick={() =>
                                                            setData(
                                                                'default_activities',
                                                                data.default_activities.filter((_, i) => i !== idx),
                                                            )
                                                        }
                                                    >
                                                        <Trash2 className="h-3.5 w-3.5" />
                                                    </Button>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </TabsContent>

                                {/* TAB 3: ESPECIFICACIONES Y ENTREGABLES */}
                                <TabsContent value="specs" className="space-y-4 pt-3">
                                    <div className="space-y-2">
                                        <div className="flex items-center justify-between">
                                            <Label className="text-xs font-semibold">Especificaciones Técnicas (Clave / Valor)</Label>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="outline"
                                                className="text-xs gap-1"
                                                onClick={() => setData('default_specifications', [...data.default_specifications, { key: '', value: '' }])}
                                            >
                                                <Plus className="h-3.5 w-3.5" /> Agregar Especificación
                                            </Button>
                                        </div>
                                        {data.default_specifications.map((spec, idx) => (
                                            <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                                                <Input
                                                    className="col-span-5 text-xs h-8"
                                                    placeholder="Ej. Tipo de fibra"
                                                    value={spec.key}
                                                    onChange={(e) => {
                                                        const next = [...data.default_specifications];
                                                        next[idx] = { ...next[idx], key: e.target.value };
                                                        setData('default_specifications', next);
                                                    }}
                                                />
                                                <Input
                                                    className="col-span-6 text-xs h-8"
                                                    placeholder="Ej. OM4 Multimodo 12 hilos"
                                                    value={spec.value}
                                                    onChange={(e) => {
                                                        const next = [...data.default_specifications];
                                                        next[idx] = { ...next[idx], value: e.target.value };
                                                        setData('default_specifications', next);
                                                    }}
                                                />
                                                <Button
                                                    type="button"
                                                    size="icon"
                                                    variant="ghost"
                                                    className="col-span-1 h-8 w-8 text-red-500"
                                                    onClick={() =>
                                                        setData(
                                                            'default_specifications',
                                                            data.default_specifications.filter((_, i) => i !== idx),
                                                        )
                                                    }
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </Button>
                                            </div>
                                        ))}
                                    </div>

                                    <div className="space-y-2 border-t pt-3">
                                        <div className="flex items-center justify-between">
                                            <Label className="text-xs font-semibold flex items-center gap-1.5">
                                                <FileCheck2 className="h-3.5 w-3.5 text-primary" /> Entregables al Cliente
                                            </Label>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="outline"
                                                className="text-xs gap-1"
                                                onClick={() => setData('default_deliverables', [...data.default_deliverables, ''])}
                                            >
                                                <Plus className="h-3.5 w-3.5" /> Agregar Entregable
                                            </Button>
                                        </div>
                                        {data.default_deliverables.map((deliv, idx) => (
                                            <div key={idx} className="flex items-center gap-2">
                                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                                                <Input
                                                    className="flex-1 text-xs h-8"
                                                    placeholder="Ej. Informe de certificación y registro fotográfico"
                                                    value={deliv}
                                                    onChange={(e) => {
                                                        const next = [...data.default_deliverables];
                                                        next[idx] = e.target.value;
                                                        setData('default_deliverables', next);
                                                    }}
                                                />
                                                <Button
                                                    type="button"
                                                    size="icon"
                                                    variant="ghost"
                                                    className="h-8 w-8 text-red-500"
                                                    onClick={() =>
                                                        setData(
                                                            'default_deliverables',
                                                            data.default_deliverables.filter((_, i) => i !== idx),
                                                        )
                                                    }
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </Button>
                                            </div>
                                        ))}
                                    </div>
                                </TabsContent>

                                {/* TAB 4: COSTOS INTERNOS Y CONDICIONES */}
                                <TabsContent value="costs" className="space-y-4 pt-3">
                                    <div className="rounded-lg border bg-muted/20 p-3.5 space-y-3">
                                        <div className="flex items-center justify-between">
                                            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                                Desglose de Costo Interno (Confidencial — No aparece en PDF)
                                            </span>
                                            <Badge variant="outline" className="font-mono text-xs">
                                                Total Costo: S/ {Number(data.estimated_unit_cost || 0).toFixed(2)}
                                            </Badge>
                                        </div>
                                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                            <div className="space-y-1">
                                                <Label className="text-xs">Mano de obra</Label>
                                                <Input
                                                    type="number"
                                                    step="0.01"
                                                    min="0"
                                                    value={data.default_cost_breakdown.labor || ''}
                                                    onChange={(e) => updateBreakdown('labor', e.target.value)}
                                                />
                                            </div>
                                            <div className="space-y-1">
                                                <Label className="text-xs">Transporte / Viáticos</Label>
                                                <Input
                                                    type="number"
                                                    step="0.01"
                                                    min="0"
                                                    value={data.default_cost_breakdown.transport || ''}
                                                    onChange={(e) => updateBreakdown('transport', e.target.value)}
                                                />
                                            </div>
                                            <div className="space-y-1">
                                                <Label className="text-xs">Consumibles</Label>
                                                <Input
                                                    type="number"
                                                    step="0.01"
                                                    min="0"
                                                    value={data.default_cost_breakdown.consumables || ''}
                                                    onChange={(e) => updateBreakdown('consumables', e.target.value)}
                                                />
                                            </div>
                                            <div className="space-y-1">
                                                <Label className="text-xs">Otros gastos</Label>
                                                <Input
                                                    type="number"
                                                    step="0.01"
                                                    min="0"
                                                    value={data.default_cost_breakdown.others || ''}
                                                    onChange={(e) => updateBreakdown('others', e.target.value)}
                                                />
                                            </div>
                                        </div>
                                    </div>

                                    <div className="space-y-1.5">
                                        <Label className="text-xs">Condiciones Particulares Predeterminadas</Label>
                                        <Textarea
                                            rows={3}
                                            placeholder="Ej. Requiere acceso a ducterías y bandejas existentes, horario diurno..."
                                            value={data.default_conditions}
                                            onChange={(e) => setData('default_conditions', e.target.value)}
                                        />
                                    </div>
                                </TabsContent>
                            </Tabs>

                            <DialogFooter className="pt-3 border-t gap-2">
                                <Button type="button" variant="outline" onClick={() => setIsOpen(false)}>
                                    Cancelar
                                </Button>
                                <Button type="submit" disabled={processing}>
                                    {processing && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                                    {editingId ? 'Actualizar Servicio' : 'Guardar Servicio'}
                                </Button>
                            </DialogFooter>
                        </form>
                    </DialogContent>
                </Dialog>
            </div>

            <ConfirmDialog {...dialogProps} />
        </>
    );
}

ServiceCatalogIndex.layout = (page: any) => <AppLayout breadcrumbs={breadcrumbs}>{page}</AppLayout>;
