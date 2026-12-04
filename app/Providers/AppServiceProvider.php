<?php

namespace App\Providers;

use App\Services\DesktopUpdaterService;
use Carbon\CarbonImmutable;
use Illuminate\Auth\Events\Login;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\SQLiteConnection;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Date;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\ServiceProvider;
use Illuminate\Support\Str;
use Illuminate\Validation\Rules\Password;
use Illuminate\Validation\ValidationException;
use Laravel\Fortify\Fortify;
use Native\Desktop\Events\AutoUpdater\CheckingForUpdate;
use Native\Desktop\Events\AutoUpdater\UpdateAvailable;
use Native\Desktop\Events\AutoUpdater\UpdateCancelled;
use Native\Desktop\Events\AutoUpdater\UpdateDownloaded;
use Native\Desktop\Events\AutoUpdater\UpdateNotAvailable;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        $this->configureDefaults();

        try {
            if (\DB::connection() instanceof SQLiteConnection) {
                \DB::connection()->getPdo()->sqliteCreateFunction('unaccent', function ($str) {
                    return strtolower(Str::ascii($str));
                }, 1);
            }
        } catch (\Throwable) {
            // SQLite database file may not exist yet during package:discover or build packaging.
        }

        Builder::macro('whereLikeAccentInsensitive', function ($column, $search) {
            $connection = $this->getConnection();
            $driver = $connection->getDriverName();

            if ($driver === 'sqlite') {
                return $this->whereRaw("unaccent({$column}) LIKE unaccent(?)", [$search]);
            } elseif ($driver === 'pgsql') {
                static $hasUnaccent = null;
                if ($hasUnaccent === null) {
                    try {
                        $hasUnaccent = (bool) \DB::selectOne("SELECT 1 FROM pg_extension WHERE extname = 'unaccent'");
                    } catch (\Throwable $e) {
                        $hasUnaccent = false;
                    }
                }

                if ($hasUnaccent) {
                    return $this->whereRaw("unaccent({$column}) ILIKE unaccent(?)", [$search]);
                }

                return $this->whereRaw("{$column} ILIKE ?", [$search]);
            } else {
                return $this->where($column, 'like', "%{$search}%");
            }
        });

        Builder::macro('orWhereLikeAccentInsensitive', function ($column, $search) {
            $connection = $this->getConnection();
            $driver = $connection->getDriverName();

            if ($driver === 'sqlite') {
                return $this->orWhereRaw("unaccent({$column}) LIKE unaccent(?)", [$search]);
            } elseif ($driver === 'pgsql') {
                static $hasUnaccent = null;
                if ($hasUnaccent === null) {
                    try {
                        $hasUnaccent = (bool) \DB::selectOne("SELECT 1 FROM pg_extension WHERE extname = 'unaccent'");
                    } catch (\Throwable $e) {
                        $hasUnaccent = false;
                    }
                }

                if ($hasUnaccent) {
                    return $this->orWhereRaw("unaccent({$column}) ILIKE unaccent(?)", [$search]);
                }

                return $this->orWhereRaw("{$column} ILIKE ?", [$search]);
            } else {
                return $this->orWhere($column, 'like', "%{$search}%");
            }
        });

        Event::listen(function (Login $event) {
            if ($event->user->status !== 'ACTIVE') {
                Auth::logout();
                request()->session()->invalidate();
                request()->session()->regenerateToken();

                throw ValidationException::withMessages([
                    Fortify::username() => 'Tu cuenta se encuentra inactiva. Contacta con el administrador.',
                ]);
            }
        });

        $this->registerDesktopUpdaterListeners();
    }

    /**
     * Listen to NativePHP AutoUpdater lifecycle events and cache their latest status for the UI.
     */
    protected function registerDesktopUpdaterListeners(): void
    {
        Event::listen(CheckingForUpdate::class, function (): void {
            app(DesktopUpdaterService::class)->recordEvent('checking', [
                'message' => 'Consultando GitHub Releases...',
            ]);
        });

        Event::listen(UpdateAvailable::class, function (UpdateAvailable $event): void {
            app(DesktopUpdaterService::class)->recordEvent('available', [
                'available_version' => $event->version,
                'release_name' => $event->releaseName,
                'release_notes' => $event->releaseNotes,
                'message' => "Nueva versión v{$event->version} disponible. Descargando en segundo plano...",
            ]);
        });

        Event::listen(UpdateNotAvailable::class, function (): void {
            app(DesktopUpdaterService::class)->recordEvent('not_available', [
                'available_version' => null,
                'release_name' => null,
                'release_notes' => null,
                'message' => 'SIMAQ ya está actualizado a la última versión.',
            ]);
        });

        Event::listen(UpdateDownloaded::class, function (UpdateDownloaded $event): void {
            app(DesktopUpdaterService::class)->recordEvent('downloaded', [
                'available_version' => $event->version,
                'release_name' => $event->releaseName,
                'release_notes' => $event->releaseNotes,
                'message' => "Versión v{$event->version} descargada y lista para instalar.",
            ]);
        });

        Event::listen(UpdateCancelled::class, function (): void {
            app(DesktopUpdaterService::class)->recordEvent('cancelled', [
                'message' => 'La descarga de la actualización fue cancelada.',
            ]);
        });
    }

    /**
     * Configure default behaviors for production-ready applications.
     */
    protected function configureDefaults(): void
    {
        Date::use(CarbonImmutable::class);

        DB::prohibitDestructiveCommands(
            app()->isProduction(),
        );

        Password::defaults(fn (): ?Password => app()->isProduction()
            ? Password::min(12)
                ->mixedCase()
                ->letters()
                ->numbers()
                ->symbols()
                ->uncompromised()
            : null,
        );
    }
}
