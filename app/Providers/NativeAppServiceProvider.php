<?php

namespace App\Providers;

use App\Services\DatabaseBackupService;
use App\Services\DesktopBootstrapService;
use Illuminate\Support\Facades\Log;
use Native\Desktop\Contracts\ProvidesPhpIni;
use Native\Desktop\Facades\Window;
use Throwable;

class NativeAppServiceProvider implements ProvidesPhpIni
{
    /**
     * Executed once the native application has been booted.
     * Initializes a clean production SQLite database on first launch, runs daily backup, and opens the main window.
     */
    public function boot(): void
    {
        app(DesktopBootstrapService::class)->ensureInitialized();

        try {
            app(DatabaseBackupService::class)->ensureDailyAutoBackup();
        } catch (Throwable $e) {
            Log::warning('No se pudo generar el respaldo automático diario al iniciar SIMAQ: '.$e->getMessage());
        }

        Window::open()
            ->id('main')
            ->title('SIMAQ — Sistema Empresarial Multi-Sucursal')
            ->width(1366)
            ->height(800)
            ->minWidth(1024)
            ->minHeight(680)
            ->maximized()
            ->rememberState();
    }

    /**
     * Return an array of php.ini directives to be set.
     */
    public function phpIni(): array
    {
        return [
            'memory_limit' => '512M',
            'max_execution_time' => '120',
            'upload_max_filesize' => '25M',
            'post_max_size' => '25M',
        ];
    }
}
