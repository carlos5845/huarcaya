<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        // 1. Catálogo Maestro de Servicios (reutilizables con plantillas técnicas y contables)
        Schema::create('service_catalogs', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('company_id')->constrained()->cascadeOnDelete();
            $table->string('code', 30);
            $table->string('category', 80)->nullable();
            $table->string('name', 200);
            $table->text('description')->nullable();
            $table->string('default_unit', 40)->default('Servicio');
            $table->decimal('reference_price', 15, 4)->default(0);
            $table->decimal('estimated_unit_cost', 15, 4)->default(0);
            $table->string('accounting_account_code', 20)->default('70411');
            $table->boolean('subject_to_detraction')->default(true);
            $table->decimal('detraction_rate', 5, 2)->default(12.00);
            $table->jsonb('default_cost_breakdown')->nullable();
            $table->jsonb('default_activities')->nullable();
            $table->jsonb('default_specifications')->nullable();
            $table->jsonb('default_deliverables')->nullable();
            $table->text('default_conditions')->nullable();
            $table->boolean('is_active')->default(true);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->unique(['company_id', 'code']);
            $table->index(['company_id', 'is_active', 'category']);
        });

        // 2. Evolución retrocompatible de cabecera quotations
        Schema::table('quotations', function (Blueprint $table) {
            $table->string('quotation_type', 20)->default('PRODUCTS')->after('status');
            $table->unsignedSmallInteger('revision')->default(1)->after('correlative');
            $table->foreignId('parent_quotation_id')->nullable()->after('revision')->constrained('quotations')->nullOnDelete();
            $table->boolean('group_by_item_type')->default(true)->after('tax_mode');
            $table->boolean('subject_to_detraction')->default(false)->after('group_by_item_type');
            $table->decimal('detraction_rate', 5, 2)->nullable()->after('subject_to_detraction');
            $table->decimal('detraction_amount', 15, 6)->default(0)->after('detraction_rate');
            $table->decimal('supplies_subtotal', 15, 6)->default(0)->after('subtotal_amount');
            $table->decimal('services_subtotal', 15, 6)->default(0)->after('supplies_subtotal');
            $table->decimal('estimated_cost_total', 15, 6)->default(0)->after('total_amount');
            $table->string('warranty', 255)->nullable()->after('delivery_time');
            $table->text('exclusions')->nullable()->after('warranty');
        });

        // 3. Evolución polimórfica de quotation_lines (PRODUCT | SUPPLY | SERVICE | CUSTOM)
        Schema::table('quotation_lines', function (Blueprint $table) {
            $table->unsignedBigInteger('product_id')->nullable()->change();
            $table->string('product_reference_snapshot')->nullable()->change();
            $table->string('item_type', 20)->default('PRODUCT')->after('quotation_id');
            $table->foreignId('service_catalog_id')->nullable()->after('product_id')->constrained('service_catalogs')->nullOnDelete();
            $table->unsignedInteger('sort_order')->default(0)->after('item_type');
            $table->string('accounting_account_code', 20)->default('70111')->after('service_catalog_id');
            $table->text('description')->nullable()->after('product_name_snapshot');
            $table->jsonb('cost_breakdown')->nullable()->after('unit_cost_base');
            $table->jsonb('technical_activities')->nullable()->after('notes');
            $table->jsonb('technical_specifications')->nullable()->after('technical_activities');
            $table->jsonb('technical_deliverables')->nullable()->after('technical_specifications');
            $table->text('particular_conditions')->nullable()->after('technical_deliverables');
            $table->jsonb('supply_components')->nullable()->after('particular_conditions');

            $table->index(['quotation_id', 'item_type', 'sort_order']);
        });

        // 4. Tabla puente operativa y centro de costos de servicios (Clase 9 PCGE)
        Schema::create('service_work_orders', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('company_id')->constrained()->cascadeOnDelete();
            $table->foreignId('branch_id')->constrained()->restrictOnDelete();
            $table->foreignId('quotation_id')->constrained()->cascadeOnDelete();
            $table->foreignId('quotation_line_id')->constrained()->cascadeOnDelete();
            $table->foreignId('sale_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('customer_id')->constrained()->restrictOnDelete();
            $table->string('order_number', 50)->unique();
            $table->string('title', 255);
            $table->string('status', 20)->default('PENDING');
            $table->string('cost_center_code', 40)->nullable();
            $table->decimal('estimated_cost', 15, 6)->default(0);
            $table->decimal('actual_executed_cost', 15, 6)->default(0);
            $table->jsonb('activities_snapshot')->nullable();
            $table->jsonb('specifications_snapshot')->nullable();
            $table->jsonb('deliverables_snapshot')->nullable();
            $table->date('scheduled_date')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->text('notes')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['company_id', 'branch_id', 'status']);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::dropIfExists('service_work_orders');

        Schema::table('quotation_lines', function (Blueprint $table) {
            $table->dropIndex(['quotation_id', 'item_type', 'sort_order']);
            $table->dropConstrainedForeignId('service_catalog_id');
            $table->dropColumn([
                'item_type',
                'sort_order',
                'accounting_account_code',
                'description',
                'cost_breakdown',
                'technical_activities',
                'technical_specifications',
                'technical_deliverables',
                'particular_conditions',
                'supply_components',
            ]);
        });

        Schema::table('quotations', function (Blueprint $table) {
            $table->dropConstrainedForeignId('parent_quotation_id');
            $table->dropColumn([
                'quotation_type',
                'revision',
                'group_by_item_type',
                'subject_to_detraction',
                'detraction_rate',
                'detraction_amount',
                'supplies_subtotal',
                'services_subtotal',
                'estimated_cost_total',
                'warranty',
                'exclusions',
            ]);
        });

        Schema::dropIfExists('service_catalogs');
    }
};
