<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * As linhas digitadas da ficha: mensagem, embalagens e "Outros campos" de cada
 * grupo, com material e medida escolhidos à mão. Null = nenhuma.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('quotes', function (Blueprint $table) {
            $table->json('extra_lines')->nullable()->after('cradle_layout');
        });
    }

    public function down(): void
    {
        Schema::table('quotes', function (Blueprint $table) {
            $table->dropColumn('extra_lines');
        });
    }
};
