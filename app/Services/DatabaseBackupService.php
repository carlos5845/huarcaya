<?php

namespace App\Services;

use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Schema;
use PDO;
use RuntimeException;
use Spatie\Permission\PermissionRegistrar;
use Throwable;

class DatabaseBackupService
{
    public const BACKUP_DIRECTORY = 'app/backups';

    public const MAX_BACKUPS = 15;

    /**
     * Required core tables to confirm an uploaded SQLite file belongs to SIMAQ.
     *
     * @var list<string>
     */
    private const REQUIRED_TABLES = ['users', 'migrations', 'companies'];

    /**
     * Determine whether the active database connection is a file-based SQLite database.
     */
    public function isSqliteDesktopSupported(): bool
    {
        if (DB::getDefaultConnection() !== 'sqlite') {
            return false;
        }

        $databasePath = $this->getDatabasePath();

        return $databasePath !== '' && $databasePath !== ':memory:';
    }

    /**
     * Get the configured SQLite database file path.
     */
    public function getDatabasePath(): string
    {
        return (string) config('database.connections.sqlite.database', '');
    }

    /**
     * Get the directory where local SQLite backups are stored.
     */
    public function getBackupDirectory(): string
    {
        return storage_path(self::BACKUP_DIRECTORY);
    }

    /**
     * Return summary metadata about the current database and backup folder.
     *
     * @return array{
     *     driver: string,
     *     sqlite_supported: bool,
     *     database_path: string,
     *     database_size_bytes: int,
     *     database_size_human: string,
     *     backup_directory: string,
     *     backups_count: int,
     *     max_backups: int
     * }
     */
    public function getDatabaseInfo(): array
    {
        $driver = DB::getDefaultConnection();
        $supported = $this->isSqliteDesktopSupported();
        $dbPath = $supported ? $this->getDatabasePath() : '';
        $size = ($supported && File::exists($dbPath)) ? (int) File::size($dbPath) : 0;

        return [
            'driver' => $driver,
            'sqlite_supported' => $supported,
            'database_path' => $dbPath,
            'database_size_bytes' => $size,
            'database_size_human' => $this->formatBytes($size),
            'backup_directory' => $this->getBackupDirectory(),
            'backups_count' => count($this->listBackups()),
            'max_backups' => self::MAX_BACKUPS,
        ];
    }

    /**
     * List local SQLite backup files ordered from newest to oldest.
     *
     * @return list<array{
     *     filename: string,
     *     type: string,
     *     size_bytes: int,
     *     size_human: string,
     *     created_at: string
     * }>
     */
    public function listBackups(): array
    {
        $directory = $this->getBackupDirectory();

        if (! File::isDirectory($directory)) {
            return [];
        }

        $files = collect(File::files($directory))
            ->filter(fn (\SplFileInfo $file): bool => strtolower($file->getExtension()) === 'sqlite')
            ->sortByDesc(fn (\SplFileInfo $file): int => $file->getMTime())
            ->values();

        return $files->map(function (\SplFileInfo $file): array {
            $filename = $file->getFilename();
            $size = (int) $file->getSize();

            return [
                'filename' => $filename,
                'type' => $this->detectBackupType($filename),
                'size_bytes' => $size,
                'size_human' => $this->formatBytes($size),
                'created_at' => Carbon::createFromTimestamp($file->getMTime())->toIso8601String(),
            ];
        })->all();
    }

    /**
     * Create a consistent SQLite backup using VACUUM INTO.
     *
     * @return array{
     *     filename: string,
     *     path: string,
     *     type: string,
     *     size_bytes: int,
     *     size_human: string
     * }
     */
    public function createBackup(string $type = 'manual'): array
    {
        if (! $this->isSqliteDesktopSupported()) {
            throw new RuntimeException('El respaldo directo SQLite solo está disponible cuando SIMAQ opera con base de datos local SQLite.');
        }

        $safeType = in_array($type, ['manual', 'auto-daily', 'pre-restore', 'pre-update'], true)
            ? $type
            : 'manual';

        $directory = $this->getBackupDirectory();
        File::ensureDirectoryExists($directory);

        $timestamp = now()->format('Y-m-d_H-i-s');
        $version = preg_replace('/[^0-9A-Za-z._-]/', '', (string) config('nativephp.version', '1.0.0')) ?: '1.0.0';
        $filename = sprintf('simaq-%s-v%s-%s.sqlite', $safeType, $version, $timestamp);
        $destination = $directory.DIRECTORY_SEPARATOR.$filename;

        if (File::exists($destination)) {
            $filename = sprintf('simaq-%s-v%s-%s-%s.sqlite', $safeType, $version, $timestamp, substr(uniqid('', true), -4));
            $destination = $directory.DIRECTORY_SEPARATOR.$filename;
        }

        $escapedDestination = str_replace("'", "''", $destination);
        DB::connection('sqlite')->statement("VACUUM INTO '{$escapedDestination}'");

        $this->pruneOldBackups();

        $size = File::exists($destination) ? (int) File::size($destination) : 0;

        return [
            'filename' => $filename,
            'path' => $destination,
            'type' => $safeType,
            'size_bytes' => $size,
            'size_human' => $this->formatBytes($size),
        ];
    }

    /**
     * Ensure at least one automatic daily backup exists for today when running on SQLite.
     */
    public function ensureDailyAutoBackup(): void
    {
        if (! $this->isSqliteDesktopSupported()) {
            return;
        }

        if (! Schema::hasTable('users') || DB::table('users')->count() === 0) {
            return;
        }

        $todayPrefix = 'simaq-auto-daily-';
        $todayDate = now()->format('Y-m-d');

        foreach ($this->listBackups() as $backup) {
            if (str_starts_with($backup['filename'], $todayPrefix) && str_contains($backup['filename'], $todayDate)) {
                return;
            }
        }

        $this->createBackup('auto-daily');
    }

    /**
     * Resolve a safe absolute path to an existing backup file.
     */
    public function resolveBackupPath(string $filename): string
    {
        $sanitized = basename($filename);

        if (! preg_match('/^[A-Za-z0-9._-]+\.sqlite$/', $sanitized)) {
            throw new RuntimeException('Nombre de respaldo no válido.');
        }

        $path = $this->getBackupDirectory().DIRECTORY_SEPARATOR.$sanitized;

        if (! File::exists($path)) {
            throw new RuntimeException('El archivo de respaldo solicitado no existe.');
        }

        return $path;
    }

    /**
     * Delete a local backup file safely.
     */
    public function deleteBackup(string $filename): void
    {
        $path = $this->resolveBackupPath($filename);
        File::delete($path);
    }

    /**
     * Validate that an uploaded file is an intact SQLite database belonging to SIMAQ.
     */
    public function validateBackupFile(string $filePath): void
    {
        if (! File::exists($filePath) || File::size($filePath) < 100) {
            throw new RuntimeException('El archivo seleccionado está vacío o no es un respaldo válido.');
        }

        $handle = fopen($filePath, 'rb');
        if ($handle === false) {
            throw new RuntimeException('No se pudo leer el archivo de respaldo.');
        }

        $header = fread($handle, 16);
        fclose($handle);

        if ($header !== "SQLite format 3\0") {
            throw new RuntimeException('El archivo no tiene el formato binario válido de SQLite (.sqlite).');
        }

        $pdo = null;
        try {
            $pdo = new PDO('sqlite:'.$filePath, null, null, [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            ]);

            $integrity = $pdo->query('PRAGMA integrity_check')->fetchColumn();
            if (strtolower((string) $integrity) !== 'ok') {
                throw new RuntimeException('El respaldo SQLite está dañado (falló PRAGMA integrity_check).');
            }

            $tables = $pdo->query("SELECT name FROM sqlite_master WHERE type = 'table'")->fetchAll(PDO::FETCH_COLUMN);
            foreach (self::REQUIRED_TABLES as $requiredTable) {
                if (! in_array($requiredTable, $tables, true)) {
                    throw new RuntimeException("El archivo SQLite no corresponde a una base de datos válida de SIMAQ (falta la tabla '{$requiredTable}').");
                }
            }
        } catch (RuntimeException $e) {
            throw $e;
        } catch (Throwable $e) {
            throw new RuntimeException('No se pudo verificar la integridad del respaldo SQLite: '.$e->getMessage(), 0, $e);
        } finally {
            $pdo = null;
        }
    }

    /**
     * Restore the active SQLite database from a validated backup file, creating a safety pre-restore backup first.
     *
     * @return array{
     *     safety_backup: string,
     *     restored_at: string
     * }
     */
    public function restoreFromFile(string $sourcePath): array
    {
        if (! $this->isSqliteDesktopSupported()) {
            throw new RuntimeException('La restauración SQLite solo está disponible cuando SIMAQ opera con base de datos local SQLite.');
        }

        $this->validateBackupFile($sourcePath);

        $safetyBackup = $this->createBackup('pre-restore');
        $targetPath = $this->getDatabasePath();

        DB::disconnect('sqlite');
        DB::purge('sqlite');

        try {
            $this->removeWalSidecars($targetPath);

            if (! File::copy($sourcePath, $targetPath)) {
                throw new RuntimeException('No se pudo sobrescribir el archivo de base de datos.');
            }

            DB::reconnect('sqlite');
            Artisan::call('migrate', ['--force' => true]);
            app(PermissionRegistrar::class)->forgetCachedPermissions();
        } catch (Throwable $e) {
            DB::disconnect('sqlite');
            DB::purge('sqlite');

            if (File::exists($safetyBackup['path'])) {
                $this->removeWalSidecars($targetPath);
                File::copy($safetyBackup['path'], $targetPath);
                DB::reconnect('sqlite');
            }

            throw new RuntimeException('Error al restaurar el respaldo. Se revirtió automáticamente al estado anterior: '.$e->getMessage(), 0, $e);
        }

        return [
            'safety_backup' => $safetyBackup['filename'],
            'restored_at' => now()->toIso8601String(),
        ];
    }

    /**
     * Get metadata for the application support log file (storage/logs/laravel.log).
     *
     * @return array{
     *     exists: bool,
     *     path: string,
     *     size_bytes: int,
     *     size_human: string,
     *     updated_at: ?string
     * }
     */
    public function getLogInfo(): array
    {
        $path = storage_path('logs/laravel.log');
        $exists = File::exists($path);
        $size = $exists ? (int) File::size($path) : 0;

        return [
            'exists' => $exists,
            'path' => $path,
            'size_bytes' => $size,
            'size_human' => $this->formatBytes($size),
            'updated_at' => $exists ? Carbon::createFromTimestamp(File::lastModified($path))->toIso8601String() : null,
        ];
    }

    /**
     * Remove SQLite WAL and SHM sidecar files if present.
     */
    private function removeWalSidecars(string $databasePath): void
    {
        foreach ([$databasePath.'-wal', $databasePath.'-shm'] as $sidecar) {
            if (File::exists($sidecar)) {
                File::delete($sidecar);
            }
        }
    }

    /**
     * Keep only the most recent MAX_BACKUPS backup files.
     */
    private function pruneOldBackups(): void
    {
        $backups = $this->listBackups();

        if (count($backups) <= self::MAX_BACKUPS) {
            return;
        }

        $toDelete = array_slice($backups, self::MAX_BACKUPS);
        foreach ($toDelete as $backup) {
            $path = $this->getBackupDirectory().DIRECTORY_SEPARATOR.$backup['filename'];
            if (File::exists($path)) {
                File::delete($path);
            }
        }
    }

    /**
     * Infer backup type from filename convention.
     */
    private function detectBackupType(string $filename): string
    {
        if (str_contains($filename, 'auto-daily')) {
            return 'auto-daily';
        }
        if (str_contains($filename, 'pre-restore')) {
            return 'pre-restore';
        }
        if (str_contains($filename, 'pre-update')) {
            return 'pre-update';
        }

        return 'manual';
    }

    /**
     * Format byte count into a human-readable string.
     */
    private function formatBytes(int $bytes): string
    {
        if ($bytes <= 0) {
            return '0 B';
        }

        $units = ['B', 'KB', 'MB', 'GB'];
        $power = (int) floor(log($bytes, 1024));
        $power = min($power, count($units) - 1);

        return round($bytes / (1024 ** $power), 2).' '.$units[$power];
    }
}
