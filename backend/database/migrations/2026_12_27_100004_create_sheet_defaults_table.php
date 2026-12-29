<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Os padrões de fabricação da empresa, um conjunto por modelo de caixa.
 *
 * Só preenchem a caixa nova. Cada orçamento guarda as próprias escolhas em
 * `quotes.sheet_params`: mudar um padrão não altera nenhuma proposta.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('sheet_defaults', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $table->string('box_model', 40);
            $table->json('params');
            $table->timestamps();

            $table->unique(['tenant_id', 'box_model']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('sheet_defaults');
    }
};
