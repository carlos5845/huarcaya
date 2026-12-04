<?php

use App\Models\Company;
use App\Models\User;
use App\Services\DesktopUpdaterService;
use Database\Seeders\AdminUserSeeder;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\File;
use Native\Desktop\Events\AutoUpdater\UpdateAvailable;
use Native\Desktop\Events\AutoUpdater\UpdateDownloaded;

uses(RefreshDatabase::class);

beforeEach(function () {
    $this->seed(RolesAndPermissionsSeeder::class);
    $this->seed(AdminUserSeeder::class);
    Cache::forget(DesktopUpdaterService::CACHE_KEY);
});

it('forbids non super admin users from accessing system maintenance', function () {
    $company = Company::firstOrFail();
    $cashier = User::factory()->create([
        'company_id' => $company->id,
        'status' => 'ACTIVE',
    ]);
    $cashier->assignRole('Cajero');

    $this->actingAs($cashier)
        ->get(route('system.maintenance.index'))
        ->assertForbidden();

    $this->actingAs($cashier)
        ->post(route('system.maintenance.backups.store'))
        ->assertForbidden();
});

it('allows super admin to view system maintenance dashboard', function () {
    $admin = User::where('dni', '12345678')->firstOrFail();

    $this->actingAs($admin)
        ->get(route('system.maintenance.index'))
        ->assertOk()
        ->assertInertia(fn ($page) => $page
            ->component('system/maintenance')
            ->has('database')
            ->has('backups')
            ->has('logInfo')
            ->has('updater')
        );
});

it('downloads support logs when laravel.log exists', function () {
    $admin = User::where('dni', '12345678')->firstOrFail();

    $logPath = storage_path('logs/laravel.log');
    if (! File::exists($logPath)) {
        File::ensureDirectoryExists(dirname($logPath));
        File::put($logPath, "[test] SIMAQ log entry\n");
    }

    $this->actingAs($admin)
        ->get(route('system.maintenance.logs.download'))
        ->assertOk();
});

it('tracks NativePHP AutoUpdater lifecycle events in cache for the UI', function () {
    event(new UpdateAvailable(
        version: '1.1.0',
        files: [],
        releaseDate: now()->toIso8601String(),
        releaseName: 'Mejoras de Escritorio',
        releaseNotes: 'Incluye respaldos automáticos y correcciones.',
    ));

    $status = app(DesktopUpdaterService::class)->getStatus();
    expect($status['state'])->toBe('available');
    expect($status['available_version'])->toBe('1.1.0');
    expect($status['release_name'])->toBe('Mejoras de Escritorio');

    event(new UpdateDownloaded(
        downloadedFile: 'SIMAQ-1.1.0-setup.exe',
        version: '1.1.0',
        files: [],
        releaseDate: now()->toIso8601String(),
        releaseName: 'Mejoras de Escritorio',
        releaseNotes: 'Incluye respaldos automáticos y correcciones.',
    ));

    $downloadedStatus = app(DesktopUpdaterService::class)->getStatus();
    expect($downloadedStatus['state'])->toBe('downloaded');
    expect($downloadedStatus['available_version'])->toBe('1.1.0');
});
