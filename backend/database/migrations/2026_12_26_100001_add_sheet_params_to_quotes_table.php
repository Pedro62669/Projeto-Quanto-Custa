<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * As escolhas de corte e revestimento, e o material de cada peça.
 *
 * JSON e não colunas: cada modelo dos documentos de cálculo tem a própria lista
 * de parâmetros, e uma coluna por campo encheria a tabela de nulos. Ninguém
 * consulta por eles; servem para reabrir o orçamento como foi feito.
 *
 * Null = tudo no padrão do documento.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('quotes', function (Blueprint $table) {
            $table->json('sheet_params')->nullable()->after('neck_height_mm');
        });
    }

    public function down(): void
    {
        Schema::table('quotes', function (Blueprint $table) {
            $table->dropColumn('sheet_params');
        });
    }
};
