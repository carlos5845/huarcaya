<?php

namespace App\Policies;

use App\Models\ServiceCatalog;
use App\Models\User;

class ServiceCatalogPolicy
{
    /**
     * Usuarios con Super Admin o permiso de cotizaciones/ventas pueden consultar y crear
     * servicios (incluyendo el guardado "al vuelo" desde el formulario de cotizaciones).
     */
    protected function hasServiceAccess(User $user): bool
    {
        return $user->hasRole('Super Admin')
            || $user->can('view_quotations')
            || $user->can('view_sales');
    }

    public function viewAny(User $user): bool
    {
        return $this->hasServiceAccess($user);
    }

    public function view(User $user, ServiceCatalog $service): bool
    {
        return $this->hasServiceAccess($user)
            && (int) $user->company_id === (int) $service->company_id;
    }

    public function create(User $user): bool
    {
        return $this->hasServiceAccess($user);
    }

    public function update(User $user, ServiceCatalog $service): bool
    {
        return $this->view($user, $service);
    }

    public function delete(User $user, ServiceCatalog $service): bool
    {
        return $this->view($user, $service);
    }
}
