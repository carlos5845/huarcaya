<?php

namespace App\Services;

use App\Models\Branch;
use App\Models\Customer;
use App\Models\Product;
use App\Models\Quotation;
use App\Models\QuotationLine;
use App\Models\ServiceCatalog;
use App\Models\ServiceWorkOrder;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class QuotationService
{
    public const SPOT_THRESHOLD_PEN = 700.00;

    /**
     * Reglas de validación compartidas para crear o actualizar una cotización híbrida.
     *
     * @return array<string, mixed>
     */
    public function validationRules(): array
    {
        return [
            'branch_id' => ['required', 'integer', 'exists:branches,id'],
            'customer_id' => ['required', 'integer', 'exists:customers,id'],
            'operation_date' => ['required', 'date'],
            'validity_days' => ['required', 'integer', 'min:1', 'max:180'],
            'currency_code' => ['required', 'string', 'in:PEN,USD'],
            'exchange_rate' => ['required_if:currency_code,USD', 'numeric', 'min:0.01'],
            'tax_mode' => ['required', 'string', 'in:INCLUDED,PLUS_TAX,EXEMPT'],
            'quotation_type' => ['nullable', 'string', 'in:PRODUCTS,SERVICES,MIXED'],
            'group_by_item_type' => ['nullable', 'boolean'],
            'subject_to_detraction' => ['nullable', 'boolean'],
            'detraction_rate' => ['nullable', 'numeric', 'min:0', 'max:100'],
            'payment_terms' => ['nullable', 'string', 'max:150'],
            'delivery_time' => ['nullable', 'string', 'max:150'],
            'warranty' => ['nullable', 'string', 'max:255'],
            'exclusions' => ['nullable', 'string', 'max:3000'],
            'notes' => ['nullable', 'string', 'max:2000'],
            'lines' => ['required', 'array', 'min:1'],
            'lines.*.item_type' => ['nullable', 'string', 'in:PRODUCT,SUPPLY,SERVICE,CUSTOM'],
            'lines.*.product_id' => ['nullable', 'integer', 'exists:products,id'],
            'lines.*.service_catalog_id' => ['nullable', 'integer', 'exists:service_catalogs,id'],
            'lines.*.save_to_catalog' => ['nullable', 'boolean'],
            'lines.*.service_category' => ['nullable', 'string', 'max:80'],
            'lines.*.title' => ['nullable', 'string', 'max:255'],
            'lines.*.description' => ['nullable', 'string', 'max:3000'],
            'lines.*.unit_code' => ['nullable', 'string', 'max:40'],
            'lines.*.quantity' => ['required', 'numeric', 'min:0.01'],
            'lines.*.unit_price' => ['required', 'numeric', 'min:0'],
            'lines.*.unit_cost_base' => ['nullable', 'numeric', 'min:0'],
            'lines.*.discount_amount' => ['nullable', 'numeric', 'min:0'],
            'lines.*.accounting_account_code' => ['nullable', 'string', 'max:20'],
            'lines.*.subject_to_detraction' => ['nullable', 'boolean'],
            'lines.*.detraction_rate' => ['nullable', 'numeric', 'min:0', 'max:100'],
            'lines.*.delivery_time_line' => ['nullable', 'string', 'max:120'],
            'lines.*.notes' => ['nullable', 'string', 'max:500'],
            'lines.*.particular_conditions' => ['nullable', 'string', 'max:2000'],
            'lines.*.cost_breakdown' => ['nullable', 'array'],
            'lines.*.technical_activities' => ['nullable', 'array'],
            'lines.*.technical_specifications' => ['nullable', 'array'],
            'lines.*.technical_deliverables' => ['nullable', 'array'],
            'lines.*.supply_components' => ['nullable', 'array'],
        ];
    }

    /**
     * Crea una nueva cotización híbrida con soporte para PRODUCT, SUPPLY, SERVICE y CUSTOM.
     */
    public function createQuotation(array $validated, User $user, Branch $branch, Customer $customer): Quotation
    {
        return DB::transaction(function () use ($validated, $user, $branch, $customer) {
            $series = Quotation::defaultSeriesForBranch($branch);
            $correlative = Quotation::nextCorrelativeForSeries($branch->id, $series, true);
            $quotationNumber = "{$series}-{$correlative}";

            $operationDate = Carbon::parse($validated['operation_date']);
            $validityDays = (int) $validated['validity_days'];
            $validUntilDate = (clone $operationDate)->addDays($validityDays)->toDateString();

            $quotation = Quotation::create([
                'uuid' => (string) Str::uuid(),
                'company_id' => $user->company_id,
                'branch_id' => $branch->id,
                'customer_id' => $customer->id,
                'series' => $series,
                'correlative' => $correlative,
                'revision' => 1,
                'quotation_number' => $quotationNumber,
                'operation_date' => $operationDate,
                'valid_until_date' => $validUntilDate,
                'validity_days' => $validityDays,
                'currency_code' => $validated['currency_code'],
                'exchange_rate' => $validated['currency_code'] === 'USD' ? (float) $validated['exchange_rate'] : 1.0,
                'subtotal_amount' => 0,
                'supplies_subtotal' => 0,
                'services_subtotal' => 0,
                'discount_amount' => 0,
                'tax_amount' => 0,
                'total_amount' => 0,
                'estimated_cost_total' => 0,
                'tax_mode' => $validated['tax_mode'],
                'group_by_item_type' => (bool) ($validated['group_by_item_type'] ?? true),
                'subject_to_detraction' => false,
                'detraction_rate' => $validated['detraction_rate'] ?? null,
                'detraction_amount' => 0,
                'quotation_type' => $validated['quotation_type'] ?? 'PRODUCTS',
                'status' => 'PENDING',
                'customer_name_snapshot' => $customer->legal_name,
                'customer_document_snapshot' => $customer->document_number,
                'customer_address_snapshot' => $customer->address,
                'customer_phone_snapshot' => $customer->phone,
                'customer_email_snapshot' => $customer->email,
                'payment_terms' => $validated['payment_terms'] ?? 'Contado',
                'delivery_time' => $validated['delivery_time'] ?? 'Entrega inmediata',
                'warranty' => $validated['warranty'] ?? null,
                'exclusions' => $validated['exclusions'] ?? null,
                'notes' => $validated['notes'] ?? null,
                'created_by' => $user->id,
            ]);

            $this->syncLinesAndTotals($quotation, $user, $branch, $validated);

            return $quotation->fresh(['lines']);
        });
    }

    /**
     * Actualiza una cotización híbrida en estado editable (PENDING).
     */
    public function updateQuotation(Quotation $quotation, array $validated, User $user, Branch $branch, Customer $customer): Quotation
    {
        return DB::transaction(function () use ($quotation, $validated, $user, $branch, $customer) {
            $operationDate = Carbon::parse($validated['operation_date']);
            $validityDays = (int) $validated['validity_days'];

            $quotation->update([
                'branch_id' => $branch->id,
                'customer_id' => $customer->id,
                'operation_date' => $operationDate,
                'valid_until_date' => (clone $operationDate)->addDays($validityDays)->toDateString(),
                'validity_days' => $validityDays,
                'currency_code' => $validated['currency_code'],
                'exchange_rate' => $validated['currency_code'] === 'USD' ? (float) $validated['exchange_rate'] : 1.0,
                'tax_mode' => $validated['tax_mode'],
                'group_by_item_type' => (bool) ($validated['group_by_item_type'] ?? true),
                'quotation_type' => $validated['quotation_type'] ?? $quotation->quotation_type,
                'customer_name_snapshot' => $customer->legal_name,
                'customer_document_snapshot' => $customer->document_number,
                'customer_address_snapshot' => $customer->address,
                'customer_phone_snapshot' => $customer->phone,
                'customer_email_snapshot' => $customer->email,
                'payment_terms' => $validated['payment_terms'] ?? 'Contado',
                'delivery_time' => $validated['delivery_time'] ?? 'Entrega inmediata',
                'warranty' => $validated['warranty'] ?? null,
                'exclusions' => $validated['exclusions'] ?? null,
                'notes' => $validated['notes'] ?? null,
            ]);

            $quotation->lines()->delete();
            $this->syncLinesAndTotals($quotation, $user, $branch, $validated);

            return $quotation->fresh(['lines']);
        });
    }

    /**
     * Genera Órdenes de Servicio (service_work_orders) para todas las líneas SERVICE/CUSTOM
     * de la cotización que aún no tengan una orden generada (idempotente).
     *
     * @return array<int, ServiceWorkOrder>
     */
    public function ensureWorkOrdersForQuotation(Quotation $quotation, User $user, ?int $saleId = null): array
    {
        $quotation->load(['lines', 'workOrders']);
        $existingLineIds = $quotation->workOrders->pluck('quotation_line_id')->map(fn ($id) => (int) $id)->all();
        $created = [];

        DB::transaction(function () use ($quotation, $user, $saleId, $existingLineIds, &$created) {
            foreach ($quotation->lines as $line) {
                if (! in_array($line->item_type, ['SERVICE', 'CUSTOM'], true)) {
                    continue;
                }
                if (in_array((int) $line->id, $existingLineIds, true)) {
                    continue;
                }

                $orderNumber = ServiceWorkOrder::nextOrderNumberForBranch((int) $quotation->branch_id);
                $estimatedCost = round((float) $line->quantity * (float) $line->unit_cost_base, 2);

                $created[] = ServiceWorkOrder::create([
                    'uuid' => (string) Str::uuid(),
                    'company_id' => $quotation->company_id,
                    'branch_id' => $quotation->branch_id,
                    'quotation_id' => $quotation->id,
                    'quotation_line_id' => $line->id,
                    'sale_id' => $saleId,
                    'customer_id' => $quotation->customer_id,
                    'order_number' => $orderNumber,
                    'title' => $line->product_name_snapshot,
                    'status' => 'PENDING',
                    'cost_center_code' => sprintf('CC-%03d-%04d', $quotation->branch_id, $quotation->id),
                    'estimated_cost' => $estimatedCost,
                    'actual_executed_cost' => 0,
                    'activities_snapshot' => $line->technical_activities ?? [],
                    'specifications_snapshot' => $line->technical_specifications ?? [],
                    'deliverables_snapshot' => $line->technical_deliverables ?? [],
                    'notes' => $line->particular_conditions ?: $line->notes,
                    'created_by' => $user->id,
                ]);
            }
        });

        return $created;
    }

    /**
     * Persiste las líneas polimórficas, clona/crea plantillas del Catálogo de Servicios,
     * calcula subtotales separados (701 vs 704), rentabilidad real sin IGV y Detracción SPOT (> S/ 700).
     */
    protected function syncLinesAndTotals(Quotation $quotation, User $user, Branch $branch, array $validated): void
    {
        $taxMode = $validated['tax_mode'];
        $subtotalAmount = 0.0;
        $suppliesSubtotal = 0.0;
        $servicesSubtotal = 0.0;
        $discountTotal = 0.0;
        $taxTotal = 0.0;
        $grandTotal = 0.0;
        $estimatedCostTotal = 0.0;

        $hasGoods = false;
        $hasServices = false;
        $hasDetractionEligibleService = false;
        $maxDetractionRate = 0.0;

        foreach (array_values($validated['lines']) as $idx => $lineData) {
            $itemType = strtoupper((string) ($lineData['item_type'] ?? 'PRODUCT'));
            if (! in_array($itemType, ['PRODUCT', 'SUPPLY', 'SERVICE', 'CUSTOM'], true)) {
                $itemType = 'PRODUCT';
            }

            $qty = (float) $lineData['quantity'];
            $price = (float) $lineData['unit_price'];
            $lineDiscount = (float) ($lineData['discount_amount'] ?? 0);

            $productId = null;
            $serviceCatalogId = null;
            $referenceSnapshot = '-';
            $titleSnapshot = trim((string) ($lineData['title'] ?? ''));
            $description = isset($lineData['description']) ? trim((string) $lineData['description']) ?: null : null;
            $unitCodeSnapshot = trim((string) ($lineData['unit_code'] ?? '')) ?: ($itemType === 'PRODUCT' ? 'NIU' : 'Servicio');
            $unitCostBase = (float) ($lineData['unit_cost_base'] ?? 0);
            $currentStock = 0.0;
            $isSpecialOrder = false;
            $accountingCode = trim((string) ($lineData['accounting_account_code'] ?? ''));

            $costBreakdown = $this->normalizeCostBreakdown($lineData['cost_breakdown'] ?? null);
            $activities = $this->normalizeActivities($lineData['technical_activities'] ?? []);
            $specifications = $this->normalizeSpecifications($lineData['technical_specifications'] ?? []);
            $deliverables = $this->normalizeDeliverables($lineData['technical_deliverables'] ?? []);
            $supplyComponents = $this->normalizeSupplyComponents($lineData['supply_components'] ?? []);
            $particularConditions = isset($lineData['particular_conditions']) ? trim((string) $lineData['particular_conditions']) ?: null : null;

            if ($itemType === 'PRODUCT' && ! empty($lineData['product_id'])) {
                $product = Product::where('company_id', $quotation->company_id)
                    ->with(['unit', 'inventories' => fn ($q) => $q->where('branch_id', $branch->id)])
                    ->findOrFail($lineData['product_id']);

                $inventory = $product->inventories->first();
                $productId = $product->id;
                $currentStock = (float) ($inventory?->available_quantity ?? $inventory?->physical_quantity ?? 0);
                $unitCostBase = $unitCostBase > 0 ? $unitCostBase : (float) ($inventory?->average_cost ?? 0);
                $isSpecialOrder = $currentStock <= 0;
                $referenceSnapshot = $product->primary_reference ?? $product->internal_code ?? '-';
                $titleSnapshot = $titleSnapshot !== '' ? $titleSnapshot : $product->name;
                $unitCodeSnapshot = $product->unit?->code ?? $unitCodeSnapshot;
                $accountingCode = $accountingCode !== '' ? $accountingCode : '70111';
                $hasGoods = true;
            } elseif ($itemType === 'SUPPLY') {
                $referenceSnapshot = 'SUM-'.str_pad((string) ($idx + 1), 2, '0', STR_PAD_LEFT);
                $titleSnapshot = $titleSnapshot !== '' ? $titleSnapshot : 'Suministro de materiales';
                $unitCodeSnapshot = $unitCodeSnapshot ?: 'Global';
                $accountingCode = $accountingCode !== '' ? $accountingCode : '70111';
                $hasGoods = true;
            } else {
                // SERVICE o CUSTOM
                $hasServices = true;
                $accountingCode = $accountingCode !== '' ? $accountingCode : '70411';

                $breakdownSum = $this->sumCostBreakdown($costBreakdown);
                if ($unitCostBase <= 0 && $breakdownSum > 0) {
                    $unitCostBase = $breakdownSum;
                }

                $lineDetraction = array_key_exists('subject_to_detraction', $lineData)
                    ? (bool) $lineData['subject_to_detraction']
                    : true;
                $lineRate = (float) ($lineData['detraction_rate'] ?? 12.00);

                if (! empty($lineData['service_catalog_id'])) {
                    $catalog = ServiceCatalog::where('company_id', $quotation->company_id)
                        ->find($lineData['service_catalog_id']);
                    if ($catalog) {
                        $serviceCatalogId = $catalog->id;
                        $referenceSnapshot = $catalog->code;
                        if ($titleSnapshot === '') {
                            $titleSnapshot = $catalog->name;
                        }
                        if ($accountingCode === '70411' && ! empty($catalog->accounting_account_code)) {
                            $accountingCode = $catalog->accounting_account_code;
                        }
                        if (! array_key_exists('subject_to_detraction', $lineData)) {
                            $lineDetraction = (bool) $catalog->subject_to_detraction;
                        }
                        if (! array_key_exists('detraction_rate', $lineData)) {
                            $lineRate = (float) $catalog->detraction_rate;
                        }
                    }
                } elseif (! empty($lineData['save_to_catalog']) && $titleSnapshot !== '') {
                    // Flujo dual (Ajuste 1): guardar servicio "al vuelo" en el Catálogo Maestro
                    $newCode = ServiceCatalog::nextCodeForCompany((int) $quotation->company_id);
                    $createdCatalog = ServiceCatalog::create([
                        'uuid' => (string) Str::uuid(),
                        'company_id' => $quotation->company_id,
                        'code' => $newCode,
                        'category' => trim((string) ($lineData['service_category'] ?? 'General')) ?: 'General',
                        'name' => $titleSnapshot,
                        'description' => $description,
                        'default_unit' => $unitCodeSnapshot,
                        'reference_price' => $price,
                        'estimated_unit_cost' => $unitCostBase,
                        'accounting_account_code' => $accountingCode,
                        'subject_to_detraction' => $lineDetraction,
                        'detraction_rate' => $lineRate,
                        'default_cost_breakdown' => $costBreakdown,
                        'default_activities' => $activities,
                        'default_specifications' => $specifications,
                        'default_deliverables' => $deliverables,
                        'default_conditions' => $particularConditions,
                        'is_active' => true,
                        'created_by' => $user->id,
                    ]);
                    $serviceCatalogId = $createdCatalog->id;
                    $referenceSnapshot = $createdCatalog->code;
                } else {
                    $referenceSnapshot = $itemType === 'CUSTOM' ? 'CUSTOM' : 'SRV-'.str_pad((string) ($idx + 1), 2, '0', STR_PAD_LEFT);
                }

                if ($titleSnapshot === '') {
                    $titleSnapshot = 'Servicio técnico';
                }

                if ($lineDetraction) {
                    $hasDetractionEligibleService = true;
                    $maxDetractionRate = max($maxDetractionRate, $lineRate);
                }
            }

            $lineGross = round($qty * $price, 2);
            $lineTotal = max(0.0, $lineGross - $lineDiscount);

            if ($taxMode === 'INCLUDED') {
                $baseSubtotal = round($lineTotal / 1.18, 2);
                $lineTax = round($lineTotal - $baseSubtotal, 2);
            } elseif ($taxMode === 'PLUS_TAX') {
                $baseSubtotal = $lineTotal;
                $lineTax = round($lineTotal * 0.18, 2);
                $lineTotal = round($lineTotal + $lineTax, 2);
            } else {
                $baseSubtotal = $lineTotal;
                $lineTax = 0.0;
            }

            $subtotalAmount += $baseSubtotal;
            if (in_array($itemType, ['SERVICE', 'CUSTOM'], true)) {
                $servicesSubtotal += $baseSubtotal;
            } else {
                $suppliesSubtotal += $baseSubtotal;
            }

            $discountTotal += $lineDiscount;
            $taxTotal += $lineTax;
            $grandTotal += $lineTotal;
            $estimatedCostTotal += round($qty * $unitCostBase, 2);

            QuotationLine::create([
                'uuid' => (string) Str::uuid(),
                'quotation_id' => $quotation->id,
                'item_type' => $itemType,
                'sort_order' => $idx + 1,
                'product_id' => $productId,
                'service_catalog_id' => $serviceCatalogId,
                'accounting_account_code' => $accountingCode,
                'product_reference_snapshot' => $referenceSnapshot,
                'product_name_snapshot' => $titleSnapshot,
                'description' => $description,
                'unit_code_snapshot' => $unitCodeSnapshot,
                'quantity' => $qty,
                'unit_price' => $price,
                'unit_cost_base' => $unitCostBase,
                'cost_breakdown' => $costBreakdown,
                'line_subtotal' => $baseSubtotal,
                'discount_amount' => $lineDiscount,
                'tax_amount' => $lineTax,
                'line_total' => $lineTotal,
                'is_special_order' => $isSpecialOrder,
                'current_stock_snapshot' => $currentStock,
                'delivery_time_line' => $lineData['delivery_time_line'] ?? ($itemType === 'PRODUCT' ? ($isSpecialOrder ? '3 a 5 días hábiles' : 'Inmediata') : null),
                'notes' => $lineData['notes'] ?? null,
                'technical_activities' => $activities,
                'technical_specifications' => $specifications,
                'technical_deliverables' => $deliverables,
                'particular_conditions' => $particularConditions,
                'supply_components' => $supplyComponents,
            ]);
        }

        // Tipo de cotización deducido automáticamente si mezcla ambos mundos
        $resolvedType = match (true) {
            $hasGoods && $hasServices => 'MIXED',
            $hasServices => 'SERVICES',
            default => 'PRODUCTS',
        };

        // Regla tributaria SPOT (SUNAT Perú): aplica si hay servicios sujetos y el total equivalente en PEN > S/ 700
        $grandTotalRounded = round($grandTotal, 2);
        $exchangeRate = (float) $quotation->exchange_rate;
        $equivalentPen = $quotation->currency_code === 'USD'
            ? round($grandTotalRounded * ($exchangeRate > 0 ? $exchangeRate : 1.0), 2)
            : $grandTotalRounded;

        $explicitDetraction = array_key_exists('subject_to_detraction', $validated) && $validated['subject_to_detraction'] !== null
            ? (bool) $validated['subject_to_detraction']
            : null;

        $subjectToDetraction = $explicitDetraction !== null
            ? $explicitDetraction
            : ($hasDetractionEligibleService && $equivalentPen > self::SPOT_THRESHOLD_PEN);

        $detractionRate = $subjectToDetraction
            ? (float) ($validated['detraction_rate'] ?? ($maxDetractionRate > 0 ? $maxDetractionRate : 12.00))
            : null;

        $detractionAmount = $subjectToDetraction && $detractionRate > 0
            ? round($grandTotalRounded * ($detractionRate / 100), 2)
            : 0.0;

        $quotation->update([
            'quotation_type' => $resolvedType,
            'subtotal_amount' => round($subtotalAmount, 2),
            'supplies_subtotal' => round($suppliesSubtotal, 2),
            'services_subtotal' => round($servicesSubtotal, 2),
            'discount_amount' => round($discountTotal, 2),
            'tax_amount' => round($taxTotal, 2),
            'total_amount' => $grandTotalRounded,
            'estimated_cost_total' => round($estimatedCostTotal, 2),
            'subject_to_detraction' => $subjectToDetraction,
            'detraction_rate' => $detractionRate,
            'detraction_amount' => $detractionAmount,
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

    protected function normalizeSupplyComponents(array $components): array
    {
        $normalized = [];
        foreach ($components as $comp) {
            if (! is_array($comp)) {
                $text = trim((string) $comp);
                if ($text !== '') {
                    $normalized[] = ['product_id' => null, 'text' => $text, 'qty' => 1, 'unit' => 'UND'];
                }

                continue;
            }
            $text = trim((string) ($comp['text'] ?? ''));
            if ($text === '') {
                continue;
            }
            $normalized[] = [
                'product_id' => ! empty($comp['product_id']) ? (int) $comp['product_id'] : null,
                'text' => $text,
                'qty' => (float) ($comp['qty'] ?? 1),
                'unit' => trim((string) ($comp['unit'] ?? 'UND')) ?: 'UND',
            ];
        }

        return $normalized;
    }
}
