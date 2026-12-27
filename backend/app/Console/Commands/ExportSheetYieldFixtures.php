<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Services\Pricing\PricingEngine;
use App\Services\Pricing\SheetYieldCalculator;
use Illuminate\Console\Command;

/**
 * Exporta casos de paridade do custo por folha.
 *
 * Irmão de pricing:export-fixtures e pricing:export-hour-fixtures: a conta
 * existe em PHP e em TypeScript, e as duas precisam dar o mesmo número.
 *
 * Uso: php artisan pricing:export-sheet-fixtures
 */
class ExportSheetYieldFixtures extends Command
{
    protected $signature = 'pricing:export-sheet-fixtures
                            {--path= : Caminho do JSON de saída}';

    protected $description = 'Gera os casos de paridade do custo por folha entre PHP e TypeScript';

    public function handle(SheetYieldCalculator $calculator): int
    {
        $path = $this->option('path')
            ?: base_path('../frontend/lib/pricing/__fixtures__/sheet-yield.json');

        $cases = [];

        foreach ($this->scenarios() as $name => $c) {
            $cases[] = [
                'name' => $name,
                'input' => $c,
                'expected' => $calculator->line(
                    pieceWidthMm: $c['piece_width_mm'],
                    pieceLengthMm: $c['piece_length_mm'],
                    quantityPerBox: $c['quantity_per_box'],
                    orderQuantity: $c['order_quantity'],
                    sheetWidthMm: $c['sheet_width_mm'],
                    sheetLengthMm: $c['sheet_length_mm'],
                    sheetCost: $c['sheet_cost'],
                    allowRotation: $c['allow_rotation'],
                ),
            ];
        }

        @mkdir(dirname($path), 0o755, true);
        file_put_contents($path, json_encode([
            'engine_version' => PricingEngine::VERSION,
            'generated_at' => now()->toIso8601String(),
            'cases' => $cases,
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));

        $this->info(count($cases).' casos exportados para '.realpath($path));

        return self::SUCCESS;
    }

    /** @return array<string, array<string, mixed>> */
    private function scenarios(): array
    {
        // O exemplo dos documentos: peça de 34 × 29 cm, papelão a R$ 8,22 a
        // folha, 10 caixas.
        $base = fn (array $o = []) => [
            'piece_width_mm' => 340.0,
            'piece_length_mm' => 290.0,
            'quantity_per_box' => 1,
            'order_quantity' => 10,
            'sheet_width_mm' => 1000.0,
            'sheet_length_mm' => 800.0,
            'sheet_cost' => 8.22,
            'allow_rotation' => true,
            ...$o,
        ];

        return [
            'documento-girando' => $base(),
            'documento-sem-girar' => $base(['allow_rotation' => false]),

            // Empate entre as posições: fica a original.
            'peca-quadrada' => $base(['piece_width_mm' => 220.0, 'piece_length_mm' => 220.0]),

            // A sobra da última folha não muda o custo por caixa.
            'lote-que-fecha-a-folha' => $base(['order_quantity' => 12]),
            'uma-peca-abre-outra-folha' => $base(['order_quantity' => 13]),
            'uma-caixa-so' => $base(['order_quantity' => 1]),
            'duas-pecas-por-caixa' => $base(['quantity_per_box' => 2, 'order_quantity' => 75]),

            'peca-do-tamanho-da-folha' => $base(['piece_width_mm' => 1000.0, 'piece_length_mm' => 800.0]),
            'peca-que-so-cabe-girada' => $base(['piece_width_mm' => 780.0, 'piece_length_mm' => 950.0]),
            'peca-maior-que-a-folha' => $base(['piece_width_mm' => 1200.0, 'piece_length_mm' => 300.0]),

            // Divisão que o ponto flutuante devolve como 2,9999…
            'medida-fracionada-exata' => $base([
                'piece_width_mm' => 0.1 * 3200, 'piece_length_mm' => 220.0,
                'sheet_width_mm' => 960.0, 'sheet_length_mm' => 660.0,
            ]),
            'custo-com-dizima' => $base(['order_quantity' => 7, 'sheet_cost' => 4.3725]),
            'lote-grande' => $base([
                'piece_width_mm' => 87.3, 'piece_length_mm' => 41.9,
                'quantity_per_box' => 4, 'order_quantity' => 50000, 'sheet_cost' => 7.8437,
            ]),
        ];
    }
}
