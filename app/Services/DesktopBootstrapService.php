<?php

namespace App\Services;

use App\Models\User;
use Database\Seeders\AdminUserSeeder;
use Database\Seeders\PaymentMethodSeeder;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;

class DesktopBootstrapService
{
    /**
     * Inicializa de forma idempotente una base de datos limpia de producción
     * al primer arranque de la aplicación de escritorio NativePHP (sin datos demo).
     */
    public function ensureInitialized(): bool
    {
        try {
            if (! Schema::hasTable('users')) {
                return false;
            }

            if (User::query()->exists()) {
                return false;
            }

            Artisan::call('db:seed', ['--class' => RolesAndPermissionsSeeder::class, '--force' => true]);
            Artisan::call('db:seed', ['--class' => AdminUserSeeder::class, '--force' => true]);
            Artisan::call('db:seed', ['--class' => PaymentMethodSeeder::class, '--force' => true]);

            return true;
        } catch (\Throwable $e) {
            Log::error('[DesktopBootstrap] Error inicializando base de datos limpia: '.$e->getMessage());

            return false;
        }
    }
}
