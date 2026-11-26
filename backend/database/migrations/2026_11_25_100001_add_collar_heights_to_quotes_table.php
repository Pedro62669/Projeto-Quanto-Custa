<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * As duas alturas da família do colarinho, guardadas como o usuário informou.
 *
 * Mesma razão das medidas da tampa: null é AUTOMÁTICO, e precisa continuar
 * sendo depois de gravado, para o orçamento reabrir no mesmo modo — e a ficha
 * técnica cortar a peça que foi vendida, não a sugerida de hoje.
 *
 *   collar_height_mm — altura total do colarinho, na caixa com colarinho;
 *   neck_height_mm   — altura do pescoço à mostra, na caixa com pescoço.
 *
 * Cada uma vale num modelo só; nos demais fica nula.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('quotes', function (Blueprint $table) {
            $table->decimal('collar_height_mm', 10, 2)->nullable()->after('lid_height_mm');
            $table->decimal('neck_height_mm', 10, 2)->nullable()->after('collar_height_mm');
        });
    }

    public function down(): void
    {
        Schema::table('quotes', function (Blueprint $table) {
            $table->dropColumn(['collar_height_mm', 'neck_height_mm']);
        });
    }
};
