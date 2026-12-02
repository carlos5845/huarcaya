<?php

namespace App\Policies;

use App\Models\Quotation;
use App\Models\User;

class QuotationPolicy
{
    /**
     * Determina si el usuario pertenece a la misma empresa y tiene acceso a la sucursal de la cotización.
     */
    protected function canAccessBranch(User $user, int $companyId, int $branchId): bool
    {
        if ((int) $user->company_id !== $companyId) {
            return false;
        }

        if ($user->hasRole('Super Admin')) {
            return true;
        }

        $allowedIds = $user->branches()
            ->where('branches.company_id', $user->company_id)
            ->where('branches.status', 'ACTIVE')
            ->pluck('branches.id')
            ->toArray();

        if (empty($allowedIds) && $user->default_branch_id) {
            $allowedIds = [(int) $user->default_branch_id];
        }

        return in_array($branchId, array_map('intval', $allowedIds), true);
    }

    protected function hasQuotationPermission(User $user): bool
    {
        return $user->hasRole('Super Admin')
            || $user->can('view_quotations')
            || $user->can('view_sales');
    }

    public function viewAny(User $user): bool
    {
        return $this->hasQuotationPermission($user);
    }

    public function view(User $user, Quotation $quotation): bool
    {
        return $this->hasQuotationPermission($user)
            && $this->canAccessBranch($user, (int) $quotation->company_id, (int) $quotation->branch_id);
    }

    public function create(User $user): bool
    {
        return $this->hasQuotationPermission($user);
    }

    /**
     * Solo las cotizaciones en estado PENDING pueden editarse directamente.
     * Las APPROVED y CONVERTED son de solo lectura (deben usar Crear Revisión).
     */
    public function update(User $user, Quotation $quotation): bool
    {
        if (! $this->view($user, $quotation)) {
            return false;
        }

        return in_array($quotation->status, ['DRAFT', 'PENDING'], true);
    }

    public function updateStatus(User $user, Quotation $quotation): bool
    {
        if (! $this->view($user, $quotation)) {
            return false;
        }

        return $quotation->status !== 'CONVERTED';
    }

    public function duplicate(User $user, Quotation $quotation): bool
    {
        return $this->view($user, $quotation);
    }

    public function convert(User $user, Quotation $quotation): bool
    {
        return $this->view($user, $quotation);
    }

    public function print(User $user, Quotation $quotation): bool
    {
        return $this->view($user, $quotation);
    }
}
