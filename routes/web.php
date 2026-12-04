<?php

use App\Http\Controllers\AlertController;
use App\Http\Controllers\Api\SyncController;
use App\Http\Controllers\Auth\CheckUserController;
use App\Http\Controllers\Auth\OtpPasswordResetController;
use App\Http\Controllers\BranchController;
use App\Http\Controllers\BrandController;
use App\Http\Controllers\CategoryController;
use App\Http\Controllers\ConflictController;
use App\Http\Controllers\CustomerController;
use App\Http\Controllers\CustomerReturnController;
use App\Http\Controllers\CustomerReturnPrintController;
use App\Http\Controllers\DailyClosingController;
use App\Http\Controllers\DashboardController;
use App\Http\Controllers\InventoryAdjustmentController;
use App\Http\Controllers\InventoryController;
use App\Http\Controllers\KardexController;
use App\Http\Controllers\KardexReportController;
use App\Http\Controllers\NotificationController;
use App\Http\Controllers\ProductController;
use App\Http\Controllers\ProductImportController;
use App\Http\Controllers\ProductSettingsController;
use App\Http\Controllers\PurchaseController;
use App\Http\Controllers\QuotationController;
use App\Http\Controllers\ReceivableController;
use App\Http\Controllers\ReportController;
use App\Http\Controllers\RoleController;
use App\Http\Controllers\SaleController;
use App\Http\Controllers\SalePrintController;
use App\Http\Controllers\Settings\CompanySettingsController;
use App\Http\Controllers\SupplierController;
use App\Http\Controllers\SystemMaintenanceController;
use App\Http\Controllers\TransferController;
use App\Http\Controllers\TransferPrintController;
use App\Http\Controllers\TransferReceiptController;
use App\Http\Controllers\TransferShipmentController;
use App\Http\Controllers\UnitController;
use App\Http\Controllers\UserController;
use App\Http\Controllers\UserSessionController;
use App\Http\Controllers\UserSetupController;
use App\Models\Branch;
use App\Models\Product;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Inertia\Inertia;
use Laravel\Fortify\Features;

Route::inertia('/', 'welcome')->name('home');
Route::get('/api/v1/pwa/assets', [SyncController::class, 'getPwaAssets'])->name('pwa.assets');

Route::middleware(['auth'])->group(function () {
    Route::get('/init', function (Request $request) {
        $user = $request->user();
        if ($user->hasRole('Super Admin') || $user->can('view_dashboard')) {
            return redirect('/dashboard');
        }
        if ($user->can('view_inventory') || $user->can('view_inventory_general')) {
            return redirect('/inventory');
        }
        if ($user->can('view_sales')) {
            return redirect('/sales');
        }
        if ($user->can('view_receivables')) {
            return redirect('/receivables');
        }
        if ($user->can('view_returns')) {
            return redirect('/customer-returns');
        }
        if ($user->can('view_transfers')) {
            return redirect('/transfers');
        }
        if ($user->can('view_purchases')) {
            return redirect('/purchases');
        }
        if ($user->can('view_closings')) {
            return redirect('/closings');
        }
        if ($user->can('view_products')) {
            return redirect('/products');
        }
        if ($user->can('view_reports')) {
            return redirect('/reports');
        }
        if ($user->can('view_alerts')) {
            return redirect('/alerts');
        }
        if ($user->can('view_conflicts')) {
            return redirect('/conflicts');
        }
        if ($user->can('view_company')) {
            return redirect('/company');
        }

        return redirect('/user/profile');
    })->name('init');
    Route::middleware(['role_or_permission:Super Admin|view_dashboard'])->group(function () {
        Route::get('dashboard', [DashboardController::class, 'index'])->name('dashboard');
    });

    // Ruta necesaria para la confirmación de contraseña (Fortify views=false)
    Route::get('/user/confirm-password', function () {
        return Inertia::render('auth/confirm-password');
    })->name('password.confirm');

    // Configuración forzada en primer login
    Route::post('/user/setup-profile', [UserSetupController::class, 'store'])->name('user.setup-profile');

    // Company Management (Datos de Empresa)
    Route::middleware(['role_or_permission:Super Admin|view_company|view_branches'])->group(function () {
        Route::get('company', [CompanySettingsController::class, 'edit'])->name('company.edit');
        Route::match(['put', 'post'], 'company', [CompanySettingsController::class, 'update'])->name('company.update');
        Route::post('company/bank-accounts', [CompanySettingsController::class, 'storeBankAccount'])->name('company.bank-accounts.store');
        Route::put('company/bank-accounts/{bankAccount}', [CompanySettingsController::class, 'updateBankAccount'])->name('company.bank-accounts.update');
        Route::delete('company/bank-accounts/{bankAccount}', [CompanySettingsController::class, 'destroyBankAccount'])->name('company.bank-accounts.destroy');
    });

    // Branch Management
    Route::middleware(['role_or_permission:Super Admin|view_branches'])->group(function () {
        Route::resource('branches', BranchController::class)->except(['create', 'show', 'edit']);
    });

    // User & Role Management
    Route::middleware(['role_or_permission:Super Admin|view_users'])->group(function () {
        Route::resource('users', UserController::class)->except(['create', 'show', 'edit']);
        Route::post('roles', [RoleController::class, 'store'])->name('roles.store');
        Route::put('roles/{role}', [RoleController::class, 'update'])->name('roles.update');
        Route::delete('roles/{role}', [RoleController::class, 'destroy'])->name('roles.destroy');
        Route::get('users/{user}/sessions', [UserSessionController::class, 'index'])->name('users.sessions');
        Route::delete('users/{user}/sessions/{session}', [UserSessionController::class, 'destroy'])->name('users.sessions.destroy');

    });

    // Modules (Access controlled by Frontend and specific permissions if needed)
    // Catalog Base Parameters
    Route::middleware(['role_or_permission:Super Admin|view_products'])->group(function () {
        Route::resource('brands', BrandController::class)->except(['create', 'show', 'edit']);
        Route::resource('categories', CategoryController::class)->except(['create', 'show', 'edit']);
        Route::resource('units', UnitController::class)->except(['create', 'show', 'edit']);

    });

    Route::middleware(['role_or_permission:Super Admin|view_customers'])->group(function () {
        Route::resource('customers', CustomerController::class)->except(['create', 'show', 'edit']);

    });
    Route::middleware(['role_or_permission:Super Admin|view_suppliers'])->group(function () {
        Route::resource('suppliers', SupplierController::class)->except(['create', 'show', 'edit']);

    });

    Route::middleware(['role_or_permission:Super Admin|view_purchases'])->group(function () {
        Route::post('purchases/{purchase}/confirm', [PurchaseController::class, 'confirm'])->name('purchases.confirm');
        Route::resource('purchases', PurchaseController::class);

    });

    Route::middleware(['role_or_permission:Super Admin|view_sales|view_quotations'])->group(function () {
        Route::get('quotations/{quotation}/print/a4', [QuotationController::class, 'printA4'])->name('quotations.print.a4');
        Route::patch('quotations/{quotation}/status', [QuotationController::class, 'updateStatus'])->name('quotations.update-status');
        Route::get('quotations/{quotation}/convert-to-sale', [QuotationController::class, 'convertToSale'])->name('quotations.convert-to-sale');
        Route::resource('quotations', QuotationController::class)->except(['destroy']);
    });

    Route::middleware(['role_or_permission:Super Admin|view_sales'])->group(function () {
        Route::post('sales/{sale}/confirm', [SaleController::class, 'confirm'])->name('sales.confirm');
        Route::get('sales/{sale}/print/ticket', [SalePrintController::class, 'ticket'])->name('sales.print.ticket');
        Route::get('sales/{sale}/print/a4', [SalePrintController::class, 'a4'])->name('sales.print.a4');
        Route::resource('sales', SaleController::class);
    });

    Route::middleware(['role_or_permission:Super Admin|view_returns|view_sales'])->group(function () {
        Route::get('customer-returns/{customer_return}/print', [CustomerReturnPrintController::class, 'show'])->name('customer-returns.print');
        Route::post('customer-returns/{customer_return}/confirm', [CustomerReturnController::class, 'confirm'])->name('customer-returns.confirm');
        Route::post('customer-returns/{customer_return}/cancel', [CustomerReturnController::class, 'cancel'])->name('customer-returns.cancel');
        Route::resource('customer-returns', CustomerReturnController::class)->except(['destroy', 'edit', 'update']);
    });

    Route::middleware(['role_or_permission:Super Admin|view_receivables|view_sales'])->group(function () {
        Route::get('receivables', [ReceivableController::class, 'index'])->name('receivables.index');
        Route::get('receivables/reports/print', [ReceivableController::class, 'printReport'])->name('receivables.reports.print');
        Route::get('receivables/{receivable}', [ReceivableController::class, 'show'])->name('receivables.show');
        Route::post('receivables/{receivable}/payments', [ReceivableController::class, 'storePayment'])->name('receivables.payments.store');
        Route::post('receivables/{receivable}/payments/{payment}/cancel', [ReceivableController::class, 'cancelPayment'])->name('receivables.payments.cancel');
    });

    Route::middleware(['role_or_permission:Super Admin|view_transfers'])->group(function () {
        Route::get('transfers/{transfer}/print/internal', [TransferPrintController::class, 'internal'])->name('transfers.print.internal');
        Route::get('transfers/{transfer}/print/picking', [TransferPrintController::class, 'picking'])->name('transfers.print.picking');
        Route::get('transfers/{transfer}/print/guide', [TransferPrintController::class, 'guide'])->name('transfers.print.guide');
        Route::post('transfers/{transfer}/shipments', [TransferShipmentController::class, 'store'])->name('transfers.shipments.store');
        Route::post('transfers/{transfer}/receipts', [TransferReceiptController::class, 'store'])->name('transfers.receipts.store');
        Route::post('transfers/{transfer}/cancel', [TransferController::class, 'cancel'])->name('transfers.cancel');
        Route::resource('transfers', TransferController::class)->except(['edit', 'update', 'destroy']);

    });

    // Synchronization Conflicts Tray
    Route::middleware(['role_or_permission:Super Admin|view_conflicts'])->group(function () {
        Route::get('conflicts', [ConflictController::class, 'index'])->name('conflicts.index');
        Route::get('conflicts/{conflict}', [ConflictController::class, 'show'])->name('conflicts.show');
        Route::post('conflicts/{conflict}/reject', [ConflictController::class, 'reject'])->name('conflicts.reject');
        Route::post('conflicts/{conflict}/correct', [ConflictController::class, 'correct'])->name('conflicts.correct');
        Route::post('conflicts/{conflict}/force', [ConflictController::class, 'force'])->name('conflicts.force');
    });

    // Daily Closings (Arqueo y Cierre Diario)
    Route::middleware(['role_or_permission:Super Admin|view_closings'])->group(function () {
        Route::get('closings', [DailyClosingController::class, 'index'])->name('closings.index');
        Route::get('closings/create', [DailyClosingController::class, 'create'])->name('closings.create');
        Route::post('closings', [DailyClosingController::class, 'store'])->name('closings.store');
        Route::get('closings/{closing}', [DailyClosingController::class, 'show'])->name('closings.show');
        Route::get('closings/{closing}/print', [DailyClosingController::class, 'printTicket'])->name('closings.print');
    });

    // System Alerts (Centro de Alertas)
    Route::middleware(['role_or_permission:Super Admin|view_alerts'])->group(function () {
        Route::get('alerts', [AlertController::class, 'index'])->name('alerts.index');
        Route::post('alerts/{alert}/read', [AlertController::class, 'markAsRead'])->name('alerts.read');
        Route::post('alerts/read-all', [AlertController::class, 'markAllAsRead'])->name('alerts.readAll');
        Route::post('alerts/refresh', [AlertController::class, 'refresh'])->name('alerts.refresh');
    });

    // Reports Center (Centro de Reportes)
    Route::middleware(['role_or_permission:Super Admin|view_reports'])->group(function () {
        Route::get('reports', [ReportController::class, 'index'])->name('reports.index');
        Route::get('reports/export/{type}', [ReportController::class, 'exportExcel'])->name('reports.export');
        Route::get('reports/print/{type}', [ReportController::class, 'printReport'])->name('reports.print');
    });

    // Products Catalog
    Route::middleware(['role_or_permission:Super Admin|view_products'])->group(function () {
        Route::get('products/search', [ProductController::class, 'search'])->name('products.search');
        Route::post('products/check-similarity', [ProductController::class, 'checkSimilarity'])->name('products.check-similarity');
        Route::resource('products', ProductController::class);

    });

    Route::middleware(['role_or_permission:Super Admin|view_import'])->group(function () {
        Route::get('catalog/import', [ProductImportController::class, 'index'])->name('catalog.import');
        Route::get('catalog/import/template', [ProductImportController::class, 'downloadTemplate'])->name('catalog.import.template');
        Route::post('catalog/import/preview', [ProductImportController::class, 'preview'])->name('catalog.import.preview');
        Route::post('catalog/import', [ProductImportController::class, 'store'])->name('catalog.import.store');
        Route::get('catalog/import/batches/{batch}/errors', [ProductImportController::class, 'downloadErrors'])->name('catalog.import.errors');

    });

    Route::middleware(['role_or_permission:Super Admin|view_inventory|view_inventory_general'])->group(function () {
        Route::get('inventory', [InventoryController::class, 'index'])->name('inventory.index');

    });
    Route::middleware(['role_or_permission:Super Admin|view_kardex'])->group(function () {
        Route::get('kardex', [KardexController::class, 'index'])->name('kardex.index');
        Route::get('kardex/export/excel', [KardexReportController::class, 'exportExcel'])->name('kardex.export.excel');
        Route::get('kardex/export/ple', [KardexReportController::class, 'exportPle'])->name('kardex.export.ple');
    });

    Route::middleware(['role_or_permission:Super Admin|view_inventory|view_inventory_general'])->group(function () {
        Route::post('inventory/adjustments/{adjustment}/confirm', [InventoryAdjustmentController::class, 'confirm'])->name('inventory.adjustments.confirm');
        Route::resource('inventory/adjustments', InventoryAdjustmentController::class)->names('inventory.adjustments');

    });

    Route::middleware(['role_or_permission:Super Admin|view_products'])->group(function () {
        // Product Settings
        Route::post('products/{product}/prices', [ProductSettingsController::class, 'storePrice'])->name('products.prices.store');
        Route::delete('products/{product}/prices/{price}', [ProductSettingsController::class, 'destroyPrice'])->name('products.prices.destroy');

        Route::post('products/{product}/min-prices', [ProductSettingsController::class, 'storeMinPrice'])->name('products.min-prices.store');
        Route::delete('products/{product}/min-prices/{price}', [ProductSettingsController::class, 'destroyMinPrice'])->name('products.min-prices.destroy');

        Route::post('products/{product}/min-stocks', [ProductSettingsController::class, 'storeMinStock'])->name('products.min-stocks.store');
        Route::delete('products/{product}/min-stocks/{stock}', [ProductSettingsController::class, 'destroyMinStock'])->name('products.min-stocks.destroy');
        Route::post('products/{product}/quick-adjust-stock', [ProductSettingsController::class, 'quickAdjustStock'])->name('products.quick-adjust-stock');

        Route::post('products/{product}/kit-components', [ProductSettingsController::class, 'syncKitComponents'])->name('products.kit-components.sync');

    });

    Route::get('/api/notifications/unread', [NotificationController::class, 'unread'])->name('notifications.unread');
    Route::post('/api/notifications/{id}/read', [NotificationController::class, 'markAsRead'])->name('notifications.read');
    Route::post('/api/notifications/read-all', [NotificationController::class, 'markAllAsRead'])->name('notifications.readAll');

    // Offline Sync Endpoints
    Route::get('/api/v1/sync/ping', [SyncController::class, 'ping'])->name('sync.ping');
    Route::get('/api/v1/sync/catalog', [SyncController::class, 'getCatalog'])->name('sync.catalog');
    Route::post('/api/v1/sync/batch', [SyncController::class, 'syncBatch'])->name('sync.batch');

    // System Maintenance: Database Backups, Support Logs & Desktop Auto-Updater (Super Admin only)
    Route::middleware(['role:Super Admin'])->prefix('system/maintenance')->name('system.maintenance.')->group(function () {
        Route::get('/', [SystemMaintenanceController::class, 'index'])->name('index');
        Route::post('/backups', [SystemMaintenanceController::class, 'createBackup'])->name('backups.store');
        Route::get('/backups/{filename}', [SystemMaintenanceController::class, 'downloadBackup'])->name('backups.download');
        Route::delete('/backups/{filename}', [SystemMaintenanceController::class, 'destroyBackup'])->name('backups.destroy');
        Route::post('/restore', [SystemMaintenanceController::class, 'restoreBackup'])->name('restore');
        Route::get('/logs', [SystemMaintenanceController::class, 'downloadLogs'])->name('logs.download');
        Route::post('/updater/check', [SystemMaintenanceController::class, 'checkUpdates'])->name('updater.check');
        Route::post('/updater/download', [SystemMaintenanceController::class, 'downloadUpdate'])->name('updater.download');
        Route::post('/updater/install', [SystemMaintenanceController::class, 'installUpdate'])->name('updater.install');
    });

});

require __DIR__.'/settings.php';

Route::post('/auth/check-dni', CheckUserController::class);
Route::post('/auth/forgot-password-question', [OtpPasswordResetController::class, 'requestQuestion']);
Route::post('/auth/reset-password-otp', [OtpPasswordResetController::class, 'resetPassword']);

Route::middleware('guest')->group(function () {
    Route::inertia('/login', 'auth/login')->name('login');
    Route::inertia('/forgot-password', 'auth/forgot-password')->name('password.request');
    if (Features::enabled(Features::twoFactorAuthentication())) {
        Route::inertia('/two-factor-challenge', 'auth/two-factor-challenge')->name('two-factor.login');
    }

});
