<?php

declare(strict_types=1);

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Model;

/**
 * Um item da biblioteca do berço.
 *
 * Em `cradle` os dados são `cradle_type`, `cradle_height_ratio` e
 * `cradle_layout`, como no orçamento. Em `product`, o formato, as medidas e a
 * folga, como num recorte sem posição.
 *
 * @property string $kind
 * @property array<string, mixed> $data
 */
class CradlePreset extends Model
{
    use BelongsToTenant;

    public const CRADLE = 'cradle';

    public const PRODUCT = 'product';

    protected $fillable = ['tenant_id', 'kind', 'name', 'data'];

    protected function casts(): array
    {
        return ['data' => 'array'];
    }
}
