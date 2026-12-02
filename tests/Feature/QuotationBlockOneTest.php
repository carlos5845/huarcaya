<?php

use App\Models\Branch;
use App\Models\Brand;
use App\Models\Category;
use App\Models\Company;
use App\Models\Customer;
use App\Models\Inventory;
use App\Models\Product;
use App\Models\Quotation;
use App\Models\ServiceCatalog;
use App\Models\Unit;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;

uses(RefreshDatabase::class);

beforeEach(function () {
    $this->companyA = Company::create([
        'uuid' => (string) Str::uuid(),
        'name' => 'Empresa A',
        'business_name' => 'EMPRESA A S.A.C.',
        'document_type' => 'RUC',
        'document_number' => '20601112221',
        'status' => 'ACTIVE',
    ]);

    $this->companyB = Company::create([
        'uuid' => (string) Str::uuid(),
        'name' => 'Empresa B',
        'business_name' => 'EMPRESA B S.A.C.',
        'document_type' => 'RUC',
        'document_number' => '20601112222',
        'status' => 'ACTIVE',
    ]);

    $this->branchA = Branch::create([
        'uuid' => (string) Str::uuid(),
        'company_id' => $this->companyA->id,
        'name' => 'Sucursal Lima',
        'code' => 'LIM',
        'status' => 'ACTIVE',
    ]);

    $this->branchB = Branch::create([
        'uuid' => (string) Str::uuid(),
        'company_id' => $this->companyA->id,
        'name' => 'Sucursal Arequipa',
        'code' => 'AQP',
        'status' => 'ACTIVE',
    ]);

    $superAdminRole = Role::firstOrCreate(['name' => 'Super Admin', 'guard_name' => 'web']);
    $viewQuotations = Permission::firstOrCreate(['name' => 'view_quotations', 'guard_name' => 'web']);
    $sellerRole = Role::firstOrCreate(['name' => 'Vendedor Cotizaciones', 'guard_name' => 'web']);
    $sellerRole->givePermissionTo($viewQuotations);

    $this->admin = User::factory()->create([
        'company_id' => $this->companyA->id,
        'default_branch_id' => $this->branchA->id,
        'must_change_password' => false,
    ]);
    $this->admin->assignRole($superAdminRole);

    $this->sellerBranchA = User::factory()->create([
        'company_id' => $this->companyA->id,
        'default_branch_id' => $this->branchA->id,
        'must_change_password' => false,
    ]);
    $this->sellerBranchA->assignRole($sellerRole);
    $this->sellerBranchA->branches()->attach($this->branchA->id);

    $this->otherCompanyUser = User::factory()->create([
        'company_id' => $this->companyB->id,
        'must_change_password' => false,
    ]);
    $this->otherCompanyUser->assignRole($sellerRole);

    $brand = Brand::create([
        'uuid' => (string) Str::uuid(),
        'company_id' => $this->companyA->id,
        'name' => 'FURUKAWA',
        'normalized_name' => 'furukawa',
        'status' => 'ACTIVE',
    ]);

    $category = Category::create([
        'uuid' => (string) Str::uuid(),
        'company_id' => $this->companyA->id,
        'name' => 'FIBRA OPTICA',
        'normalized_name' => 'fibra optica',
        'status' => 'ACTIVE',
    ]);

    $unit = Unit::create([
        'uuid' => (string) Str::uuid(),
        'company_id' => $this->companyA->id,
        'code' => 'NIU',
        'name' => 'Unidad',
        'symbol' => 'UND',
        'allows_decimals' => false,
        'status' => 'ACTIVE',
    ]);

    $this->product = Product::create([
        'uuid' => (string) Str::uuid(),
        'company_id' => $this->companyA->id,
        'brand_id' => $brand->id,
        'category_id' => $category->id,
        'unit_id' => $unit->id,
        'internal_code' => 'FO-OM4-80',
        'primary_reference' => 'FO-OM4-80',
        'normalized_reference' => 'fo-om4-80',
        'name' => 'FIBRA OPTICA OM4 12 HILOS',
        'normalized_name' => 'fibra optica om4 12 hilos',
        'product_type' => 'STANDARD',
        'status' => 'ACTIVE',
    ]);

    Inventory::create([
        'uuid' => (string) Str::uuid(),
        'branch_id' => $this->branchA->id,
        'product_id' => $this->product->id,
        'physical_quantity' => 5,
        'reserved_quantity' => 0,
        'available_quantity' => 5,
        'average_cost' => 180.50,
    ]);

    $this->customer = Customer::create([
        'uuid' => (string) Str::uuid(),
        'company_id' => $this->companyA->id,
        'document_type' => 'RUC',
        'document_number' => '20556677889',
        'legal_name' => 'TELECOMUNICACIONES DEL SUR S.A.C.',
        'status' => 'ACTIVE',
    ]);
});

test('quotation enforces multi-branch policy, real inventory cost, edit lock on APPROVED and immutable revisions', function () {
    // 1. Create quotation in Branch A
    $response = $this->actingAs($this->sellerBranchA)->post('/quotations', [
        'branch_id' => $this->branchA->id,
        'customer_id' => $this->customer->id,
        'operation_date' => now()->toDateString(),
        'validity_days' => 15,
        'currency_code' => 'PEN',
        'exchange_rate' => 3.80,
        'tax_mode' => 'INCLUDED',
        'lines' => [
            [
                'product_id' => $this->product->id,
                'quantity' => 2,
                'unit_price' => 300.00,
                'discount_amount' => 0,
            ],
        ],
    ]);

    $response->assertRedirect();
    $quotation = Quotation::with('lines')->firstOrFail();

    expect($quotation->revision)->toBe(1)
        ->and($quotation->lines)->toHaveCount(1)
        ->and($quotation->lines->first()->product_reference_snapshot)->toBe('FO-OM4-80')
        ->and((float) $quotation->lines->first()->unit_cost_base)->toEqual(180.50)
        ->and((float) $quotation->estimated_cost_total)->toEqual(361.00)
        ->and($quotation->lines->first()->accounting_account_code)->toBe('70111');

    // 2. Edit while PENDING works
    $this->actingAs($this->sellerBranchA)->put("/quotations/{$quotation->id}", [
        'branch_id' => $this->branchA->id,
        'customer_id' => $this->customer->id,
        'operation_date' => now()->toDateString(),
        'validity_days' => 30,
        'currency_code' => 'PEN',
        'exchange_rate' => 3.80,
        'tax_mode' => 'INCLUDED',
        'lines' => [
            [
                'product_id' => $this->product->id,
                'quantity' => 3,
                'unit_price' => 300.00,
            ],
        ],
    ])->assertRedirect(route('quotations.show', $quotation->id));

    expect((float) $quotation->fresh()->total_amount)->toEqual(900.00);

    // 3. Approve quotation -> direct edit MUST be blocked (403)
    $this->actingAs($this->sellerBranchA)
        ->patch("/quotations/{$quotation->id}/status", ['status' => 'APPROVED'])
        ->assertRedirect();

    $this->actingAs($this->sellerBranchA)
        ->put("/quotations/{$quotation->id}", [
            'branch_id' => $this->branchA->id,
            'customer_id' => $this->customer->id,
            'operation_date' => now()->toDateString(),
            'validity_days' => 30,
            'currency_code' => 'PEN',
            'tax_mode' => 'INCLUDED',
            'lines' => [['product_id' => $this->product->id, 'quantity' => 1, 'unit_price' => 300]],
        ])
        ->assertForbidden();

    // 4. Create immutable revision R2
    $this->actingAs($this->sellerBranchA)
        ->post("/quotations/{$quotation->id}/revision")
        ->assertRedirect();

    $revision = Quotation::with('lines')->where('parent_quotation_id', $quotation->id)->firstOrFail();
    expect($revision->revision)->toBe(2)
        ->and($revision->quotation_number)->toBe("{$quotation->quotation_number}-R2")
        ->and($revision->status)->toBe('PENDING')
        ->and($revision->lines)->toHaveCount(1);

    // 5. Multi-branch isolation: Branch A seller CANNOT view/print/revise Branch B quotation
    $branchBQuotation = Quotation::create([
        'uuid' => (string) Str::uuid(),
        'company_id' => $this->companyA->id,
        'branch_id' => $this->branchB->id,
        'customer_id' => $this->customer->id,
        'series' => 'COT-002',
        'correlative' => '000001',
        'revision' => 1,
        'quotation_number' => 'COT-002-000001',
        'operation_date' => now(),
        'valid_until_date' => now()->addDays(15)->toDateString(),
        'validity_days' => 15,
        'currency_code' => 'PEN',
        'exchange_rate' => 1,
        'subtotal_amount' => 100,
        'tax_amount' => 18,
        'total_amount' => 118,
        'tax_mode' => 'PLUS_TAX',
        'status' => 'PENDING',
        'customer_name_snapshot' => $this->customer->legal_name,
        'created_by' => $this->admin->id,
    ]);

    $this->actingAs($this->sellerBranchA)->get("/quotations/{$branchBQuotation->id}")->assertForbidden();
    $this->actingAs($this->sellerBranchA)->get("/quotations/{$branchBQuotation->id}/print/a4")->assertForbidden();
    $this->actingAs($this->sellerBranchA)->post("/quotations/{$branchBQuotation->id}/revision")->assertForbidden();

    // 6. Case-insensitive search & branch-scoped metrics in index
    $this->actingAs($this->admin)
        ->get("/quotations?branch_id={$this->branchA->id}&search=telecomunicaciones")
        ->assertOk()
        ->assertInertia(fn ($page) => $page
            ->where('quotations.total', 2)
            ->where('metrics.total', 2)
            ->where('metrics.pending', 2)
        );
});

test('non-superadmin quotation user can manage ServiceCatalog including ad-hoc creation and offline sync', function () {
    // 1. Non-superadmin seller with view_quotations can create service (both Inertia & JSON "al vuelo")
    $jsonRes = $this->actingAs($this->sellerBranchA)->postJson('/services', [
        'name' => 'Tendido de Fibra Óptica y Reconexión',
        'category' => 'Instalación',
        'description' => 'Instalación en ductería y fusión de hilos',
        'default_unit' => 'Tramo',
        'reference_price' => 250.00,
        'accounting_account_code' => '70411',
        'subject_to_detraction' => true,
        'detraction_rate' => 12.00,
        'default_cost_breakdown' => [
            'labor' => 80,
            'transport' => 20,
            'consumables' => 15,
            'others' => 5,
        ],
        'default_activities' => [
            ['text' => 'Identificación del recorrido'],
            ['text' => 'Fusión de hilos y pruebas funcionales'],
        ],
        'default_specifications' => [
            ['key' => 'Tipo de fibra', 'value' => 'OM4'],
        ],
        'default_deliverables' => ['Informe de certificación'],
        'default_conditions' => 'Requiere acceso a ducterías.',
    ]);

    $jsonRes->assertCreated();
    $service = ServiceCatalog::firstOrFail();

    expect($service->code)->toBe('SER-001')
        ->and((float) $service->estimated_unit_cost)->toEqual(120.00)
        ->and($service->accounting_account_code)->toBe('70411')
        ->and($service->subject_to_detraction)->toBeTrue()
        ->and($service->default_activities)->toHaveCount(2);

    // 2. Search API works case-insensitively
    $this->actingAs($this->sellerBranchA)
        ->getJson('/api/services/search?q=tendido')
        ->assertOk()
        ->assertJsonCount(1)
        ->assertJsonPath('0.code', 'SER-001');

    // 3. Company isolation: user from Company B gets 403 updating/deleting Company A service
    $this->actingAs($this->otherCompanyUser)
        ->put("/services/{$service->id}", [
            'name' => 'Hack',
            'default_unit' => 'Servicio',
            'reference_price' => 1,
        ])
        ->assertForbidden();

    // 4. Offline catalog endpoint includes service_catalogs
    $this->actingAs($this->sellerBranchA)
        ->getJson('/api/v1/sync/catalog')
        ->assertOk()
        ->assertJsonCount(1, 'service_catalogs')
        ->assertJsonPath('service_catalogs.0.code', 'SER-001');
});
