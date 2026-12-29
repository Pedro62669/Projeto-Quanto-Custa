<?php

declare(strict_types=1);

namespace App\Models;

use App\Enums\BoxModel;
use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Model;

/**
 * Como a empresa costuma fabricar um modelo de caixa.
 *
 * As chaves de `params` são as de `sheet_params`, sem as medidas da caixa.
 *
 * @property BoxModel $box_model
 * @property array<string, mixed> $params
 */
class SheetDefault extends Model
{
    use BelongsToTenant;

    protected $fillable = ['tenant_id', 'box_model', 'params'];

    protected function casts(): array
    {
        return ['box_model' => BoxModel::class, 'params' => 'array'];
    }
}
