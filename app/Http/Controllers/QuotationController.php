<?php

namespace App\Http\Controllers;

use App\Models\Branch;
use App\Models\Company;
use App\Models\CompanyBankAccount;
use App\Models\Customer;
use App\Models\Quotation;
use App\Models\ServiceCatalog;
use App\Models\ServiceWorkOrder;
use App\Models\Setting;
use App\Models\User;
use App\Services\QuotationService;
use Carbon\Carbon;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Inertia\Inertia;
use Inertia\Response;

class QuotationController extends Controller
{
    public function __construct(
        public QuotationService $quotationService
    ) {}

    /**
     * Obtiene las sucursales autorizadas para el usuario en sesión (acotadas a su empresa).
     *
     * @return array<int>
     */
    protected function getAllowedBranchIds(User $user): array
    {
        if ($user->hasRole('Super Admin')) {
            return Branch::where('company_id', $user->company_id)
                ->where('status', 'ACTIVE')
                ->pluck('id')
                ->map(fn ($id) => (int) $id)
                ->toArray();
        }

        $ids = $user->branches()
            ->where('branches.company_id', $user->company_id)
            ->where('branches.status', 'ACTIVE')
            ->pluck('branches.id')
            ->map(fn ($id) => (int) $id)
            ->toArray();

        if (empty($ids) && $user->default_branch_id) {
            $ids = [(int) $user->default_branch_id];
        }

        return $ids;
    }

    /**
     * Muestra la bandeja de cotizaciones con filtros y métricas comerciales.
     */
    public function index(Request $request): Response
    {
        $user = Auth::user();
        Gate::authorize('viewAny', Quotation::class);

        $companyId = $user->company_id;
        $allowedBranchIds = $this->getAllowedBranchIds($user);

        $rawBranchId = $request->input('branch_id');
        $selectedBranchId = null;
        if ($rawBranchId !== null && $rawBranchId !== '' && strtoupper((string) $rawBranchId) !== 'ALL') {
            $selectedBranchId = (int) $rawBranchId;
            if (! in_array($selectedBranchId, $allowedBranchIds, true)) {
                abort(403, 'No tienes autorización para consultar cotizaciones de esta sucursal.');
            }
        }

        $targetBranchIds = $selectedBranchId ? [$selectedBranchId] : $allowedBranchIds;

        $status = $request->input('status', 'ALL');
        $search = trim((string) $request->input('search', ''));
        $dateFrom = $request->input('date_from');
        $dateTo = $request->input('date_to');

        $branches = Branch::whereIn('id', $allowedBranchIds)->orderBy('name')->get();

        $query = Quotation::with(['branch', 'customer', 'creator', 'convertedSale'])
            ->where('company_id', $companyId)
            ->whereIn('branch_id', $targetBranchIds);

        if ($status !== 'ALL') {
            if ($status === 'EXPIRED') {
                $query->whereIn('status', ['PENDING', 'APPROVED'])
                    ->whereDate('valid_until_date', '<', Carbon::today());
            } else {
                $query->where('status', $status);
            }
        }

        if ($search !== '') {
            $pattern = '%'.mb_strtolower($search, 'UTF-8').'%';
            $query->where(function ($q) use ($pattern) {
                $q->whereRaw('LOWER(quotation_number) LIKE ?', [$pattern])
                    ->orWhereRaw('LOWER(customer_name_snapshot) LIKE ?', [$pattern])
                    ->orWhereRaw("LOWER(COALESCE(customer_document_snapshot, '')) LIKE ?", [$pattern]);
            });
        }

        if (! empty($dateFrom)) {
            $query->whereDate('operation_date', '>=', $dateFrom);
        }
        if (! empty($dateTo)) {
            $query->whereDate('operation_date', '<=', $dateTo);
        }

        $baseMetricsQuery = Quotation::where('company_id', $companyId)
            ->whereIn('branch_id', $targetBranchIds);

        $today = Carbon::today()->toDateString();
        $metrics = [
            'total' => (clone $baseMetricsQuery)->count(),
            'pending' => (clone $baseMetricsQuery)->whereIn('status', ['PENDING', 'APPROVED'])->whereDate('valid_until_date', '>=', $today)->count(),
            'pending_amount' => (float) (clone $baseMetricsQuery)->whereIn('status', ['PENDING', 'APPROVED'])->whereDate('valid_until_date', '>=', $today)->sum('total_amount'),
            'converted' => (clone $baseMetricsQuery)->where('status', 'CONVERTED')->count(),
            'converted_amount' => (float) (clone $baseMetricsQuery)->where('status', 'CONVERTED')->sum('total_amount'),
            'expired' => (clone $baseMetricsQuery)->whereIn('status', ['PENDING', 'APPROVED'])->whereDate('valid_until_date', '<', $today)->count(),
        ];

        $quotations = $query->orderByDesc('id')->paginate(15)->withQueryString();

        return Inertia::render('quotations/index', [
            'quotations' => $quotations,
            'branches' => $branches,
            'metrics' => $metrics,
            'filters' => [
                'branch_id' => $selectedBranchId ? (string) $selectedBranchId : 'ALL',
                'status' => $status,
                'search' => $search,
                'date_from' => $dateFrom ?? '',
                'date_to' => $dateTo ?? '',
            ],
        ]);
    }

    /**
     * Muestra el formulario constructor híbrido para emitir una nueva cotización.
     */
    public function create(): Response
    {
        $user = Auth::user();
        Gate::authorize('create', Quotation::class);

        $companyId = $user->company_id;
        $allowedBranchIds = $this->getAllowedBranchIds($user);

        $branches = Branch::whereIn('id', $allowedBranchIds)->orderBy('name')->get();
        $defaultBranch = $branches->firstWhere('id', $user->default_branch_id) ?? $branches->first();

        $tentativeSeries = $defaultBranch ? Quotation::defaultSeriesForBranch($defaultBranch) : 'COT-001';
        $tentativeCorrelative = $defaultBranch ? Quotation::nextCorrelativeForSeries($defaultBranch->id, $tentativeSeries) : '000001';

        $exchangeRateSetting = Setting::where('key', 'exchange_rate')->first();

        return Inertia::render('quotations/create', [
            'branches' => $branches,
            'default_branch_id' => $defaultBranch?->id,
            'tentative_number' => "{$tentativeSeries}-{$tentativeCorrelative}",
            'exchange_rate' => $exchangeRateSetting ? (float) $exchangeRateSetting->default_value : 3.80,
            'customers' => Customer::where('company_id', $companyId)
                ->where('status', 'ACTIVE')
                ->orderBy('legal_name')
                ->get(),
            'service_catalogs' => ServiceCatalog::where('company_id', $companyId)
                ->where('is_active', true)
                ->orderBy('code')
                ->get(),
        ]);
    }

    /**
     * Guarda una nueva cotización híbrida (PRODUCT, SUPPLY, SERVICE, CUSTOM).
     */
    public function store(Request $request): RedirectResponse
    {
        $user = Auth::user();
        Gate::authorize('create', Quotation::class);

        $companyId = $user->company_id;
        $allowedBranchIds = $this->getAllowedBranchIds($user);

        $validated = $request->validate($this->quotationService->validationRules());

        if (! in_array((int) $validated['branch_id'], $allowedBranchIds, true)) {
            abort(403, 'No tienes autorización para emitir cotizaciones en esta sucursal.');
        }

        $branch = Branch::where('company_id', $companyId)->findOrFail($validated['branch_id']);
        $customer = Customer::where('company_id', $companyId)->findOrFail($validated['customer_id']);

        try {
            $quotation = $this->quotationService->createQuotation($validated, $user, $branch, $customer);

            return redirect()->route('quotations.show', $quotation->id)
                ->with('success', "Cotización {$quotation->quotation_number} creada exitosamente.");
        } catch (\Throwable $e) {
            return back()->withInput()->with('error', 'Error al crear la cotización: '.$e->getMessage());
        }
    }

    /**
     * Muestra la ficha detallada de la cotización, rentabilidad interna y órdenes de servicio.
     */
    public function show(Quotation $quotation): Response
    {
        Gate::authorize('view', $quotation);

        $quotation->load([
            'branch',
            'customer',
            'creator',
            'convertedSale',
            'convertedBy',
            'parentQuotation:id,quotation_number,revision',
            'revisions:id,parent_quotation_id,quotation_number,revision,status,total_amount,created_at',
            'workOrders',
            'lines.product.unit',
            'lines.serviceCatalog:id,code,name',
            'lines.product.inventories' => function ($q) use ($quotation) {
                $q->where('branch_id', $quotation->branch_id);
            },
        ]);

        $company = Company::find($quotation->company_id);
        $bankAccounts = CompanyBankAccount::where('company_id', $quotation->company_id)
            ->where('is_active', true)
            ->get();

        return Inertia::render('quotations/show', [
            'quotation' => $quotation,
            'company' => $company,
            'bank_accounts' => $bankAccounts,
            'is_expired' => $quotation->isExpired(),
            'can_edit' => Gate::allows('update', $quotation),
        ]);
    }

    /**
     * Muestra el formulario constructor precargado para editar una cotización PENDING.
     */
    public function edit(Quotation $quotation): Response
    {
        Gate::authorize('update', $quotation);

        $user = Auth::user();
        $allowedBranchIds = $this->getAllowedBranchIds($user);

        $quotation->load(['lines.product.unit', 'lines.serviceCatalog']);

        return Inertia::render('quotations/create', [
            'quotation' => $quotation,
            'branches' => Branch::whereIn('id', $allowedBranchIds)->orderBy('name')->get(),
            'default_branch_id' => $quotation->branch_id,
            'tentative_number' => $quotation->quotation_number,
            'exchange_rate' => (float) $quotation->exchange_rate,
            'customers' => Customer::where('company_id', $user->company_id)
                ->where('status', 'ACTIVE')
                ->orderBy('legal_name')
                ->get(),
            'service_catalogs' => ServiceCatalog::where('company_id', $user->company_id)
                ->where('is_active', true)
                ->orderBy('code')
                ->get(),
        ]);
    }

    /**
     * Actualiza una cotización en estado PENDING. Las APPROVED/CONVERTED están bloqueadas por Policy.
     */
    public function update(Request $request, Quotation $quotation): RedirectResponse
    {
        Gate::authorize('update', $quotation);

        $user = Auth::user();
        $companyId = $user->company_id;
        $allowedBranchIds = $this->getAllowedBranchIds($user);

        $validated = $request->validate($this->quotationService->validationRules());

        if (! in_array((int) $validated['branch_id'], $allowedBranchIds, true)) {
            abort(403, 'No tienes autorización para mover cotizaciones a esta sucursal.');
        }

        $branch = Branch::where('company_id', $companyId)->findOrFail($validated['branch_id']);
        $customer = Customer::where('company_id', $companyId)->findOrFail($validated['customer_id']);

        try {
            $this->quotationService->updateQuotation($quotation, $validated, $user, $branch, $customer);

            return redirect()->route('quotations.show', $quotation->id)
                ->with('success', "Cotización {$quotation->quotation_number} actualizada correctamente.");
        } catch (\Throwable $e) {
            return back()->withInput()->with('error', 'Error al actualizar la cotización: '.$e->getMessage());
        }
    }

    /**
     * Crea una revisión inmutable (R2, R3...) clonando atómicamente la cotización y sus líneas JSONB.
     */
    public function createRevision(Quotation $quotation): RedirectResponse
    {
        Gate::authorize('duplicate', $quotation);

        $user = Auth::user();
        $quotation->load('lines');

        DB::beginTransaction();
        try {
            $rootId = $quotation->parent_quotation_id ?? $quotation->id;
            $rootQuotation = Quotation::lockForUpdate()->findOrFail($rootId);

            $maxRevision = (int) Quotation::where(function ($q) use ($rootId) {
                $q->where('id', $rootId)->orWhere('parent_quotation_id', $rootId);
            })->max('revision');

            $nextRevision = max(2, $maxRevision + 1);
            $baseNumber = preg_replace('/-R\d+$/', '', $rootQuotation->quotation_number);
            $newNumber = "{$baseNumber}-R{$nextRevision}";

            $newQuotation = $quotation->replicate([
                'uuid',
                'quotation_number',
                'revision',
                'parent_quotation_id',
                'status',
                'converted_sale_id',
                'converted_at',
                'converted_by',
            ]);

            $newQuotation->uuid = (string) Str::uuid();
            $newQuotation->quotation_number = $newNumber;
            $newQuotation->revision = $nextRevision;
            $newQuotation->parent_quotation_id = $rootId;
            $newQuotation->status = 'PENDING';
            $newQuotation->operation_date = now();
            $newQuotation->valid_until_date = now()->addDays($quotation->validity_days)->toDateString();
            $newQuotation->created_by = $user->id;
            $newQuotation->save();

            foreach ($quotation->lines as $line) {
                $newLine = $line->replicate(['uuid', 'quotation_id']);
                $newLine->uuid = (string) Str::uuid();
                $newLine->quotation_id = $newQuotation->id;
                $newLine->save();
            }

            DB::commit();

            return redirect()->route('quotations.show', $newQuotation->id)
                ->with('success', "Revisión {$newNumber} creada correctamente.");
        } catch (\Throwable $e) {
            DB::rollBack();

            return back()->with('error', 'No se pudo crear la revisión: '.$e->getMessage());
        }
    }

    /**
     * Actualiza el estado de la cotización (Aprobar, Rechazar, etc.).
     */
    public function updateStatus(Request $request, Quotation $quotation): RedirectResponse
    {
        Gate::authorize('updateStatus', $quotation);

        $validated = $request->validate([
            'status' => ['required', 'string', 'in:APPROVED,REJECTED,PENDING'],
        ]);

        if ($quotation->status === 'CONVERTED') {
            return back()->with('error', 'Una cotización convertida a venta no puede cambiar de estado.');
        }

        $quotation->update(['status' => $validated['status']]);

        return back()->with('success', 'Estado de la cotización actualizado.');
    }

    /**
     * Conversión desacoplada (Ajuste 5 + 7):
     * - Líneas SERVICE/CUSTOM -> generan Órdenes de Servicio (service_work_orders, cuenta 704 / 694 Clase 9).
     * - Líneas PRODUCT -> redirigen al POS de Ventas (cuenta 701 / 691-201 Kardex).
     * - Si es 100% Servicios -> cierra la conversión generando OTs sin pasar por inventario.
     */
    public function convertToSale(Quotation $quotation): RedirectResponse
    {
        Gate::authorize('convert', $quotation);

        $user = Auth::user();
        $quotation->load(['lines', 'workOrders']);

        if ($quotation->status === 'CONVERTED' && $quotation->converted_sale_id) {
            return redirect()->route('sales.show', $quotation->converted_sale_id)
                ->with('info', 'Esta cotización ya fue convertida a venta previamente.');
        }

        $createdWorkOrders = $this->quotationService->ensureWorkOrdersForQuotation($quotation, $user);

        $hasPhysicalProducts = $quotation->lines->contains(
            fn ($line) => $line->item_type === 'PRODUCT' && ! empty($line->product_id)
        );

        if ($hasPhysicalProducts) {
            $redirect = redirect()->route('sales.create', ['from_quotation' => $quotation->id]);
            if (count($createdWorkOrders) > 0) {
                $codes = collect($createdWorkOrders)->pluck('order_number')->join(', ');
                $redirect->with('info', "Se generaron las Órdenes de Servicio ({$codes}) para los servicios. Ahora completa la venta de productos.");
            }

            return $redirect;
        }

        // Cotización 100% Servicios / Suministro Global sin ítems de Kardex
        $quotation->update([
            'status' => 'CONVERTED',
            'converted_at' => now(),
            'converted_by' => $user->id,
        ]);

        $codes = collect($createdWorkOrders)->pluck('order_number')->join(', ');
        $msg = $codes !== ''
            ? "Cotización convertida: se generaron las Órdenes de Servicio {$codes}."
            : 'Cotización marcada como convertida.';

        return redirect()->route('quotations.show', $quotation->id)->with('success', $msg);
    }

    /**
     * Actualiza el estado, centro de costos y costo real ejecutado de una Orden de Servicio.
     */
    public function updateWorkOrder(Request $request, Quotation $quotation, ServiceWorkOrder $workOrder): RedirectResponse
    {
        Gate::authorize('view', $quotation);

        if ((int) $workOrder->quotation_id !== (int) $quotation->id) {
            abort(404);
        }

        $validated = $request->validate([
            'status' => ['required', 'string', 'in:PENDING,IN_PROGRESS,COMPLETED,CANCELLED'],
            'cost_center_code' => ['nullable', 'string', 'max:40'],
            'actual_executed_cost' => ['nullable', 'numeric', 'min:0'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $workOrder->update([
            'status' => $validated['status'],
            'cost_center_code' => $validated['cost_center_code'] ?? $workOrder->cost_center_code,
            'actual_executed_cost' => array_key_exists('actual_executed_cost', $validated) && $validated['actual_executed_cost'] !== null
                ? (float) $validated['actual_executed_cost']
                : $workOrder->actual_executed_cost,
            'notes' => $validated['notes'] ?? $workOrder->notes,
            'completed_at' => $validated['status'] === 'COMPLETED' ? ($workOrder->completed_at ?? now()) : null,
        ]);

        return back()->with('success', "Orden de Servicio {$workOrder->order_number} actualizada.");
    }

    /**
     * Renderiza la hoja membretada A4 de cotización agrupada por secciones (sin costos internos).
     */
    public function printA4(Quotation $quotation)
    {
        Gate::authorize('print', $quotation);

        $quotation->load(['branch', 'customer', 'creator', 'lines.product.unit']);
        $company = Company::find($quotation->company_id);
        $bankAccounts = CompanyBankAccount::where('company_id', $quotation->company_id)
            ->where('is_active', true)
            ->get();

        return view('quotations.print.a4', [
            'quotation' => $quotation,
            'company' => $company,
            'bankAccounts' => $bankAccounts,
        ]);
    }
}
