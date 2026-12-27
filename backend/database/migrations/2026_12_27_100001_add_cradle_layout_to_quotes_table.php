<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * O desenho do berço: a base e os recortes, com nome, medida e posição.
 *
 * As posições são contadas do CENTRO da base, para o berço continuar
 * centralizado quando a caixa muda de tamanho. Null = berço sem desenho.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('quotes', function (Blueprint $table) {
            $table->json('cradle_layout')->nullable()->after('cradle_height_ratio');
        });
    }

    public function down(): void
    {
        Schema::table('quotes', function (Blueprint $table) {
            $table->dropColumn('cradle_layout');
        });
    }
};
