<?php

namespace App\Http\Controllers;

use App\Models\ServiceCatalog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

class ServiceCatalogController extends Controller
{
    /**
     * Listado del Catálogo Maestro de Servicios con búsqueda y filtros.
     */
    public function index(Request $request): Response
    {
        Gate::authorize('viewAny', ServiceCatalog::class);

        $user = Auth::user();
        $companyId = $user->company_id;
        $search = trim((string) $request->input('search', ''));
        $category = $request->input('category', 'ALL');
        $status = $request->input('status', 'ACTIVE');

        $query = ServiceCatalog::where('company_id', $companyId);

        if ($status === 'ACTIVE') {
            $query->where('is_active', true);
        } elseif ($status === 'INACTIVE') {
            $query->where('is_active', false);
        }

        if ($category && $category !== 'ALL') {
            $query->where('category', $category);
        }

        if ($search !== '') {
            $pattern = '%'.mb_strtolower($search, 'UTF-8').'%';
            $query->where(function ($q) use ($pattern) {
                $q->whereRaw('LOWER(code) LIKE ?', [$pattern])
                    ->orWhereRaw('LOWER(name) LIKE ?', [$pattern])
                    ->orWhereRaw("LOWER(COALESCE(category, '')) LIKE ?", [$pattern])
                    ->orWhereRaw("LOWER(COALESCE(description, '')) LIKE ?", [$pattern]);
            });
        }

        $services = $query->orderBy('code')->paginate(15)->withQueryString();

        $categories = ServiceCatalog::where('company_id', $companyId)
            ->whereNotNull('category')
            ->where('category', '!=', '')
            ->distinct()
            ->orderBy('category')
            ->pluck('category')
            ->values();

        $counts = [
            'total' => ServiceCatalog::where('company_id', $companyId)->count(),
            'active' => ServiceCatalog::where('company_id', $companyId)->where('is_active', true)->count(),
            'inactive' => ServiceCatalog::where('company_id', $companyId)->where('is_active', false)->count(),
            'detraction' => ServiceCatalog::where('company_id', $companyId)->where('is_active', true)->where('subject_to_detraction', true)->count(),
        ];

        return Inertia::render('catalog/services/index', [
            'services' => $services,
            'categories' => $categories,
            'counts' => $counts,
            'filters' => [
                'search' => $search,
                'category' => $category,
                'status' => $status,
            ],
        ]);
    }

    /**
     * Crea una nueva plantilla en el Catálogo Maestro de Servicios.
     */
    public function store(Request $request): RedirectResponse|JsonResponse
    {
        Gate::authorize('create', ServiceCatalog::class);

        $user = Auth::user();
        $companyId = $user->company_id;

        $validated = $this->validateService($request, $companyId);

        $service = DB::transaction(function () use ($validated, $companyId, $user) {
            $code = ! empty($validated['code'])
                ? strtoupper(trim($validated['code']))
                : ServiceCatalog::nextCodeForCompany($companyId);

            $breakdown = $this->normalizeCostBreakdown($validated['default_cost_breakdown'] ?? null);
            $estimatedCost = $validated['estimated_unit_cost'] ?? $this->sumCostBreakdown($breakdown);

            return ServiceCatalog::create([
                'uuid' => (string) Str::uuid(),
                'company_id' => $companyId,
                'code' => $code,
                'category' => $validated['category'] ?? null,
                'name' => trim($validated['name']),
                'description' => $validated['description'] ?? null,
                'default_unit' => trim($validated['default_unit'] ?? 'Servicio') ?: 'Servicio',
                'reference_price' => (float) ($validated['reference_price'] ?? 0),
                'estimated_unit_cost' => (float) $estimatedCost,
                'accounting_account_code' => trim($validated['accounting_account_code'] ?? '70411') ?: '70411',
                'subject_to_detraction' => (bool) ($validated['subject_to_detraction'] ?? true),
                'detraction_rate' => (float) ($validated['detraction_rate'] ?? 12.00),
                'default_cost_breakdown' => $breakdown,
                'default_activities' => $this->normalizeActivities($validated['default_activities'] ?? []),
                'default_specifications' => $this->normalizeSpecifications($validated['default_specifications'] ?? []),
                'default_deliverables' => $this->normalizeDeliverables($validated['default_deliverables'] ?? []),
                'default_conditions' => $validated['default_conditions'] ?? null,
                'is_active' => (bool) ($validated['is_active'] ?? true),
                'created_by' => $user->id,
            ]);
        });

        if ($request->wantsJson() && ! $request->header('X-Inertia')) {
            return response()->json(['service' => $service], 201);
        }

        return back()->with('success', "Servicio {$service->code} registrado en el catálogo.");
    }

    /**
     * Actualiza una plantilla del Catálogo Maestro de Servicios (sin afectar cotizaciones históricas).
     */
    public function update(Request $request, ServiceCatalog $service): RedirectResponse
    {
        Gate::authorize('update', $service);

        $validated = $this->validateService($request, (int) $service->company_id, $service->id);

        $breakdown = $this->normalizeCostBreakdown($validated['default_cost_breakdown'] ?? null);
        $estimatedCost = $validated['estimated_unit_cost'] ?? $this->sumCostBreakdown($breakdown);

        $service->update([
            'code' => ! empty($validated['code']) ? strtoupper(trim($validated['code'])) : $service->code,
            'category' => $validated['category'] ?? null,
            'name' => trim($validated['name']),
            'description' => $validated['description'] ?? null,
            'default_unit' => trim($validated['default_unit'] ?? 'Servicio') ?: 'Servicio',
            'reference_price' => (float) ($validated['reference_price'] ?? 0),
            'estimated_unit_cost' => (float) $estimatedCost,
            'accounting_account_code' => trim($validated['accounting_account_code'] ?? '70411') ?: '70411',
            'subject_to_detraction' => (bool) ($validated['subject_to_detraction'] ?? true),
            'detraction_rate' => (float) ($validated['detraction_rate'] ?? 12.00),
            'default_cost_breakdown' => $breakdown,
            'default_activities' => $this->normalizeActivities($validated['default_activities'] ?? []),
            'default_specifications' => $this->normalizeSpecifications($validated['default_specifications'] ?? []),
            'default_deliverables' => $this->normalizeDeliverables($validated['default_deliverables'] ?? []),
            'default_conditions' => $validated['default_conditions'] ?? null,
            'is_active' => (bool) ($validated['is_active'] ?? $service->is_active),
        ]);

        return back()->with('success', "Servicio {$service->code} actualizado correctamente.");
    }

    /**
     * Activa o desactiva un servicio del catálogo (preservando historial de cotizaciones).
     */
    public function destroy(ServiceCatalog $service): RedirectResponse
    {
        Gate::authorize('delete', $service);

        $service->update(['is_active' => ! $service->is_active]);

        $msg = $service->is_active
            ? "Servicio {$service->code} reactivado."
            : "Servicio {$service->code} desactivado.";

        return back()->with('success', $msg);
    }

    /**
     * Búsqueda rápida JSON para el constructor de cotizaciones híbridas.
     */
    public function search(Request $request): JsonResponse
    {
        Gate::authorize('viewAny', ServiceCatalog::class);

        $user = Auth::user();
        $q = trim((string) $request->input('q', ''));

        $query = ServiceCatalog::where('company_id', $user->company_id)
            ->where('is_active', true);

        if ($q !== '') {
            $pattern = '%'.mb_strtolower($q, 'UTF-8').'%';
            $query->where(function ($sub) use ($pattern) {
                $sub->whereRaw('LOWER(code) LIKE ?', [$pattern])
                    ->orWhereRaw('LOWER(name) LIKE ?', [$pattern])
                    ->orWhereRaw("LOWER(COALESCE(category, '')) LIKE ?", [$pattern]);
            });
        }

        $items = $query->orderBy('name')->limit(25)->get();

        return response()->json($items);
    }

    protected function validateService(Request $request, int $companyId, ?int $ignoreId = null): array
    {
        return $request->validate([
            'code' => [
                'nullable',
                'string',
                'max:30',
                Rule::unique('service_catalogs', 'code')
                    ->where('company_id', $companyId)
                    ->ignore($ignoreId),
            ],
            'category' => ['nullable', 'string', 'max:80'],
            'name' => ['required', 'string', 'max:200'],
            'description' => ['nullable', 'string', 'max:2000'],
            'default_unit' => ['required', 'string', 'max:40'],
            'reference_price' => ['required', 'numeric', 'min:0'],
            'estimated_unit_cost' => ['nullable', 'numeric', 'min:0'],
            'accounting_account_code' => ['nullable', 'string', 'max:20'],
            'subject_to_detraction' => ['nullable', 'boolean'],
            'detraction_rate' => ['nullable', 'numeric', 'min:0', 'max:100'],
            'default_cost_breakdown' => ['nullable', 'array'],
            'default_cost_breakdown.labor' => ['nullable', 'numeric', 'min:0'],
            'default_cost_breakdown.transport' => ['nullable', 'numeric', 'min:0'],
            'default_cost_breakdown.consumables' => ['nullable', 'numeric', 'min:0'],
            'default_cost_breakdown.others' => ['nullable', 'numeric', 'min:0'],
            'default_activities' => ['nullable', 'array'],
            'default_specifications' => ['nullable', 'array'],
            'default_deliverables' => ['nullable', 'array'],
            'default_conditions' => ['nullable', 'string', 'max:2000'],
            'is_active' => ['nullable', 'boolean'],
        ]);
    }

    protected function normalizeCostBreakdown(?array $raw): array
    {
        return [
            'labor' => round((float) ($raw['labor'] ?? 0), 2),
            'transport' => round((float) ($raw['transport'] ?? 0), 2),
            'consumables' => round((float) ($raw['consumables'] ?? 0), 2),
            'others' => round((float) ($raw['others'] ?? 0), 2),
        ];
    }

    protected function sumCostBreakdown(array $breakdown): float
    {
        return round(
            ($breakdown['labor'] ?? 0)
            + ($breakdown['transport'] ?? 0)
            + ($breakdown['consumables'] ?? 0)
            + ($breakdown['others'] ?? 0),
            2
        );
    }

    protected function normalizeActivities(array $activities): array
    {
        $normalized = [];
        $order = 1;
        foreach ($activities as $act) {
            $text = is_array($act) ? trim((string) ($act['text'] ?? '')) : trim((string) $act);
            if ($text === '') {
                continue;
            }
            $normalized[] = [
                'order' => $order++,
                'text' => $text,
                'notes' => is_array($act) ? (trim((string) ($act['notes'] ?? '')) ?: null) : null,
            ];
        }

        return $normalized;
    }

    protected function normalizeSpecifications(array $specs): array
    {
        $normalized = [];
        foreach ($specs as $spec) {
            if (! is_array($spec)) {
                continue;
            }
            $key = trim((string) ($spec['key'] ?? ''));
            $value = trim((string) ($spec['value'] ?? ''));
            if ($key === '' && $value === '') {
                continue;
            }
            $normalized[] = ['key' => $key, 'value' => $value];
        }

        return $normalized;
    }

    protected function normalizeDeliverables(array $deliverables): array
    {
        $normalized = [];
        foreach ($deliverables as $item) {
            $text = trim((string) $item);
            if ($text !== '') {
                $normalized[] = $text;
            }
        }

        return $normalized;
    }
}
