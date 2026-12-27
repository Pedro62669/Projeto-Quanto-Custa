<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A biblioteca do berço: desenhos inteiros e produtos com medida, para reusar.
 *
 * O orçamento guarda a própria cópia do desenho (`quotes.cradle_layout`), sem
 * vínculo com esta tabela: mudar ou apagar um item daqui não altera nenhuma
 * proposta.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('cradle_presets', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $table->string('kind', 20)->comment('cradle = berço inteiro; product = só um produto');
            $table->string('name', 80);
            $table->json('data');
            $table->timestamps();

            // Salvar com o mesmo nome é substituir, e não criar um gêmeo.
            $table->unique(['tenant_id', 'kind', 'name']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('cradle_presets');
    }
};
