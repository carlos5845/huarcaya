<?php

namespace App\Services;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Native\Desktop\Facades\AutoUpdater;
use RuntimeException;
use Throwable;

class DesktopUpdaterService
{
    public const CACHE_KEY = 'desktop.updater.status';

    public function __construct(
        private readonly DatabaseBackupService $backupService,
    ) {}

    /**
     * Determine whether the application is running inside NativePHP Desktop with updater enabled.
     */
    public function isUpdaterEnabled(): bool
    {
        return (bool) config('nativephp.updater.enabled', false);
    }

    /**
     * Determine whether the current PHP process was launched by NativePHP Desktop.
     */
    public function isRunningInDesktop(): bool
    {
        return (bool) env('NATIVEPHP_RUNNING', false);
    }

    /**
     * Return the current updater status and configuration summary for the UI.
     *
     * @return array{
     *     current_version: string,
     *     enabled: bool,
     *     running_in_desktop: bool,
     *     auto_download: bool,
     *     provider: string,
     *     repository: string,
     *     state: string,
     *     available_version: ?string,
     *     release_name: ?string,
     *     release_notes: ?string,
     *     checked_at: ?string,
     *     message: ?string
     * }
     */
    public function getStatus(): array
    {
        /** @var array<string, mixed> $cached */
        $cached = Cache::get(self::CACHE_KEY, []);

        $owner = (string) config('nativephp.updater.providers.github.owner', '');
        $repo = (string) config('nativephp.updater.providers.github.repo', '');

        return [
            'current_version' => (string) config('nativephp.version', '1.0.0'),
            'enabled' => $this->isUpdaterEnabled(),
            'running_in_desktop' => $this->isRunningInDesktop(),
            'auto_download' => (bool) config('nativephp.updater.auto_download', true),
            'provider' => (string) config('nativephp.updater.default', 'github'),
            'repository' => trim($owner.'/'.$repo, '/'),
            'state' => (string) ($cached['state'] ?? 'idle'),
            'available_version' => $cached['available_version'] ?? null,
            'release_name' => $cached['release_name'] ?? null,
            'release_notes' => $cached['release_notes'] ?? null,
            'checked_at' => $cached['checked_at'] ?? null,
            'message' => $cached['message'] ?? null,
        ];
    }

    /**
     * Record a NativePHP AutoUpdater lifecycle event in cache.
     *
     * @param  array<string, mixed>  $payload
     */
    public function recordEvent(string $state, array $payload = []): void
    {
        $existing = Cache::get(self::CACHE_KEY, []);

        $releaseNotes = $payload['release_notes'] ?? ($existing['release_notes'] ?? null);
        if (is_array($releaseNotes)) {
            $releaseNotes = implode("\n", array_map(
                static fn (mixed $item): string => is_array($item) ? (string) ($item['note'] ?? '') : (string) $item,
                $releaseNotes,
            ));
        }

        Cache::put(self::CACHE_KEY, [
            'state' => $state,
            'available_version' => $payload['available_version'] ?? ($existing['available_version'] ?? null),
            'release_name' => $payload['release_name'] ?? ($existing['release_name'] ?? null),
            'release_notes' => $releaseNotes,
            'checked_at' => now()->toIso8601String(),
            'message' => $payload['message'] ?? null,
        ], now()->addDays(7));
    }

    /**
     * Trigger a manual check for updates against GitHub Releases.
     */
    public function checkForUpdates(): void
    {
        if (! $this->isUpdaterEnabled()) {
            throw new RuntimeException('Las actualizaciones automáticas están desactivadas en este entorno.');
        }

        $this->recordEvent('checking', [
            'message' => 'Consultando GitHub Releases...',
        ]);

        try {
            AutoUpdater::checkForUpdates();
        } catch (Throwable $e) {
            Log::warning('Error al consultar actualizaciones de NativePHP: '.$e->getMessage());
            $this->recordEvent('error', [
                'message' => 'No se pudo consultar el servidor de actualizaciones. Verifica tu conexión a internet.',
            ]);

            throw new RuntimeException('No se pudo conectar con GitHub Releases para buscar actualizaciones.', 0, $e);
        }
    }

    /**
     * Trigger download of a detected update (used when auto_download is disabled).
     */
    public function downloadUpdate(): void
    {
        if (! $this->isUpdaterEnabled()) {
            throw new RuntimeException('Las actualizaciones automáticas están desactivadas en este entorno.');
        }

        $this->recordEvent('downloading', [
            'message' => 'Descargando nueva versión de SIMAQ...',
        ]);

        AutoUpdater::downloadUpdate();
    }

    /**
     * Create a pre-update safety backup and quit the app to install the downloaded update.
     */
    public function installUpdate(): void
    {
        if (! $this->isUpdaterEnabled()) {
            throw new RuntimeException('Las actualizaciones automáticas están desactivadas en este entorno.');
        }

        if ($this->backupService->isSqliteDesktopSupported()) {
            $this->backupService->createBackup('pre-update');
        }

        AutoUpdater::quitAndInstall();
    }
}
