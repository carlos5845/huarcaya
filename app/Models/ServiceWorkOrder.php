<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ServiceWorkOrder extends Model
{
    use HasFactory;

    protected $fillable = [
        'uuid',
        'company_id',
        'branch_id',
        'quotation_id',
        'quotation_line_id',
        'sale_id',
        'customer_id',
        'order_number',
        'title',
        'status',
        'cost_center_code',
        'estimated_cost',
        'actual_executed_cost',
        'activities_snapshot',
        'specifications_snapshot',
        'deliverables_snapshot',
        'scheduled_date',
        'completed_at',
        'notes',
        'created_by',
    ];

    protected function casts(): array
    {
        return [
            'estimated_cost' => 'decimal:2',
            'actual_executed_cost' => 'decimal:2',
            'activities_snapshot' => 'array',
            'specifications_snapshot' => 'array',
            'deliverables_snapshot' => 'array',
            'scheduled_date' => 'date',
            'completed_at' => 'datetime',
        ];
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    public function quotation(): BelongsTo
    {
        return $this->belongsTo(Quotation::class);
    }

    public function quotationLine(): BelongsTo
    {
        return $this->belongsTo(QuotationLine::class);
    }

    public function sale(): BelongsTo
    {
        return $this->belongsTo(Sale::class);
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public static function nextOrderNumberForBranch(int $branchId): string
    {
        $prefix = sprintf('OT-%03d', $branchId);
        $last = static::where('branch_id', $branchId)
            ->where('order_number', 'like', "{$prefix}-%")
            ->orderByDesc('id')
            ->lockForUpdate()
            ->first();

        $nextNum = 1;
        if ($last && preg_match('/-(\d+)$/', $last->order_number, $matches)) {
            $nextNum = ((int) $matches[1]) + 1;
        }

        return sprintf('%s-%06d', $prefix, $nextNum);
    }
}
