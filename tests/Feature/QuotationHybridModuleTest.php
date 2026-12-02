<?php

use App\Models\Branch;
use App\Models\Brand;
use App\Models\Category;
use App\Models\Company;
use App\Models\CompanyBankAccount;
use App\Models\Customer;
use App\Models\Inventory;
use App\Models\Product;
use App\Models\Quotation;
use App\Models\ServiceCatalog;
use App\Models\ServiceWorkOrder;
use App\Models\Unit;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;

uses(RefreshDatabase::class);

beforeEach(function () {
    $this->company = Company::create([
        'uuid' => (string) Str::uuid(),
        'name' => 'Inversiones Fibra Test',
        'business_name' => 'INVERSIONES FIBRA TEST S.A.C.',
        'document_type' => 'RUC',
        'document_number' => '20608887771',
        'status' => 'ACTIVE',
    ]);

    CompanyBankAccount::create([
        'company_id' => $this->company->id,
        'bank_name' => 'Banco de la Nación',
        'account_type' => 'Cuenta de Detracciones',
        'currency_code' => 'PEN',
        'account_number' => '00-000-998877',
        'beneficiary_name' => 'INVERSIONES FIBRA TEST S.A.C.',
        'is_active' => true,
    ]);

    $this->branch = Branch::create([
        'uuid' => (string) Str::uuid(),
        'company_id' => $this->company->id,
        'name' => 'Sede Principal',
        'code' => 'PRI',
        'status' => 'ACTIVE',
    ]);

    $role = Role::firstOrCreate(['name' => 'Super Admin', 'guard_name' => 'web']);
    Permission::firstOrCreate(['name' => 'view_quotations', 'guard_name' => 'web']);

    $this->user = User::factory()->create([
        'company_id' => $this->company->id,
        'default_branch_id' => $this->branch->id,
        'must_change_password' => false,
    ]);
    $this->user->assignRole($role);

    $brand = Brand::create([
        'uuid' => (string) Str::uuid(),
        'company_id' => $this->company->id,
        'name' => 'FURUKAWA',
        'normalized_name' => 'furukawa',
        'status' => 'ACTIVE',
    ]);

    $category = Category::create([
        'uuid' => (string) Str::uuid(),
        'company_id' => $this->company->id,
        'name' => 'REDES',
        'normalized_name' => 'redes',
        'status' => 'ACTIVE',
    ]);

    $unit = Unit::create([
        'uuid' => (string) Str::uuid(),
        'company_id' => $this->company->id,
        'code' => 'NIU',
        'name' => 'Unidad',
        'symbol' => 'UND',
        'allows_decimals' => false,
        'status' => 'ACTIVE',
    ]);

    $this->product = Product::create([
        'uuid' => (string) Str::uuid(),
        'company_id' => $this->company->id,
        'brand_id' => $brand->id,
        'category_id' => $category->id,
        'unit_id' => $unit->id,
        'internal_code' => 'CON-LC-01',
        'primary_reference' => 'CON-LC-01',
        'normalized_reference' => 'con-lc-01',
        'name' => 'CONECTOR LC-LC OM4',
        'normalized_name' => 'conector lc-lc om4',
        'product_type' => 'STANDARD',
        'status' => 'ACTIVE',
    ]);

    Inventory::create([
        'uuid' => (string) Str::uuid(),
        'branch_id' => $this->branch->id,
        'product_id' => $this->product->id,
        'physical_quantity' => 100,
        'reserved_quantity' => 0,
        'available_quantity' => 100,
        'average_cost' => 10.00,
    ]);

    $this->customer = Customer::create([
        'uuid' => (string) Str::uuid(),
        'company_id' => $this->company->id,
        'document_type' => 'RUC',
        'document_number' => '20554433221',
        'legal_name' => 'MINERA ANDINA S.A.C.',
        'status' => 'ACTIVE',
    ]);

    $this->serviceTemplate = ServiceCatalog::create([
        'uuid' => (string) Str::uuid(),
        'company_id' => $this->company->id,
        'code' => 'SER-001',
        'category' => 'Instalación',
        'name' => 'Tendido de Fibra Óptica',
        'description' => 'Instalación y fusión en ductería',
        'default_unit' => 'Tramo',
        'reference_price' => 200.00,
        'estimated_unit_cost' => 90.00,
        'accounting_account_code' => '70411',
        'subject_to_detraction' => true,
        'detraction_rate' => 12.00,
        'default_activities' => [
            ['order' => 1, 'text' => 'Actividad original del catálogo'],
        ],
        'default_deliverables' => ['Informe OTDR'],
        'is_active' => true,
        'created_by' => $this->user->id,
    ]);
});

test('hybrid quotation computes 701/704 subtotals, SPOT > S/700, preserves catalog snapshot, saves ad-hoc service and renders A4 without internal costs', function () {
    $response = $this->actingAs($this->user)->post('/quotations', [
        'branch_id' => $this->branch->id,
        'customer_id' => $this->customer->id,
        'operation_date' => now()->toDateString(),
        'validity_days' => 15,
        'currency_code' => 'PEN',
        'exchange_rate' => 3.80,
        'tax_mode' => 'PLUS_TAX',
        'group_by_item_type' => true,
        'warranty' => '12 meses por instalación',
        'exclusions' => 'No incluye obra civil',
        'lines' => [
            [
                'item_type' => 'PRODUCT',
                'product_id' => $this->product->id,
                'quantity' => 10,
                'unit_price' => 20.00, // base = 200, cost = 100
            ],
            [
                'item_type' => 'SUPPLY',
                'title' => 'Suministro de materiales FO',
                'unit_code' => 'Global',
                'quantity' => 1,
                'unit_price' => 500.00, // base = 500
                'unit_cost_base' => 320.00,
                'supply_components' => [
                    ['text' => 'Fibra OM4 80m', 'qty' => 1, 'unit' => 'Rollo'],
                    ['text' => 'Tubería Conduit', 'qty' => 30, 'unit' => 'Metro'],
                ],
            ],
            [
                'item_type' => 'SERVICE',
                'service_catalog_id' => $this->serviceTemplate->id,
                'title' => 'Tendido de FO y reconexión',
                'unit_code' => 'Tramo',
                'quantity' => 4,
                'unit_price' => 200.00, // base = 800, cost = 360
                'unit_cost_base' => 90.00,
                'technical_activities' => [
                    ['text' => 'Actividad modificada solo para esta cotización'],
                ],
                'technical_specifications' => [
                    ['key' => 'Hilos', 'value' => '108 hilos OM4'],
                ],
                'technical_deliverables' => ['Informe de certificación'],
            ],
            [
                'item_type' => 'CUSTOM',
                'save_to_catalog' => true,
                'service_category' => 'Certificación',
                'title' => 'Certificación OTDR de Enlaces',
                'unit_code' => 'Servicio',
                'quantity' => 1,
                'unit_price' => 500.00, // base = 500
                'unit_cost_base' => 200.00,
                'technical_activities' => [
                    ['text' => 'Medición y etiquetado de 156 hilos'],
                ],
            ],
        ],
    ]);

    $response->assertRedirect();
    $quotation = Quotation::with('lines')->firstOrFail();

    // Base imponible: 200 + 500 (bienes 701 = 700) + 800 + 500 (servicios 704 = 1300) = 2000
    // IGV (+18%) = 360, Total = 2360 (> 700 -> SPOT 12% = 283.20)
    // Costo interno estimado = 100 + 320 + 360 + 200 = 980
    expect($quotation->quotation_type)->toBe('MIXED')
        ->and((float) $quotation->supplies_subtotal)->toEqual(700.00)
        ->and((float) $quotation->services_subtotal)->toEqual(1300.00)
        ->and((float) $quotation->subtotal_amount)->toEqual(2000.00)
        ->and((float) $quotation->tax_amount)->toEqual(360.00)
        ->and((float) $quotation->total_amount)->toEqual(2360.00)
        ->and((float) $quotation->estimated_cost_total)->toEqual(980.00)
        ->and($quotation->subject_to_detraction)->toBeTrue()
        ->and((float) $quotation->detraction_rate)->toEqual(12.00)
        ->and((float) $quotation->detraction_amount)->toEqual(283.20);

    // RN06: Template in ServiceCatalog was NOT modified
    expect($this->serviceTemplate->fresh()->default_activities[0]['text'])
        ->toBe('Actividad original del catálogo');

    // Adjustment 1: CUSTOM with save_to_catalog created SER-002 automatically
    $savedCustom = ServiceCatalog::where('name', 'Certificación OTDR de Enlaces')->first();
    expect($savedCustom)->not->toBeNull()
        ->and($savedCustom->code)->toBe('SER-002')
        ->and($savedCustom->accounting_account_code)->toBe('70411');

    // Phase 5: PDF A4 renders grouped sections + SPOT + BN account and NEVER leaks internal cost
    $pdfHtml = $this->actingAs($this->user)
        ->get("/quotations/{$quotation->id}/print/a4")
        ->assertOk()
        ->getContent();

    expect($pdfHtml)->toContain('I. SUMINISTROS Y PRODUCTOS')
        ->and($pdfHtml)->toContain('II. SERVICIOS TÉCNICOS Y ALCANCE')
        ->and($pdfHtml)->toContain('AVISO SPOT (DETRACCIÓN SUNAT)')
        ->and($pdfHtml)->toContain('00-000-998877')
        ->and($pdfHtml)->toContain('Fibra OM4 80m')
        ->and($pdfHtml)->not->toContain('980.00');

    // Phase 6: Decoupled conversion creates 2 ServiceWorkOrders and redirects to sales.create for PRODUCT
    $convertRes = $this->actingAs($this->user)->get("/quotations/{$quotation->id}/convert-to-sale");
    $convertRes->assertRedirect(route('sales.create', ['from_quotation' => $quotation->id]));

    $workOrders = ServiceWorkOrder::where('quotation_id', $quotation->id)->get();
    expect($workOrders)->toHaveCount(2)
        ->and($workOrders->first()->order_number)->toStartWith('OT-');

    // Updating WorkOrder status to COMPLETED records completed_at and actual_executed_cost
    $wo = $workOrders->first();
    $this->actingAs($this->user)
        ->patch("/quotations/{$quotation->id}/work-orders/{$wo->id}", [
            'status' => 'COMPLETED',
            'actual_executed_cost' => 345.50,
            'cost_center_code' => 'CC-FO-2026',
        ])
        ->assertRedirect();

    $wo->refresh();
    expect($wo->status)->toBe('COMPLETED')
        ->and((float) $wo->actual_executed_cost)->toEqual(345.50)
        ->and($wo->cost_center_code)->toBe('CC-FO-2026')
        ->and($wo->completed_at)->not->toBeNull();
});

test('100% services quotation below S/700 disables SPOT automatically and converts directly to WorkOrders', function () {
    $this->actingAs($this->user)->post('/quotations', [
        'branch_id' => $this->branch->id,
        'customer_id' => $this->customer->id,
        'operation_date' => now()->toDateString(),
        'validity_days' => 10,
        'currency_code' => 'PEN',
        'tax_mode' => 'INCLUDED',
        'lines' => [
            [
                'item_type' => 'SERVICE',
                'service_catalog_id' => $this->serviceTemplate->id,
                'title' => 'Visita técnica puntual',
                'unit_code' => 'Servicio',
                'quantity' => 1,
                'unit_price' => 350.00, // <= 700 -> NO SPOT
                'unit_cost_base' => 100.00,
            ],
        ],
    ])->assertRedirect();

    $quotation = Quotation::firstOrFail();

    expect($quotation->quotation_type)->toBe('SERVICES')
        ->and($quotation->subject_to_detraction)->toBeFalse()
        ->and((float) $quotation->detraction_amount)->toEqual(0.0);

    // Converting 100% service quotation marks CONVERTED directly without redirecting to POS
    $this->actingAs($this->user)
        ->get("/quotations/{$quotation->id}/convert-to-sale")
        ->assertRedirect(route('quotations.show', $quotation->id));

    expect($quotation->fresh()->status)->toBe('CONVERTED')
        ->and(ServiceWorkOrder::where('quotation_id', $quotation->id)->count())->toBe(1);
});
