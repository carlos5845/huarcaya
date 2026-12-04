<?php

use App\Models\PaymentMethod;
use App\Models\User;
use App\Services\DesktopBootstrapService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Spatie\Permission\Models\Role;

uses(RefreshDatabase::class);

test('DesktopBootstrapService initializes a clean production SQLite database idempotently without demo users', function () {
    expect(User::count())->toBe(0);

    $service = app(DesktopBootstrapService::class);

    // First launch seeds roles, Super Admin, and payment methods
    expect($service->ensureInitialized())->toBeTrue();

    $initialUsers = User::count();
    $initialRoles = Role::count();
    $initialMethods = PaymentMethod::count();

    expect($initialUsers)->toBe(1)
        ->and($initialRoles)->toBeGreaterThan(0)
        ->and($initialMethods)->toBeGreaterThan(0);

    // Second launch is a complete no-op (idempotent)
    expect($service->ensureInitialized())->toBeFalse()
        ->and(User::count())->toBe($initialUsers)
        ->and(Role::count())->toBe($initialRoles)
        ->and(PaymentMethod::count())->toBe($initialMethods);
});
