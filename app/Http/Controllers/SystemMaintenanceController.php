<?php

namespace App\Http\Controllers;

use App\Http\Requests\System\RestoreBackupRequest;
use App\Services\DatabaseBackupService;
use App\Services\DesktopUpdaterService;
use Illuminate\Http\RedirectResponse;
use Illuminate\Support\Facades\File;
use Inertia\Inertia;
use Inertia\Response;
use RuntimeException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class SystemMaintenanceController extends Controller
{
    public function __construct(
        private readonly DatabaseBackupService $backupService,
        private readonly DesktopUpdaterService $updaterService,
    ) {}

    /**
     * Display the database backup, restore, support logs, and desktop updater dashboard.
     */
    public function index(): Response
    {
        return Inertia::render('system/maintenance', [
            'database' => $this->backupService->getDatabaseInfo(),
            'backups' => $this->backupService->listBackups(),
            'logInfo' => $this->backupService->getLogInfo(),
            'updater' => $this->updaterService->getStatus(),
        ]);
    }

    /**
     * Create a new manual SQLite backup.
     */
    public function createBackup(): RedirectResponse
    {
        try {
            $backup = $this->backupService->createBackup('manual');

            return back()->with('success', "Respaldo creado correctamente: {$backup['filename']} ({$backup['size_human']}).");
        } catch (RuntimeException $e) {
            return back()->with('error', $e->getMessage());
        }
    }

    /**
     * Download an existing SQLite backup file.
     */
    public function downloadBackup(string $filename): BinaryFileResponse|RedirectResponse
    {
        try {
            $path = $this->backupService->resolveBackupPath($filename);

            return response()->download($path, basename($path), [
                'Content-Type' => 'application/x-sqlite3',
            ]);
        } catch (RuntimeException $e) {
            return back()->with('error', $e->getMessage());
        }
    }

    /**
     * Delete an existing local SQLite backup file.
     */
    public function destroyBackup(string $filename): RedirectResponse
    {
        try {
            $this->backupService->deleteBackup($filename);

            return back()->with('success', 'Respaldo eliminado correctamente.');
        } catch (RuntimeException $e) {
            return back()->with('error', $e->getMessage());
        }
    }

    /**
     * Restore the SQLite database from an uploaded backup file.
     */
    public function restoreBackup(RestoreBackupRequest $request): RedirectResponse
    {
        $uploadedFile = $request->file('backup_file');

        if ($uploadedFile === null) {
            return back()->with('error', 'No se recibió ningún archivo de respaldo.');
        }

        try {
            $result = $this->backupService->restoreFromFile($uploadedFile->getRealPath());

            return back()->with(
                'success',
                "Base de datos restaurada correctamente. Se guardó una copia de seguridad previa ({$result['safety_backup']})."
            );
        } catch (RuntimeException $e) {
            return back()->with('error', $e->getMessage());
        }
    }

    /**
     * Download the application support log file (storage/logs/laravel.log).
     */
    public function downloadLogs(): BinaryFileResponse|RedirectResponse
    {
        $logInfo = $this->backupService->getLogInfo();

        if (! $logInfo['exists'] || ! File::exists($logInfo['path'])) {
            return back()->with('error', 'Todavía no existe un archivo de registros (laravel.log).');
        }

        $downloadName = sprintf('simaq-logs-%s.log', now()->format('Y-m-d_H-i'));

        return response()->download($logInfo['path'], $downloadName, [
            'Content-Type' => 'text/plain; charset=UTF-8',
        ]);
    }

    /**
     * Trigger a manual update check against GitHub Releases.
     */
    public function checkUpdates(): RedirectResponse
    {
        try {
            $this->updaterService->checkForUpdates();

            return back()->with('success', 'Buscando actualizaciones en GitHub Releases...');
        } catch (RuntimeException $e) {
            return back()->with('error', $e->getMessage());
        }
    }

    /**
     * Trigger manual download of an available update.
     */
    public function downloadUpdate(): RedirectResponse
    {
        try {
            $this->updaterService->downloadUpdate();

            return back()->with('success', 'Descarga de actualización iniciada en segundo plano.');
        } catch (RuntimeException $e) {
            return back()->with('error', $e->getMessage());
        }
    }

    /**
     * Create a pre-update backup and quit to install the downloaded update.
     */
    public function installUpdate(): RedirectResponse
    {
        try {
            $this->updaterService->installUpdate();

            return back()->with('success', 'Respaldo previo creado. Reiniciando SIMAQ para instalar la actualización...');
        } catch (RuntimeException $e) {
            return back()->with('error', $e->getMessage());
        }
    }
}
