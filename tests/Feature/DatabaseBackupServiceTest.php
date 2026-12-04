<?php

use App\Models\Company;
use App\Models\User;
use App\Services\DatabaseBackupService;
use Database\Seeders\AdminUserSeeder;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabaseState;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;

afterEach(function () {
    $backupDir = app(DatabaseBackupService::class)->getBackupDirectory();
    if (File::isDirectory($backupDir)) {
        foreach (File::glob($backupDir.'/simaq-*.sqlite') as $file) {
            File::delete($file);
        }
    }
});

it('creates, lists, downloads, validates, restores, and deletes real sqlite backups safely', function () {
    $tempDbPath = storage_path('framework/testing/simaq-backup-test-'.uniqid().'.sqlite');
    File::ensureDirectoryExists(dirname($tempDbPath));
    File::put($tempDbPath, '');

    $originalDbConfig = config('database.connections.sqlite.database');

    try {
        while (DB::connection('sqlite')->transactionLevel() > 0) {
            DB::connection('sqlite')->rollBack();
        }

        config(['database.connections.sqlite.database' => $tempDbPath]);
        DB::purge('sqlite');
        DB::reconnect('sqlite');

        Artisan::call('migrate', ['--force' => true]);
        $this->seed(RolesAndPermissionsSeeder::class);
        $this->seed(AdminUserSeeder::class);

        $company = Company::firstOrFail();
        $admin = User::where('dni', '12345678')->firstOrFail();

        // 1. Create manual backup via HTTP
        $this->actingAs($admin)
            ->post(route('system.maintenance.backups.store'))
            ->assertRedirect()
            ->assertSessionHas('success');

        $service = app(DatabaseBackupService::class);
        $backups = $service->listBackups();
        expect($backups)->toHaveCount(1);

        $backupFilename = $backups[0]['filename'];
        $backupPath = $service->resolveBackupPath($backupFilename);

        // 2. Download backup
        $this->actingAs($admin)
            ->get(route('system.maintenance.backups.download', $backupFilename))
            ->assertOk()
            ->assertDownload($backupFilename);

        // 3. Reject invalid (non-SQLite) file on restore
        $fakeFile = UploadedFile::fake()->createWithContent('corrupt.sqlite', 'NOT A SQLITE DATABASE FILE');
        $this->actingAs($admin)
            ->post(route('system.maintenance.restore'), [
                'backup_file' => $fakeFile,
                'password' => 'password123',
            ])
            ->assertRedirect()
            ->assertSessionHas('error');

        // 4. Reject wrong Super Admin password
        $validUpload = new UploadedFile($backupPath, $backupFilename, 'application/x-sqlite3', null, true);
        $this->actingAs($admin)
            ->post(route('system.maintenance.restore'), [
                'backup_file' => $validUpload,
                'password' => 'wrong-password',
            ])
            ->assertSessionHasErrors('password');

        // 5. Mutate DB (add a temporary user), then restore from valid backup
        $extraUser = User::factory()->create([
            'company_id' => $company->id,
            'status' => 'ACTIVE',
        ]);
        expect(User::count())->toBe(2);

        $copyForUpload = storage_path('framework/testing/upload-'.uniqid().'.sqlite');
        File::copy($backupPath, $copyForUpload);
        $restoreUpload = new UploadedFile($copyForUpload, $backupFilename, 'application/x-sqlite3', null, true);

        $this->actingAs($admin)
            ->post(route('system.maintenance.restore'), [
                'backup_file' => $restoreUpload,
                'password' => 'password123',
            ])
            ->assertRedirect()
            ->assertSessionHas('success');

        // After restore, the extra user created after the backup must no longer exist
        expect(User::whereKey($extraUser->id)->exists())->toBeFalse();
        expect(User::count())->toBe(1);

        // A pre-restore safety backup should now also exist
        $afterBackups = collect($service->listBackups());
        expect($afterBackups->contains(fn (array $b): bool => $b['type'] === 'pre-restore'))->toBeTrue();

        // 6. Delete backup
        $this->actingAs($admin)
            ->delete(route('system.maintenance.backups.destroy', $backupFilename))
            ->assertRedirect()
            ->assertSessionHas('success');

        File::delete($copyForUpload);
    } finally {
        DB::disconnect('sqlite');
        DB::purge('sqlite');
        config(['database.connections.sqlite.database' => $originalDbConfig]);
        DB::reconnect('sqlite');
        RefreshDatabaseState::$migrated = false;

        foreach ([$tempDbPath, $tempDbPath.'-wal', $tempDbPath.'-shm'] as $file) {
            if (File::exists($file)) {
                File::delete($file);
            }
        }
    }
});
