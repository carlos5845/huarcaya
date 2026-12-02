import { Head, Link, useForm } from '@inertiajs/react';
import {
    AlertTriangle,
    ArrowLeft,
    Box,
    Calculator,
    Check,
    ChevronDown,
    ChevronUp,
    Layers,
    Loader2,
    PackagePlus,
    Plus,
    Save,
    Search,
    ShieldAlert,
    Sparkles,
    Trash2,
    TrendingUp,
    UserPlus,
    Wrench,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import QuickCustomerDialog from '@/components/quick-customer-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import AppLayout from '@/layouts/app-layout';
import { getLastConnectivityStatus, searchLocalProducts } from '@/services/sync-service';

type ItemType = 'PRODUCT' | 'SUPPLY' | 'SERVICE' | 'CUSTOM';

interface Customer {
    id: number;
    legal_name: string;
    document_type: string;
    document_number: string;
    phone?: string | null;
    email?: string | null;
    address?: string | null;
}

interface Branch {
    id: number;
    name: string;
}

interface ServiceCatalogTemplate {
    id: number;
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
    default_cost_breakdown?: { labor?: number; transport?: number; consumables?: number; others?: number } | null;
    default_activities?: Array<{ order: number; text: string; notes?: string | null }> | null;
    default_specifications?: Array<{ key: string; value: string }> | null;
    default_deliverables?: string[] | null;
    default_conditions?: string | null;
}

interface ProductSearchItem {
    id: number;
    name: string;
    primary_reference?: string | null;
    internal_code?: string | null;
    unit_price?: number;
    suggested_price?: number;
    cost_price?: number;
    current_stock?: number;
    available_quantity?: number;
    unit?: { code: string; name?: string };
    brand?: { name: string } | null;
}

interface QuotationLineState {
    local_key: string;
    item_type: ItemType;
    product_id: number | null;
    service_catalog_id: number | null;
    save_to_catalog: boolean;
    service_category: string;
    reference: string;
    title: string;
    description: string;
    unit_code: string;
    current_stock: number;
    quantity: number | string;
    unit_price: number | string;
    unit_cost_base: number | string;
    discount_amount: number | string;
    accounting_account_code: string;
    subject_to_detraction: boolean;
    detraction_rate: number;
    delivery_time_line: string;
    notes: string;
    particular_conditions: string;
    cost_breakdown: { labor: number; transport: number; consumables: number; others: number };
    technical_activities: Array<{ order: number; text: string; notes?: string | null }>;
    technical_specifications: Array<{ key: string; value: string }>;
    technical_deliverables: string[];
    supply_components: Array<{ product_id?: number | null; text: string; qty: number; unit: string }>;
    expanded?: boolean;
}

interface Props {
    quotation?: any;
    branches: Branch[];
    default_branch_id?: number;
    tentative_number: string;
    exchange_rate: number;
    customers: Customer[];
    service_catalogs?: ServiceCatalogTemplate[];
}

const SPOT_THRESHOLD_PEN = 700;

export default function QuotationsCreate({
    quotation,
    branches,
    default_branch_id,
    tentative_number,
    exchange_rate,
    customers,
    service_catalogs = [],
}: Props) {
    const isEdit = Boolean(quotation?.id);

    const [customerList, setCustomerList] = useState<Customer[]>(customers || []);
    const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false);

    // Buscador de productos
    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState<ProductSearchItem[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const [isSearchOpen, setIsSearchOpen] = useState(false);
    const searchContainerRef = useRef<HTMLDivElement>(null);

    // Selector rápido de catálogo de servicios
    const [selectedCatalogId, setSelectedCatalogId] = useState<string>('');

    const initialLines: QuotationLineState[] = useMemo(() => {
        if (!quotation?.lines || !Array.isArray(quotation.lines)) return [];
        return quotation.lines.map((l: any, idx: number) => ({
            local_key: `existing-${l.id || idx}`,
            item_type: (l.item_type || 'PRODUCT') as ItemType,
            product_id: l.product_id ?? null,
            service_catalog_id: l.service_catalog_id ?? null,
            save_to_catalog: false,
            service_category: 'General',
            reference: l.product_reference_snapshot || '-',
            title: l.product_name_snapshot || '',
            description: l.description || '',
            unit_code: l.unit_code_snapshot || 'NIU',
            current_stock: Number(l.current_stock_snapshot ?? 0),
            quantity: Number(l.quantity ?? 1),
            unit_price: Number(l.unit_price ?? 0),
            unit_cost_base: Number(l.unit_cost_base ?? 0),
            discount_amount: Number(l.discount_amount ?? 0),
            accounting_account_code: l.accounting_account_code || (l.item_type === 'SERVICE' || l.item_type === 'CUSTOM' ? '70411' : '70111'),
            subject_to_detraction: l.item_type === 'SERVICE' || l.item_type === 'CUSTOM',
            detraction_rate: Number(quotation.detraction_rate ?? 12),
            delivery_time_line: l.delivery_time_line || '',
            notes: l.notes || '',
            particular_conditions: l.particular_conditions || '',
            cost_breakdown: {
                labor: Number(l.cost_breakdown?.labor ?? 0),
                transport: Number(l.cost_breakdown?.transport ?? 0),
                consumables: Number(l.cost_breakdown?.consumables ?? 0),
                others: Number(l.cost_breakdown?.others ?? 0),
            },
            technical_activities: Array.isArray(l.technical_activities) ? l.technical_activities : [],
            technical_specifications: Array.isArray(l.technical_specifications) ? l.technical_specifications : [],
            technical_deliverables: Array.isArray(l.technical_deliverables) ? l.technical_deliverables : [],
            supply_components: Array.isArray(l.supply_components) ? l.supply_components : [],
            expanded: l.item_type !== 'PRODUCT',
        }));
    }, [quotation]);

    const { data, setData, post, put, processing, errors } = useForm({
        branch_id: String(quotation?.branch_id ?? default_branch_id ?? branches[0]?.id ?? ''),
        customer_id: String(quotation?.customer_id ?? ''),
        operation_date: quotation?.operation_date
            ? String(quotation.operation_date).slice(0, 10)
            : new Date().toISOString().slice(0, 10),
        validity_days: quotation?.validity_days ?? 15,
        currency_code: quotation?.currency_code ?? 'PEN',
        exchange_rate: quotation?.exchange_rate ?? exchange_rate ?? 3.8,
        tax_mode: quotation?.tax_mode ?? 'INCLUDED',
        group_by_item_type: quotation?.group_by_item_type ?? true,
        subject_to_detraction: quotation?.subject_to_detraction ?? null as boolean | null,
        detraction_rate: quotation?.detraction_rate ?? 12,
        payment_terms: quotation?.payment_terms ?? 'Contado',
        delivery_time: quotation?.delivery_time ?? 'Entrega inmediata',
        warranty: quotation?.warranty ?? '',
        exclusions: quotation?.exclusions ?? '',
        notes: quotation?.notes ?? '',
        lines: initialLines,
    });

    const currencySymbol = data.currency_code === 'USD' ? '$' : 'S/';

    useEffect(() => {
        function handleClickOutside(event: MouseEvent) {
            if (searchContainerRef.current && !searchContainerRef.current.contains(event.target as Node)) {
                setIsSearchOpen(false);
            }
        }
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    // Búsqueda de productos (online + fallback offline Dexie)
    useEffect(() => {
        const q = searchQuery.trim();
        if (q.length < 2) {
            setSearchResults([]);
            return;
        }
        const timer = setTimeout(async () => {
            setIsSearching(true);
            try {
                if (getLastConnectivityStatus() && navigator.onLine) {
                    const res = await fetch(`/api/products/search?q=${encodeURIComponent(q)}&branch_id=${data.branch_id}`, {
                        headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
                    });
                    if (res.ok) {
                        const json = await res.json();
                        setSearchResults(Array.isArray(json) ? json : json.data || []);
                        setIsSearchOpen(true);
                        return;
                    }
                }
                const local = await searchLocalProducts(q);
                setSearchResults(
                    local.map((p) => ({
                        id: p.id,
                        name: p.name,
                        primary_reference: p.primary_reference,
                        internal_code: p.barcode,
                        unit_price: p.sale_price,
                        cost_price: p.cost_price,
                        current_stock: p.local_stock,
                        unit: { code: p.unit_code },
                        brand: p.brand_name ? { name: p.brand_name } : null,
                    })),
                );
                setIsSearchOpen(true);
            } catch {
                const local = await searchLocalProducts(q);
                setSearchResults(
                    local.map((p) => ({
                        id: p.id,
                        name: p.name,
                        primary_reference: p.primary_reference,
                        internal_code: p.barcode,
                        unit_price: p.sale_price,
                        cost_price: p.cost_price,
                        current_stock: p.local_stock,
                        unit: { code: p.unit_code },
                    })),
                );
                setIsSearchOpen(true);
            } finally {
                setIsSearching(false);
            }
        }, 250);
        return () => clearTimeout(timer);
    }, [searchQuery, data.branch_id]);

    const addProductLine = (prod: ProductSearchItem) => {
        const stock = Number(prod.available_quantity ?? prod.current_stock ?? 0);
        const price = Number(prod.unit_price ?? prod.suggested_price ?? 0);
        const newLine: QuotationLineState = {
            local_key: `prod-${Date.now()}-${Math.random()}`,
            item_type: 'PRODUCT',
            product_id: prod.id,
            service_catalog_id: null,
            save_to_catalog: false,
            service_category: '',
            reference: prod.primary_reference || prod.internal_code || '-',
            title: prod.name,
            description: '',
            unit_code: prod.unit?.code || 'NIU',
            current_stock: stock,
            quantity: 1,
            unit_price: price,
            unit_cost_base: Number(prod.cost_price ?? 0),
            discount_amount: 0,
            accounting_account_code: '70111',
            subject_to_detraction: false,
            detraction_rate: 0,
            delivery_time_line: stock <= 0 ? '3 a 5 días hábiles' : 'Inmediata',
            notes: '',
            particular_conditions: '',
            cost_breakdown: { labor: 0, transport: 0, consumables: 0, others: 0 },
            technical_activities: [],
            technical_specifications: [],
            technical_deliverables: [],
            supply_components: [],
            expanded: false,
        };
        setData('lines', [...data.lines, newLine]);
        setSearchQuery('');
        setIsSearchOpen(false);
    };

    const addGroupedSupplyLine = () => {
        const newLine: QuotationLineState = {
            local_key: `sup-${Date.now()}`,
            item_type: 'SUPPLY',
            product_id: null,
            service_catalog_id: null,
            save_to_catalog: false,
            service_category: '',
            reference: 'SUM',
            title: 'Suministro de materiales para instalación',
            description: '',
            unit_code: 'Global',
            current_stock: 0,
            quantity: 1,
            unit_price: 0,
            unit_cost_base: 0,
            discount_amount: 0,
            accounting_account_code: '70111',
            subject_to_detraction: false,
            detraction_rate: 0,
            delivery_time_line: 'Inmediata',
            notes: '',
            particular_conditions: '',
            cost_breakdown: { labor: 0, transport: 0, consumables: 0, others: 0 },
            technical_activities: [],
            technical_specifications: [],
            technical_deliverables: [],
            supply_components: [{ product_id: null, text: '', qty: 1, unit: 'UND' }],
            expanded: true,
        };
        setData('lines', [...data.lines, newLine]);
    };

    const addServiceFromCatalog = (catalogId: string) => {
        const tpl = service_catalogs.find((s) => String(s.id) === catalogId);
        if (!tpl) return;
        const newLine: QuotationLineState = {
            local_key: `srv-${Date.now()}`,
            item_type: 'SERVICE',
            product_id: null,
            service_catalog_id: tpl.id,
            save_to_catalog: false,
            service_category: tpl.category || 'General',
            reference: tpl.code,
            title: tpl.name,
            description: tpl.description || '',
            unit_code: tpl.default_unit || 'Servicio',
            current_stock: 0,
            quantity: 1,
            unit_price: Number(tpl.reference_price ?? 0),
            unit_cost_base: Number(tpl.estimated_unit_cost ?? 0),
            discount_amount: 0,
            accounting_account_code: tpl.accounting_account_code || '70411',
            subject_to_detraction: Boolean(tpl.subject_to_detraction),
            detraction_rate: Number(tpl.detraction_rate ?? 12),
            delivery_time_line: '',
            notes: '',
            particular_conditions: tpl.default_conditions || '',
            cost_breakdown: {
                labor: Number(tpl.default_cost_breakdown?.labor ?? 0),
                transport: Number(tpl.default_cost_breakdown?.transport ?? 0),
                consumables: Number(tpl.default_cost_breakdown?.consumables ?? 0),
                others: Number(tpl.default_cost_breakdown?.others ?? 0),
            },
            technical_activities: Array.isArray(tpl.default_activities) ? tpl.default_activities.map((a, i) => ({ ...a, order: i + 1 })) : [],
            technical_specifications: Array.isArray(tpl.default_specifications) ? tpl.default_specifications.map((s) => ({ ...s })) : [],
            technical_deliverables: Array.isArray(tpl.default_deliverables) ? [...tpl.default_deliverables] : [],
            supply_components: [],
            expanded: true,
        };
        setData('lines', [...data.lines, newLine]);
        setSelectedCatalogId('');
        toast.success(`Plantilla "${tpl.name}" clonada en la cotización`);
    };

    const addCustomServiceLine = () => {
        const newLine: QuotationLineState = {
            local_key: `cust-${Date.now()}`,
            item_type: 'CUSTOM',
            product_id: null,
            service_catalog_id: null,
            save_to_catalog: false,
            service_category: 'Instalación',
            reference: 'CUSTOM',
            title: '',
            description: '',
            unit_code: 'Servicio',
            current_stock: 0,
            quantity: 1,
            unit_price: 0,
            unit_cost_base: 0,
            discount_amount: 0,
            accounting_account_code: '70411',
            subject_to_detraction: true,
            detraction_rate: 12,
            delivery_time_line: '',
            notes: '',
            particular_conditions: '',
            cost_breakdown: { labor: 0, transport: 0, consumables: 0, others: 0 },
            technical_activities: [{ order: 1, text: '' }],
            technical_specifications: [],
            technical_deliverables: [],
            supply_components: [],
            expanded: true,
        };
        setData('lines', [...data.lines, newLine]);
    };

    const updateLine = (idx: number, patch: Partial<QuotationLineState>) => {
        const next = [...data.lines];
        next[idx] = { ...next[idx], ...patch };
        setData('lines', next);
    };

    const removeLine = (idx: number) => {
        setData(
            'lines',
            data.lines.filter((_, i) => i !== idx),
        );
    };

    // Cálculos financieros + SPOT + Rentabilidad real sin IGV
    const summary = useMemo(() => {
        let suppliesSub = 0;
        let servicesSub = 0;
        let discountTotal = 0;
        let taxTotal = 0;
        let grandTotal = 0;
        let costTotal = 0;
        let hasDetractionService = false;
        let maxRate = 12;

        for (const l of data.lines) {
            const qty = Number(l.quantity) || 0;
            const price = Number(l.unit_price) || 0;
            const disc = Number(l.discount_amount) || 0;
            const unitCost = Number(l.unit_cost_base) || 0;

            const gross = Number((qty * price).toFixed(2));
            let lineTotal = Math.max(0, gross - disc);
            let base = lineTotal;
            let tax = 0;

            if (data.tax_mode === 'INCLUDED') {
                base = Number((lineTotal / 1.18).toFixed(2));
                tax = Number((lineTotal - base).toFixed(2));
            } else if (data.tax_mode === 'PLUS_TAX') {
                base = lineTotal;
                tax = Number((lineTotal * 0.18).toFixed(2));
                lineTotal = Number((lineTotal + tax).toFixed(2));
            }

            if (l.item_type === 'SERVICE' || l.item_type === 'CUSTOM') {
                servicesSub += base;
                if (l.subject_to_detraction) {
                    hasDetractionService = true;
                    maxRate = Math.max(maxRate, Number(l.detraction_rate || 12));
                }
            } else {
                suppliesSub += base;
            }

            discountTotal += disc;
            taxTotal += tax;
            grandTotal += lineTotal;
            costTotal += Number((qty * unitCost).toFixed(2));
        }

        const subtotalBase = Number((suppliesSub + servicesSub).toFixed(2));
        const totalRounded = Number(grandTotal.toFixed(2));
        const rateFx = data.currency_code === 'USD' ? Number(data.exchange_rate) || 1 : 1;
        const equivalentPen = Number((totalRounded * rateFx).toFixed(2));

        const autoSpot = hasDetractionService && equivalentPen > SPOT_THRESHOLD_PEN;
        const spotActive = data.subject_to_detraction !== null ? Boolean(data.subject_to_detraction) : autoSpot;
        const spotRate = Number(data.detraction_rate || maxRate || 12);
        const spotAmount = spotActive ? Number(((totalRounded * spotRate) / 100).toFixed(2)) : 0;

        // Margen real SIEMPRE sobre Base Imponible (sin IGV)
        const grossMargin = Number((subtotalBase - costTotal).toFixed(2));
        const marginPercent = subtotalBase > 0 ? Number(((grossMargin / subtotalBase) * 100).toFixed(1)) : 0;

        return {
            suppliesSub: Number(suppliesSub.toFixed(2)),
            servicesSub: Number(servicesSub.toFixed(2)),
            subtotalBase,
            discountTotal: Number(discountTotal.toFixed(2)),
            taxTotal: Number(taxTotal.toFixed(2)),
            grandTotal: totalRounded,
            equivalentPen,
            costTotal: Number(costTotal.toFixed(2)),
            grossMargin,
            marginPercent,
            autoSpot,
            spotActive,
            spotRate,
            spotAmount,
        };
    }, [data.lines, data.tax_mode, data.currency_code, data.exchange_rate, data.subject_to_detraction, data.detraction_rate]);

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!data.customer_id) {
            toast.error('Selecciona un cliente para emitir la cotización');
            return;
        }
        if (data.lines.length === 0) {
            toast.error('Agrega al menos un producto, suministro o servicio');
            return;
        }
        const invalidTitle = data.lines.find((l) => !l.title.trim());
        if (invalidTitle) {
            toast.error('Todas las líneas deben tener un nombre o descripción comercial');
            return;
        }

        if (isEdit) {
            put(`/quotations/${quotation.id}`, {
                onError: () => toast.error('Error al actualizar la cotización. Revisa los campos.'),
            });
        } else {
            post('/quotations', {
                onError: () => toast.error('Error al guardar la cotización. Revisa los campos.'),
            });
        }
    };

    const itemTypeBadge = (type: ItemType) => {
        if (type === 'PRODUCT') return <Badge variant="secondary" className="text-[10px]">Producto · 701</Badge>;
        if (type === 'SUPPLY') return <Badge className="text-[10px] bg-indigo-600 text-white">Suministro · 701</Badge>;
        if (type === 'SERVICE') return <Badge className="text-[10px] bg-sky-600 text-white">Servicio · 704</Badge>;
        return <Badge className="text-[10px] bg-purple-600 text-white">Al Vuelo · 704</Badge>;
    };

    return (
        <>
            <Head title={isEdit ? `Editar ${quotation.quotation_number}` : 'Nueva Cotización Híbrida'} />

            <form onSubmit={handleSubmit} className="flex flex-1 flex-col gap-5 p-4 lg:p-6 max-w-7xl mx-auto w-full">
                {/* Encabezado */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b pb-4">
                    <div className="flex items-center gap-3">
                        <Button type="button" variant="ghost" size="icon" asChild>
                            <Link href={isEdit ? `/quotations/${quotation.id}` : '/quotations'}>
                                <ArrowLeft className="h-5 w-5" />
                            </Link>
                        </Button>
                        <div>
                            <div className="flex items-center gap-2">
                                <h1 className="text-xl font-bold flex items-center gap-2">
                                    <Calculator className="h-5 w-5 text-primary" />
                                    {isEdit ? `Editar Cotización ${quotation.quotation_number}` : 'Nueva Cotización Híbrida'}
                                </h1>
                                <Badge variant="outline" className="font-mono text-xs">
                                    {tentative_number}
                                </Badge>
                            </div>
                            <p className="text-xs text-muted-foreground mt-0.5">
                                Combina productos de almacén, suministros agrupados y servicios técnicos con actividades, entregables y control SPOT.
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        <Button type="button" variant="outline" asChild>
                            <Link href={isEdit ? `/quotations/${quotation.id}` : '/quotations'}>Cancelar</Link>
                        </Button>
                        <Button type="submit" disabled={processing} className="gap-2 font-semibold">
                            {processing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                            {isEdit ? 'Guardar Cambios' : 'Emitir Cotización'}
                        </Button>
                    </div>
                </div>

                {/* Bloque 1: Datos Generales */}
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="text-sm font-semibold">1. Información General y Tributaria</CardTitle>
                    </CardHeader>
                    <CardContent className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                        <div className="space-y-1">
                            <Label className="text-xs">Sucursal *</Label>
                            <Select value={data.branch_id} onValueChange={(v) => setData('branch_id', v)}>
                                <SelectTrigger className="h-9 text-xs">
                                    <SelectValue placeholder="Sucursal..." />
                                </SelectTrigger>
                                <SelectContent>
                                    {branches.map((b) => (
                                        <SelectItem key={b.id} value={String(b.id)}>
                                            {b.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>

                        <div className="space-y-1 lg:col-span-2">
                            <div className="flex items-center justify-between">
                                <Label className="text-xs">Cliente *</Label>
                                <button
                                    type="button"
                                    onClick={() => setIsCustomerModalOpen(true)}
                                    className="text-[11px] text-primary hover:underline flex items-center gap-1"
                                >
                                    <UserPlus className="h-3 w-3" /> Nuevo
                                </button>
                            </div>
                            <Select value={data.customer_id} onValueChange={(v) => setData('customer_id', v)}>
                                <SelectTrigger className="h-9 text-xs">
                                    <SelectValue placeholder="Seleccionar cliente..." />
                                </SelectTrigger>
                                <SelectContent>
                                    {customerList.map((c) => (
                                        <SelectItem key={c.id} value={String(c.id)}>
                                            {c.document_number} — {c.legal_name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            {errors.customer_id && <p className="text-xs text-red-500">{errors.customer_id}</p>}
                        </div>

                        <div className="space-y-1">
                            <Label className="text-xs">Fecha Emisión *</Label>
                            <Input
                                type="date"
                                className="h-9 text-xs"
                                value={data.operation_date}
                                onChange={(e) => setData('operation_date', e.target.value)}
                            />
                        </div>

                        <div className="space-y-1">
                            <Label className="text-xs">Vigencia (días)</Label>
                            <Input
                                type="number"
                                min={1}
                                max={180}
                                className="h-9 text-xs"
                                value={data.validity_days}
                                onChange={(e) => setData('validity_days', Number(e.target.value))}
                            />
                        </div>

                        <div className="space-y-1">
                            <Label className="text-xs">Régimen IGV</Label>
                            <Select value={data.tax_mode} onValueChange={(v) => setData('tax_mode', v)}>
                                <SelectTrigger className="h-9 text-xs">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="INCLUDED">Precios incluyen IGV</SelectItem>
                                    <SelectItem value="PLUS_TAX">Más 18% IGV</SelectItem>
                                    <SelectItem value="EXEMPT">Exonerado IGV</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>

                        <div className="space-y-1">
                            <Label className="text-xs">Moneda</Label>
                            <Select value={data.currency_code} onValueChange={(v) => setData('currency_code', v)}>
                                <SelectTrigger className="h-9 text-xs">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="PEN">Soles (S/)</SelectItem>
                                    <SelectItem value="USD">Dólares ($)</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>

                        {data.currency_code === 'USD' && (
                            <div className="space-y-1">
                                <Label className="text-xs">Tipo de Cambio</Label>
                                <Input
                                    type="number"
                                    step="0.001"
                                    min="0.01"
                                    className="h-9 text-xs"
                                    value={data.exchange_rate}
                                    onChange={(e) => setData('exchange_rate', Number(e.target.value))}
                                />
                            </div>
                        )}

                        <div className="flex items-center gap-2 lg:col-span-2 pt-4">
                            <Checkbox
                                id="group_by_item_type"
                                checked={Boolean(data.group_by_item_type)}
                                onCheckedChange={(c) => setData('group_by_item_type', Boolean(c))}
                            />
                            <Label htmlFor="group_by_item_type" className="text-xs cursor-pointer">
                                Agrupar automáticamente por secciones en PDF A4 (Suministros / Servicios)
                            </Label>
                        </div>
                    </CardContent>
                </Card>

                {/* Bloque 2: Barra para Insertar Conceptos (Producto / Suministro / Servicio Catálogo / Servicio Al Vuelo) */}
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="text-sm font-semibold flex items-center gap-2">
                            <Layers className="h-4 w-4 text-primary" />
                            2. Conceptos Cotizados ({data.lines.length})
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-center bg-muted/25 p-3 rounded-lg border">
                            {/* Buscador de Producto */}
                            <div className="relative lg:col-span-5" ref={searchContainerRef}>
                                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                                <Input
                                    placeholder="Buscar producto / repuesto del inventario..."
                                    className="pl-8 h-9 text-xs"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    onFocus={() => searchResults.length > 0 && setIsSearchOpen(true)}
                                />
                                {isSearching && <Loader2 className="absolute right-2.5 top-2.5 h-4 w-4 animate-spin text-muted-foreground" />}
                                {isSearchOpen && searchResults.length > 0 && (
                                    <div className="absolute z-50 mt-1 w-full rounded-lg border bg-popover shadow-lg max-h-60 overflow-y-auto">
                                        {searchResults.map((p) => (
                                            <button
                                                key={p.id}
                                                type="button"
                                                onClick={() => addProductLine(p)}
                                                className="w-full px-3 py-2 text-left text-xs hover:bg-muted flex items-center justify-between border-b last:border-b-0"
                                            >
                                                <div>
                                                    <div className="font-semibold text-foreground">{p.name}</div>
                                                    <div className="text-[10px] text-muted-foreground">
                                                        Ref: {p.primary_reference || p.internal_code || '-'} · Stock:{' '}
                                                        {Number(p.available_quantity ?? p.current_stock ?? 0)}
                                                    </div>
                                                </div>
                                                <span className="font-mono font-semibold text-primary">
                                                    S/ {Number(p.unit_price ?? p.suggested_price ?? 0).toFixed(2)}
                                                </span>
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Selector de Catálogo de Servicios */}
                            <div className="lg:col-span-3">
                                <Select
                                    value={selectedCatalogId}
                                    onValueChange={(val) => {
                                        setSelectedCatalogId(val);
                                        addServiceFromCatalog(val);
                                    }}
                                >
                                    <SelectTrigger className="h-9 text-xs border-sky-500/40">
                                        <div className="flex items-center gap-1.5 truncate">
                                            <Wrench className="h-3.5 w-3.5 text-sky-500 shrink-0" />
                                            <SelectValue placeholder="+ Servicio del Catálogo..." />
                                        </div>
                                    </SelectTrigger>
                                    <SelectContent>
                                        {service_catalogs.length === 0 ? (
                                            <div className="p-2 text-xs text-muted-foreground">Sin plantillas aún</div>
                                        ) : (
                                            service_catalogs.map((s) => (
                                                <SelectItem key={s.id} value={String(s.id)}>
                                                    {s.code} — {s.name} ({s.default_unit})
                                                </SelectItem>
                                            ))
                                        )}
                                    </SelectContent>
                                </Select>
                            </div>

                            {/* Botón Suministro Agrupado */}
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="lg:col-span-2 h-9 text-xs gap-1.5 border-indigo-500/40 text-indigo-600 dark:text-indigo-400"
                                onClick={addGroupedSupplyLine}
                            >
                                <PackagePlus className="h-3.5 w-3.5" /> + Suministro
                            </Button>

                            {/* Botón Servicio Al Vuelo (CUSTOM) */}
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="lg:col-span-2 h-9 text-xs gap-1.5 border-purple-500/40 text-purple-600 dark:text-purple-400"
                                onClick={addCustomServiceLine}
                            >
                                <Sparkles className="h-3.5 w-3.5" /> + Servicio Nuevo
                            </Button>
                        </div>

                        {/* Lista de Líneas */}
                        {data.lines.length === 0 ? (
                            <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
                                Agrega productos del catálogo, suministros agrupados o servicios técnicos para armar tu propuesta comercial.
                            </div>
                        ) : (
                            <div className="space-y-3">
                                {data.lines.map((line, idx) => {
                                    const qty = Number(line.quantity) || 0;
                                    const price = Number(line.unit_price) || 0;
                                    const disc = Number(line.discount_amount) || 0;
                                    const lineNet = Math.max(0, qty * price - disc);

                                    return (
                                        <div key={line.local_key} className="rounded-xl border bg-card p-3.5 space-y-3 shadow-2xs">
                                            {/* Fila económica principal */}
                                            <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-end">
                                                <div className="lg:col-span-5 space-y-1">
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-xs font-mono text-muted-foreground">#{idx + 1}</span>
                                                        {itemTypeBadge(line.item_type)}
                                                        {line.item_type === 'PRODUCT' && line.current_stock <= 0 && (
                                                            <Badge variant="outline" className="text-[10px] text-amber-600 border-amber-500/40">
                                                                Pedido Especial
                                                            </Badge>
                                                        )}
                                                    </div>
                                                    <Input
                                                        className="h-9 text-xs font-medium"
                                                        placeholder="Nombre o título del producto / suministro / servicio *"
                                                        value={line.title}
                                                        onChange={(e) => updateLine(idx, { title: e.target.value })}
                                                    />
                                                </div>

                                                <div className="lg:col-span-1 space-y-1">
                                                    <Label className="text-[10px]">Unidad</Label>
                                                    <Input
                                                        className="h-9 text-xs"
                                                        value={line.unit_code}
                                                        onChange={(e) => updateLine(idx, { unit_code: e.target.value })}
                                                    />
                                                </div>

                                                <div className="lg:col-span-1 space-y-1">
                                                    <Label className="text-[10px]">Cant.</Label>
                                                    <Input
                                                        type="number"
                                                        step="0.01"
                                                        min="0.01"
                                                        className="h-9 text-xs text-right font-mono"
                                                        value={line.quantity}
                                                        onChange={(e) => updateLine(idx, { quantity: e.target.value })}
                                                    />
                                                </div>

                                                <div className="lg:col-span-2 space-y-1">
                                                    <Label className="text-[10px]">P. Unit ({currencySymbol})</Label>
                                                    <Input
                                                        type="number"
                                                        step="0.01"
                                                        min="0"
                                                        className="h-9 text-xs text-right font-mono"
                                                        value={line.unit_price}
                                                        onChange={(e) => updateLine(idx, { unit_price: e.target.value })}
                                                    />
                                                </div>

                                                <div className="lg:col-span-1 space-y-1">
                                                    <Label className="text-[10px]">Desc.</Label>
                                                    <Input
                                                        type="number"
                                                        step="0.01"
                                                        min="0"
                                                        className="h-9 text-xs text-right font-mono"
                                                        value={line.discount_amount}
                                                        onChange={(e) => updateLine(idx, { discount_amount: e.target.value })}
                                                    />
                                                </div>

                                                <div className="lg:col-span-2 flex items-center justify-between gap-1 pb-0.5">
                                                    <div className="text-right flex-1">
                                                        <div className="text-[10px] text-muted-foreground">Importe</div>
                                                        <div className="font-mono text-sm font-bold text-foreground">
                                                            {currencySymbol} {lineNet.toFixed(2)}
                                                        </div>
                                                    </div>
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        className="h-8 w-8"
                                                        onClick={() => updateLine(idx, { expanded: !line.expanded })}
                                                        title="Detalle técnico y costos"
                                                    >
                                                        {line.expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                                                    </Button>
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        className="h-8 w-8 text-red-500"
                                                        onClick={() => removeLine(idx)}
                                                    >
                                                        <Trash2 className="h-4 w-4" />
                                                    </Button>
                                                </div>
                                            </div>

                                            {/* Panel Técnico / Costos Expandible */}
                                            {line.expanded && (
                                                <div className="border-t pt-3 space-y-3 bg-muted/15 rounded-lg p-3">
                                                    {/* Checkbox Guardar al vuelo si es CUSTOM */}
                                                    {line.item_type === 'CUSTOM' && !line.service_catalog_id && (
                                                        <div className="flex flex-wrap items-center gap-3 p-2.5 rounded-md bg-purple-500/10 border border-purple-500/25">
                                                            <div className="flex items-center gap-2">
                                                                <Checkbox
                                                                    id={`save-cat-${line.local_key}`}
                                                                    checked={line.save_to_catalog}
                                                                    onCheckedChange={(c) => updateLine(idx, { save_to_catalog: Boolean(c) })}
                                                                />
                                                                <Label htmlFor={`save-cat-${line.local_key}`} className="text-xs font-medium cursor-pointer">
                                                                    Guardar también en el Catálogo Maestro de Servicios (auto-genera código SER-XXX)
                                                                </Label>
                                                            </div>
                                                            {line.save_to_catalog && (
                                                                <Input
                                                                    className="h-7 w-44 text-xs"
                                                                    placeholder="Categoría (ej. Instalación)"
                                                                    value={line.service_category}
                                                                    onChange={(e) => updateLine(idx, { service_category: e.target.value })}
                                                                />
                                                            )}
                                                        </div>
                                                    )}

                                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                                                        <div className="md:col-span-2 space-y-1">
                                                            <Label className="text-[11px]">Descripción / Alcance General</Label>
                                                            <Input
                                                                className="h-8 text-xs"
                                                                placeholder="Detalle adicional que aparecerá debajo del título..."
                                                                value={line.description}
                                                                onChange={(e) => updateLine(idx, { description: e.target.value })}
                                                            />
                                                        </div>
                                                        <div className="grid grid-cols-2 gap-2">
                                                            <div className="space-y-1">
                                                                <Label className="text-[11px]">Cta. PCGE</Label>
                                                                <Input
                                                                    className="h-8 text-xs font-mono"
                                                                    value={line.accounting_account_code}
                                                                    onChange={(e) => updateLine(idx, { accounting_account_code: e.target.value })}
                                                                />
                                                            </div>
                                                            <div className="space-y-1">
                                                                <Label className="text-[11px]">Costo Unit. Interno</Label>
                                                                <Input
                                                                    type="number"
                                                                    step="0.01"
                                                                    min="0"
                                                                    className="h-8 text-xs font-mono text-right"
                                                                    value={line.unit_cost_base}
                                                                    onChange={(e) => updateLine(idx, { unit_cost_base: e.target.value })}
                                                                />
                                                            </div>
                                                        </div>
                                                    </div>

                                                    {/* Componentes incluidos para SUPPLY */}
                                                    {line.item_type === 'SUPPLY' && (
                                                        <div className="space-y-2">
                                                            <div className="flex items-center justify-between">
                                                                <Label className="text-xs font-semibold flex items-center gap-1.5">
                                                                    <Box className="h-3.5 w-3.5 text-indigo-500" /> Materiales incluidos en el Suministro
                                                                </Label>
                                                                <Button
                                                                    type="button"
                                                                    size="sm"
                                                                    variant="outline"
                                                                    className="h-7 text-xs gap-1"
                                                                    onClick={() =>
                                                                        updateLine(idx, {
                                                                            supply_components: [
                                                                                ...line.supply_components,
                                                                                { product_id: null, text: '', qty: 1, unit: 'UND' },
                                                                            ],
                                                                        })
                                                                    }
                                                                >
                                                                    <Plus className="h-3 w-3" /> Material
                                                                </Button>
                                                            </div>
                                                            {line.supply_components.map((comp, cIdx) => (
                                                                <div key={cIdx} className="grid grid-cols-12 gap-2 items-center">
                                                                    <Input
                                                                        className="col-span-7 h-8 text-xs"
                                                                        placeholder="Ej. Fibra óptica Furukawa OM4 MM 12 hilos de 80m"
                                                                        value={comp.text}
                                                                        onChange={(e) => {
                                                                            const copy = [...line.supply_components];
                                                                            copy[cIdx] = { ...copy[cIdx], text: e.target.value };
                                                                            updateLine(idx, { supply_components: copy });
                                                                        }}
                                                                    />
                                                                    <Input
                                                                        type="number"
                                                                        className="col-span-2 h-8 text-xs text-right"
                                                                        value={comp.qty}
                                                                        onChange={(e) => {
                                                                            const copy = [...line.supply_components];
                                                                            copy[cIdx] = { ...copy[cIdx], qty: Number(e.target.value) };
                                                                            updateLine(idx, { supply_components: copy });
                                                                        }}
                                                                    />
                                                                    <Input
                                                                        className="col-span-2 h-8 text-xs"
                                                                        value={comp.unit}
                                                                        onChange={(e) => {
                                                                            const copy = [...line.supply_components];
                                                                            copy[cIdx] = { ...copy[cIdx], unit: e.target.value };
                                                                            updateLine(idx, { supply_components: copy });
                                                                        }}
                                                                    />
                                                                    <Button
                                                                        type="button"
                                                                        size="icon"
                                                                        variant="ghost"
                                                                        className="col-span-1 h-7 w-7 text-red-500"
                                                                        onClick={() =>
                                                                            updateLine(idx, {
                                                                                supply_components: line.supply_components.filter((_, i) => i !== cIdx),
                                                                            })
                                                                        }
                                                                    >
                                                                        <Trash2 className="h-3.5 w-3.5" />
                                                                    </Button>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    )}

                                                    {/* Actividades, Especificaciones y Entregables para SERVICE / CUSTOM */}
                                                    {(line.item_type === 'SERVICE' || line.item_type === 'CUSTOM') && (
                                                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                                            {/* Actividades */}
                                                            <div className="space-y-2">
                                                                <div className="flex items-center justify-between">
                                                                    <Label className="text-xs font-semibold">Actividades del Servicio</Label>
                                                                    <Button
                                                                        type="button"
                                                                        size="sm"
                                                                        variant="outline"
                                                                        className="h-7 text-xs gap-1"
                                                                        onClick={() =>
                                                                            updateLine(idx, {
                                                                                technical_activities: [
                                                                                    ...line.technical_activities,
                                                                                    { order: line.technical_activities.length + 1, text: '' },
                                                                                ],
                                                                            })
                                                                        }
                                                                    >
                                                                        <Plus className="h-3 w-3" /> Actividad
                                                                    </Button>
                                                                </div>
                                                                {line.technical_activities.map((act, aIdx) => (
                                                                    <div key={aIdx} className="flex items-center gap-1.5">
                                                                        <span className="text-[11px] font-mono text-muted-foreground w-5">{aIdx + 1}.</span>
                                                                        <Input
                                                                            className="flex-1 h-8 text-xs"
                                                                            placeholder="Ej. Fusión de 108 hilos y pruebas funcionales"
                                                                            value={act.text}
                                                                            onChange={(e) => {
                                                                                const copy = [...line.technical_activities];
                                                                                copy[aIdx] = { ...copy[aIdx], text: e.target.value };
                                                                                updateLine(idx, { technical_activities: copy });
                                                                            }}
                                                                        />
                                                                        <Button
                                                                            type="button"
                                                                            size="icon"
                                                                            variant="ghost"
                                                                            className="h-7 w-7 text-red-500"
                                                                            onClick={() =>
                                                                                updateLine(idx, {
                                                                                    technical_activities: line.technical_activities.filter((_, i) => i !== aIdx),
                                                                                })
                                                                            }
                                                                        >
                                                                            <Trash2 className="h-3.5 w-3.5" />
                                                                        </Button>
                                                                    </div>
                                                                ))}
                                                            </div>

                                                            {/* Especificaciones & Entregables */}
                                                            <div className="space-y-3">
                                                                <div className="space-y-1.5">
                                                                    <div className="flex items-center justify-between">
                                                                        <Label className="text-xs font-semibold">Especificaciones Técnicas</Label>
                                                                        <Button
                                                                            type="button"
                                                                            size="sm"
                                                                            variant="outline"
                                                                            className="h-7 text-xs gap-1"
                                                                            onClick={() =>
                                                                                updateLine(idx, {
                                                                                    technical_specifications: [...line.technical_specifications, { key: '', value: '' }],
                                                                                })
                                                                            }
                                                                        >
                                                                            <Plus className="h-3 w-3" /> Espec.
                                                                        </Button>
                                                                    </div>
                                                                    {line.technical_specifications.map((sp, sIdx) => (
                                                                        <div key={sIdx} className="grid grid-cols-12 gap-1.5 items-center">
                                                                            <Input
                                                                                className="col-span-5 h-7 text-xs"
                                                                                placeholder="Clave (ej. Hilos)"
                                                                                value={sp.key}
                                                                                onChange={(e) => {
                                                                                    const copy = [...line.technical_specifications];
                                                                                    copy[sIdx] = { ...copy[sIdx], key: e.target.value };
                                                                                    updateLine(idx, { technical_specifications: copy });
                                                                                }}
                                                                            />
                                                                            <Input
                                                                                className="col-span-6 h-7 text-xs"
                                                                                placeholder="Valor (ej. 108 hilos OM4)"
                                                                                value={sp.value}
                                                                                onChange={(e) => {
                                                                                    const copy = [...line.technical_specifications];
                                                                                    copy[sIdx] = { ...copy[sIdx], value: e.target.value };
                                                                                    updateLine(idx, { technical_specifications: copy });
                                                                                }}
                                                                            />
                                                                            <Button
                                                                                type="button"
                                                                                size="icon"
                                                                                variant="ghost"
                                                                                className="col-span-1 h-7 w-7 text-red-500"
                                                                                onClick={() =>
                                                                                    updateLine(idx, {
                                                                                        technical_specifications: line.technical_specifications.filter((_, i) => i !== sIdx),
                                                                                    })
                                                                                }
                                                                            >
                                                                                <Trash2 className="h-3 w-3" />
                                                                            </Button>
                                                                        </div>
                                                                    ))}
                                                                </div>

                                                                <div className="space-y-1.5">
                                                                    <div className="flex items-center justify-between">
                                                                        <Label className="text-xs font-semibold">Entregables</Label>
                                                                        <Button
                                                                            type="button"
                                                                            size="sm"
                                                                            variant="outline"
                                                                            className="h-7 text-xs gap-1"
                                                                            onClick={() =>
                                                                                updateLine(idx, { technical_deliverables: [...line.technical_deliverables, ''] })
                                                                            }
                                                                        >
                                                                            <Plus className="h-3 w-3" /> Entregable
                                                                        </Button>
                                                                    </div>
                                                                    {line.technical_deliverables.map((del, dIdx) => (
                                                                        <div key={dIdx} className="flex items-center gap-1.5">
                                                                            <Check className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                                                                            <Input
                                                                                className="flex-1 h-7 text-xs"
                                                                                placeholder="Ej. Informe de certificación OTDR"
                                                                                value={del}
                                                                                onChange={(e) => {
                                                                                    const copy = [...line.technical_deliverables];
                                                                                    copy[dIdx] = e.target.value;
                                                                                    updateLine(idx, { technical_deliverables: copy });
                                                                                }}
                                                                            />
                                                                            <Button
                                                                                type="button"
                                                                                size="icon"
                                                                                variant="ghost"
                                                                                className="h-7 w-7 text-red-500"
                                                                                onClick={() =>
                                                                                    updateLine(idx, {
                                                                                        technical_deliverables: line.technical_deliverables.filter((_, i) => i !== dIdx),
                                                                                    })
                                                                                }
                                                                            >
                                                                                <Trash2 className="h-3 w-3" />
                                                                            </Button>
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </CardContent>
                </Card>

                {/* Bloque 3: Condiciones Comerciales + Resumen Económico, SPOT y Rentabilidad */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    <Card className="lg:col-span-7">
                        <CardHeader className="pb-3">
                            <CardTitle className="text-sm font-semibold">3. Condiciones Comerciales</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <div className="space-y-1">
                                    <Label className="text-xs">Forma de Pago</Label>
                                    <Input
                                        className="h-9 text-xs"
                                        placeholder="Ej. 50% adelanto, 50% conformidad"
                                        value={data.payment_terms}
                                        onChange={(e) => setData('payment_terms', e.target.value)}
                                    />
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-xs">Plazo de Ejecución / Entrega</Label>
                                    <Input
                                        className="h-9 text-xs"
                                        placeholder="Ej. 5 días hábiles"
                                        value={data.delivery_time}
                                        onChange={(e) => setData('delivery_time', e.target.value)}
                                    />
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-xs">Garantía</Label>
                                    <Input
                                        className="h-9 text-xs"
                                        placeholder="Ej. 12 meses por instalación"
                                        value={data.warranty}
                                        onChange={(e) => setData('warranty', e.target.value)}
                                    />
                                </div>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="space-y-1">
                                    <Label className="text-xs">Exclusiones</Label>
                                    <Textarea
                                        rows={2}
                                        className="text-xs"
                                        placeholder="Ej. No incluye obra civil ni permisos municipales..."
                                        value={data.exclusions}
                                        onChange={(e) => setData('exclusions', e.target.value)}
                                    />
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-xs">Observaciones Generales</Label>
                                    <Textarea
                                        rows={2}
                                        className="text-xs"
                                        placeholder="Notas visibles en el PDF..."
                                        value={data.notes}
                                        onChange={(e) => setData('notes', e.target.value)}
                                    />
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Resumen Económico + SPOT + Rentabilidad */}
                    <Card className="lg:col-span-5">
                        <CardHeader className="pb-3">
                            <CardTitle className="text-sm font-semibold">4. Resumen Económico y Tributario</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-3 text-xs">
                            <div className="space-y-1.5">
                                {summary.suppliesSub > 0 && (
                                    <div className="flex justify-between text-muted-foreground">
                                        <span>Subtotal Suministros / Bienes (701):</span>
                                        <span className="font-mono">{currencySymbol} {summary.suppliesSub.toFixed(2)}</span>
                                    </div>
                                )}
                                {summary.servicesSub > 0 && (
                                    <div className="flex justify-between text-muted-foreground">
                                        <span>Subtotal Servicios Técnicos (704):</span>
                                        <span className="font-mono">{currencySymbol} {summary.servicesSub.toFixed(2)}</span>
                                    </div>
                                )}
                                <div className="flex justify-between">
                                    <span>Base Imponible (sin IGV):</span>
                                    <span className="font-mono font-semibold">{currencySymbol} {summary.subtotalBase.toFixed(2)}</span>
                                </div>
                                {summary.discountTotal > 0 && (
                                    <div className="flex justify-between text-emerald-600">
                                        <span>Descuentos:</span>
                                        <span className="font-mono">- {currencySymbol} {summary.discountTotal.toFixed(2)}</span>
                                    </div>
                                )}
                                <div className="flex justify-between">
                                    <span>IGV (18%):</span>
                                    <span className="font-mono">{currencySymbol} {summary.taxTotal.toFixed(2)}</span>
                                </div>
                                <div className="flex justify-between text-base font-bold border-t pt-2 text-primary">
                                    <span>TOTAL A PAGAR:</span>
                                    <span className="font-mono">{currencySymbol} {summary.grandTotal.toFixed(2)}</span>
                                </div>
                            </div>

                            {/* Alerta SPOT SUNAT */}
                            <div className={`rounded-lg border p-3 space-y-2 ${summary.spotActive ? 'bg-amber-500/10 border-amber-500/30' : 'bg-muted/20'}`}>
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                        <Checkbox
                                            id="spot-toggle"
                                            checked={summary.spotActive}
                                            onCheckedChange={(c) => setData('subject_to_detraction', Boolean(c))}
                                        />
                                        <Label htmlFor="spot-toggle" className="text-xs font-semibold cursor-pointer flex items-center gap-1">
                                            <ShieldAlert className="h-3.5 w-3.5 text-amber-500" />
                                            Detracción SUNAT (SPOT)
                                        </Label>
                                    </div>
                                    {summary.spotActive && (
                                        <div className="flex items-center gap-1">
                                            <Input
                                                type="number"
                                                step="0.5"
                                                min="0"
                                                max="100"
                                                className="h-7 w-16 text-xs text-right font-mono"
                                                value={data.detraction_rate}
                                                onChange={(e) => setData('detraction_rate', Number(e.target.value))}
                                            />
                                            <span>%</span>
                                        </div>
                                    )}
                                </div>
                                {summary.spotActive ? (
                                    <div className="text-[11px] text-amber-800 dark:text-amber-300 space-y-0.5">
                                        <div>
                                            Detracción ({summary.spotRate}%): <strong className="font-mono">{currencySymbol} {summary.spotAmount.toFixed(2)}</strong>
                                        </div>
                                        <div>
                                            Neto a depositar en cuenta comercial:{' '}
                                            <strong className="font-mono">{currencySymbol} {(summary.grandTotal - summary.spotAmount).toFixed(2)}</strong>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="text-[10px] text-muted-foreground">
                                        Aplica automáticamente a servicios técnicos cuando el total supera S/ 700.00.
                                    </div>
                                )}
                            </div>

                            {/* Rentabilidad Interna (Confidencial, sin IGV) */}
                            <div className="rounded-lg border bg-emerald-500/5 border-emerald-500/25 p-3 space-y-1">
                                <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                    <span className="flex items-center gap-1">
                                        <TrendingUp className="h-3.5 w-3.5" /> Rentabilidad Interna (sin IGV — No sale en PDF)
                                    </span>
                                    <Badge variant="outline" className="font-mono text-[10px] border-emerald-500/40">
                                        {summary.marginPercent}%
                                    </Badge>
                                </div>
                                <div className="flex justify-between text-[11px] text-muted-foreground">
                                    <span>Costo Interno Estimado:</span>
                                    <span className="font-mono">{currencySymbol} {summary.costTotal.toFixed(2)}</span>
                                </div>
                                <div className="flex justify-between text-xs font-bold text-emerald-700 dark:text-emerald-400">
                                    <span>Margen Bruto Estimado:</span>
                                    <span className="font-mono">{currencySymbol} {summary.grossMargin.toFixed(2)}</span>
                                </div>
                            </div>
                        </CardContent>
                    </Card>
                </div>
            </form>

            <QuickCustomerDialog
                open={isCustomerModalOpen}
                onOpenChange={setIsCustomerModalOpen}
                onSuccess={(newCustomer: any) => {
                    if (newCustomer?.id) {
                        setCustomerList((prev) => [newCustomer, ...prev]);
                        setData('customer_id', String(newCustomer.id));
                    }
                }}
            />
        </>
    );
}

QuotationsCreate.layout = (page: any) => (
    <AppLayout
        breadcrumbs={[
            { title: 'Comercial y Ventas', href: '/quotations' },
            { title: 'Cotizaciones', href: '/quotations' },
            { title: 'Constructor Híbrido', href: '#' },
        ]}
    >
        {page}
    </AppLayout>
);
