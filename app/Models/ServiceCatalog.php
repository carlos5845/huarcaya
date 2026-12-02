<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class ServiceCatalog extends Model
{
    use HasFactory;

    protected $fillable = [
        'uuid',
        'company_id',
        'code',
        'category',
        'name',
        'description',
        'default_unit',
        'reference_price',
        'estimated_unit_cost',
        'accounting_account_code',
        'subject_to_detraction',
        'detraction_rate',
        'default_cost_breakdown',
        'default_activities',
        'default_specifications',
        'default_deliverables',
        'default_conditions',
        'is_active',
        'created_by',
    ];

    protected function casts(): array
    {
        return [
            'reference_price' => 'decimal:2',
            'estimated_unit_cost' => 'decimal:2',
            'subject_to_detraction' => 'boolean',
            'detraction_rate' => 'decimal:2',
            'default_cost_breakdown' => 'array',
            'default_activities' => 'array',
            'default_specifications' => 'array',
            'default_deliverables' => 'array',
            'is_active' => 'boolean',
        ];
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function quotationLines(): HasMany
    {
        return $this->hasMany(QuotationLine::class);
    }

    /**
     * Genera el siguiente código correlativo SER-001 para la empresa.
     */
    public static function nextCodeForCompany(int $companyId): string
    {
        $last = static::where('company_id', $companyId)
            ->where('code', 'like', 'SER-%')
            ->orderByDesc('id')
            ->lockForUpdate()
            ->first();

        $nextNum = 1;
        if ($last && preg_match('/SER-(\d+)/i', $last->code, $matches)) {
            $nextNum = ((int) $matches[1]) + 1;
        } else {
            $count = static::where('company_id', $companyId)->count();
            $nextNum = $count + 1;
        }

        return sprintf('SER-%03d', $nextNum);
    }
}
