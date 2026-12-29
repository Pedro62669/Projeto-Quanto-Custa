<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Enums\BoxModel;
use App\Enums\MaterialUnit;
use App\Models\CostSetting;
use App\Models\Material;
use App\Services\Pricing\PricingEngine;
use App\Services\Pricing\PricingInput;
use Illuminate\Console\Command;

/**
 * Exporta casos de teste do motor PHP para um JSON consumido pelo motor TS.
 *
 * Este comando é a metade backend do teste de paridade. O motor duplicado
 * (PHP para gravar, TS para o preview em tempo real) é uma decisão consciente
 * de performance, mas cria o risco de os dois divergirem em silêncio depois de
 * uma alteração feita em apenas um dos lados.
 *
 * O fixture gerado aqui é a fonte de verdade: `npm run test:parity` roda o
 * motor TS contra estes casos e falha se qualquer campo divergir.
 *
 * Uso: php artisan pricing:export-fixtures
 */
class ExportPricingFixtures extends Command
{
    protected $signature = 'pricing:export-fixtures
                            {--path= : Caminho do JSON de saída}';

    protected $description = 'Gera os casos de paridade entre os motores PHP e TypeScript';

    public function handle(PricingEngine $engine): int
    {
        $path = $this->option('path')
            ?: base_path('../frontend/lib/pricing/__fixtures__/parity.json');

        $cases = [];

        foreach ($this->scenarios() as $name => $scenario) {
            $input = new PricingInput(
                material: $scenario['material'],
                settings: $scenario['settings'],
                boxModel: $scenario['boxModel'],
                widthMm: $scenario['widthMm'],
                heightMm: $scenario['heightMm'],
                depthMm: $scenario['depthMm'],
                quantity: $scenario['quantity'],
                wastePercent: $scenario['wastePercent'],
                productionMinutesPerUnit: $scenario['productionMinutes'],
                profitMarginPercent: $scenario['marginPercent'],
                pricingMode: $scenario['pricingMode'],
                lidWidthMm: $scenario['lidWidthMm'],
                lidDepthMm: $scenario['lidDepthMm'],
                lidHeightMm: $scenario['lidHeightMm'],
                companyMinuteCost: $scenario['companyMinuteCost'],
                wrapCostPerM2: $scenario['wrapCostPerM2'],
                collarWrapCostPerM2: $scenario['collarWrapCostPerM2'],
                collarHeightMm: $scenario['collarHeightMm'],
                neckHeightMm: $scenario['neckHeightMm'],
                hardware: $scenario['hardware'],
                cradle: $scenario['cradle'],
                customParts: $scenario['customParts'],
                sheetParams: $scenario['sheetParams'],
                pieceCosts: $scenario['pieceCosts'],
                extraLines: $scenario['extraLines'],
                extraCosts: $scenario['extraCosts'],
            );

            $cases[] = [
                'name' => $name,

                // Formato idêntico ao que o motor TS consome: o material é
                // achatado para cost_per_m2, como a API o entrega ao frontend.
                'material' => [
                    'cost_per_m2' => round($scenario['material']->costPerSquareMeter(), 10),
                    'thickness_mm' => $scenario['material']->thickness_mm,
                ],
                'settings' => [
                    ...$scenario['settings']->only([
                        'energy_tariff_per_kwh', 'machine_hour_rate', 'machine_power_kw',
                        'labor_hour_rate', 'overhead_percent', 'tax_percent',
                    ]),

                    /*
                     * O modo hora-empresa chega ao TS pelas configurações, e não
                     * pela spec, porque é decisão da EMPRESA e não do orçamento.
                     * `company_minute_cost` já vem resolvido — o motor local não
                     * soma despesas fixas, ele consome o número que a API somou.
                     */
                    'use_company_hour' => $scenario['companyMinuteCost'] !== null,
                    'company_minute_cost' => $scenario['companyMinuteCost'],
                ],
                'spec' => [
                    'box_model' => $scenario['boxModel']->value,
                    'width_mm' => $scenario['widthMm'],
                    'height_mm' => $scenario['heightMm'],
                    'depth_mm' => $scenario['depthMm'],
                    'quantity' => $scenario['quantity'],
                    'waste_percent' => $scenario['wastePercent'],
                    'production_minutes_per_unit' => $scenario['productionMinutes'],
                    'profit_margin_percent' => $scenario['marginPercent'],
                    'pricing_mode' => $scenario['pricingMode'],
                    'lid_width_mm' => $scenario['lidWidthMm'],
                    'lid_depth_mm' => $scenario['lidDepthMm'],
                    'lid_height_mm' => $scenario['lidHeightMm'],
                    'collar_height_mm' => $scenario['collarHeightMm'],
                    'neck_height_mm' => $scenario['neckHeightMm'],

                    // Lista de materiais: já normalizada, como a API entrega.
                    'wrap_cost_per_m2' => $scenario['wrapCostPerM2'],
                    'collar_wrap_cost_per_m2' => $scenario['collarWrapCostPerM2'],
                    'hardware' => $scenario['hardware'],
                    'cradle' => $scenario['cradle'],

                    // Peças do modelo livre: já normalizadas, como a API entrega.
                    'custom_parts' => $scenario['customParts'],

                    // Modelos por folha. Objeto, para o vazio não virar lista.
                    'sheet_params' => (object) $scenario['sheetParams'],
                    'piece_costs' => (object) $scenario['pieceCosts'],

                    'extra_lines' => $scenario['extraLines'],
                    'extra_costs' => (object) $scenario['extraCosts'],
                ],
                'expected' => $engine->calculate($input)->toArray(),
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

    /**
     * Monta a especificação de um berço, com os defaults do formulário.
     *
     * @return array<string, mixed>
     */
    private function cradle(
        string $type,
        float $costPerUnit,
        int $rows = 1,
        int $columns = 1,
        float $heightRatio = 1.0,
        float $stripThicknessMm = 0.0,
        ?array $layout = null,
        array $pieceCosts = [],
    ): array {
        return [
            'layout' => $layout,
            'piece_costs' => $pieceCosts,
            'type' => $type,
            'cost_per_unit' => $costPerUnit,
            'rows' => $rows,
            'columns' => $columns,
            'height_ratio' => $heightRatio,
            'strip_thickness_mm' => $stripThicknessMm,
        ];
    }

    /**
     * Matriz de cenários.
     *
     * Cobre cada eixo do cálculo isoladamente e depois combinados: todos os
     * modelos de caixa, as duas unidades de compra, os dois modos de
     * precificação, e os componentes que só aparecem quando ligados (rateio,
     * imposto, espessura).
     *
     * @return array<string, array<string, mixed>>
     */
    private function scenarios(): array
    {
        $base = fn (array $o = []) => [
            'material' => $this->material($o['material'] ?? []),
            'settings' => $this->settings($o['settings'] ?? []),
            'boxModel' => $o['boxModel'] ?? BoxModel::Rsc,
            'widthMm' => $o['widthMm'] ?? 300.0,
            'heightMm' => $o['heightMm'] ?? 200.0,
            'depthMm' => $o['depthMm'] ?? 150.0,
            'quantity' => $o['quantity'] ?? 100,
            'wastePercent' => $o['wastePercent'] ?? 10.0,
            'productionMinutes' => $o['productionMinutes'] ?? 2.5,
            'marginPercent' => $o['marginPercent'] ?? 30.0,
            'pricingMode' => $o['pricingMode'] ?? 'markup',
            'lidWidthMm' => $o['lidWidthMm'] ?? null,
            'lidDepthMm' => $o['lidDepthMm'] ?? null,
            'lidHeightMm' => $o['lidHeightMm'] ?? null,
            'collarHeightMm' => $o['collarHeightMm'] ?? null,
            'neckHeightMm' => $o['neckHeightMm'] ?? null,

            // null = regime de estimativa (labor_hour_rate + overhead_percent).
            'companyMinuteCost' => $o['companyMinuteCost'] ?? null,

            // Lista de materiais: null/vazio = material único, sem ferragem.
            'wrapCostPerM2' => $o['wrapCostPerM2'] ?? null,
            'collarWrapCostPerM2' => $o['collarWrapCostPerM2'] ?? null,
            'hardware' => $o['hardware'] ?? [],

            // null = caixa vazia, sem berço.
            'cradle' => $o['cradle'] ?? null,

            // vazio = qualquer modelo com geometria; só o livre usa peças.
            'customParts' => $o['customParts'] ?? [],

            // vazio = padrões do documento e materiais sem medida de folha.
            'sheetParams' => $o['sheetParams'] ?? [],
            'pieceCosts' => $o['pieceCosts'] ?? [],

            // vazio = nenhuma linha digitada.
            'extraLines' => $o['extraLines'] ?? [],
            'extraCosts' => $o['extraCosts'] ?? [],
        ];

        /** Uma peça do modelo livre, já normalizada como a API a entrega. */
        $peca = fn (
            string $role,
            float $costPerM2,
            float $wastePercent,
            float $widthMm,
            float $lengthMm,
            int $quantity,
        ) => [
            'role' => $role,
            'cost_per_m2' => $costPerM2,
            'waste_percent' => $wastePercent,
            'width_mm' => $widthMm,
            'length_mm' => $lengthMm,
            'quantity' => $quantity,
        ];

        /** Um material com folha, como o controller o entrega ao motor. */
        $folha = fn (float $valor, float $largura, float $comprimento, bool $gira = true) => [
            'cost_per_m2' => $valor / ($largura * $comprimento / 1_000_000),
            'sheet_cost' => $valor,
            'sheet_width_mm' => $largura,
            'sheet_length_mm' => $comprimento,
            'allow_rotation' => $gira,
        ];

        $papelao = $folha(8.22, 800.0, 1000.0);
        $papel = $folha(3.47, 660.0, 960.0);
        $porFolha = [
            'base_board' => $papelao, 'lid_board' => $papelao,
            ...array_fill_keys([
                'base_lining', 'base_side', 'base_side_1', 'base_side_2', 'base_side_3',
                'base_bottom', 'base_single',
                'lid_lining', 'lid_side', 'lid_side_1', 'lid_side_2', 'lid_side_3',
                'lid_top', 'lid_single',
            ], $papel),
        ];

        /** Tampa solta de 100 × 100 × 60, a do documento. */
        $solta = fn (array $o = []) => $base([
            'boxModel' => BoxModel::RigidTelescopic,
            'widthMm' => 100.0, 'heightMm' => 60.0, 'depthMm' => 100.0,
            'pieceCosts' => $porFolha,
            ...$o,
        ]);

        $camurca = $folha(67.20, 1400.0, 1000.0);

        /** Colarinho do documento: base 3, tampa 3, colarinho 4; lados desiguais. */
        $colarinho = fn (array $params = [], array $o = []) => $base([
            'boxModel' => BoxModel::RigidCollar,
            'material' => ['thickness_mm' => 1.9],
            'widthMm' => 137.5, 'heightMm' => 30.0, 'depthMm' => 102.3,
            'lidHeightMm' => 32.0, 'collarHeightMm' => 40.0,
            'sheetParams' => $params,
            'pieceCosts' => [
                ...$porFolha,
                ...array_fill_keys(['collar_board', 'collar_long_board', 'collar_short_board'], $papelao),
                ...array_fill_keys(['collar_lining', 'collar_side', 'collar_single', 'collar_strip'], $camurca),
                'collar_acetate' => $folha(12.50, 600.0, 400.0),
            ],
            ...$o,
        ]);

        /** Ímã do documento, com lados desiguais e frações. */
        $ima = fn (array $params = [], array $o = []) => $base([
            'boxModel' => BoxModel::RigidMagnet,
            'widthMm' => 200.5, 'heightMm' => 60.0, 'depthMm' => 150.3,
            'sheetParams' => $params,
            'pieceCosts' => [
                ...$porFolha,
                ...array_fill_keys([
                    'cover_closure_board', 'cover_top_board', 'cover_spine_board',
                    'cover_bottom_board', 'cover_front_board',
                ], $papelao),
                'cover_wrap' => $papel, 'cover_guard' => $camurca,
            ],
            ...$o,
        ]);

        /** Livro do documento, com as mesmas medidas da ímã. */
        $livro = fn (array $params = [], array $o = []) => $ima($params, ['boxModel' => BoxModel::RigidBook, ...$o]);

        /** Redonda do documento, com diâmetros desiguais para a oval. */
        $redonda = fn (array $params = [], array $o = []) => $base([
            'boxModel' => BoxModel::Tube,
            'widthMm' => 137.3, 'heightMm' => 80.0, 'depthMm' => 98.7, 'lidHeightMm' => 30.0,
            'sheetParams' => $params,
            'pieceCosts' => [
                ...array_fill_keys(['base_disc_board', 'base_wall_board', 'lid_disc_board', 'lid_wall_board'], $papelao),
                ...array_fill_keys([
                    'base_disc_lining', 'base_wall_lining', 'base_wall_wrap', 'base_disc_wrap',
                    'lid_disc_lining', 'lid_wall_lining', 'lid_wall_wrap', 'lid_disc_wrap',
                ], $papel),
                'collar_board' => $papelao, 'collar_strip' => $camurca,
                'collar_acetate' => $folha(12.50, 600.0, 400.0),
            ],
            ...$o,
        ]);

        /** Base 80, tampa 30, colarinho 90, como no exemplo do documento. */
        $redondaColarinho = fn (array $params = [], array $o = []) => $redonda($params, [
            'boxModel' => BoxModel::RigidRoundCollar, 'material' => ['thickness_mm' => 1.9], 'collarHeightMm' => 90.0, ...$o,
        ]);

        /** Dobrável do documento, com lados desiguais e frações. */
        $dobravel = fn (array $params = [], array $o = []) => $base([
            'boxModel' => BoxModel::RigidFoldable,
            'widthMm' => 200.5, 'heightMm' => 60.0, 'depthMm' => 150.3,
            'sheetParams' => $params,
            'pieceCosts' => [
                ...array_fill_keys([
                    'fold_side_board', 'fold_flap_board', 'cover_closure_board', 'cover_top_board',
                    'cover_spine_board', 'cover_bottom_board', 'cover_front_board',
                ], $papelao),
                ...array_fill_keys(['fold_side_wrap', 'fold_side_paper', 'cover_wrap'], $papel),
                'cover_guard' => $camurca, 'fold_tape' => $folha(30.00, 200.0, 300.0),
            ],
            ...$o,
        ]);

        /** Cesta do documento, com lados desiguais e frações. */
        $cesta = fn (array $params = [], array $o = []) => $solta([
            'boxModel' => BoxModel::RigidBasket,
            'widthMm' => 200.5, 'heightMm' => 60.0, 'depthMm' => 150.3,
            'sheetParams' => $params,
            ...$o,
        ]);

        /** Gaveteiro do documento, com lados desiguais e frações. */
        $gaveteiro = fn (array $params = [], array $o = []) => $cesta($params, ['boxModel' => BoxModel::Drawer, ...$o]);

        $placa = array_fill_keys(['plate_board'], $papelao) + ['plate_wrap' => $papel];

        /** Berço desenhado: um retângulo e um círculo, com medidas quebradas. */
        $desenho = fn (array $o = []): array => [
            'width_mm' => null, 'depth_mm' => null,
            'niches' => [
                ['id' => 'a', 'name' => 'Vinho', 'shape' => 'rect', 'width_mm' => 40.5, 'depth_mm' => 62.0, 'clearance_mm' => 3.0, 'x_mm' => -20, 'y_mm' => 0],
                ['id' => 'b', 'name' => '', 'shape' => 'circle', 'width_mm' => 28.3, 'depth_mm' => 28.3, 'clearance_mm' => 2.0, 'x_mm' => 25, 'y_mm' => 0],
            ],
            ...$o,
        ];
        $doBerco = [
            'base_board' => $papelao, 'base_lining' => $papel,
            'niche_1_board' => $papelao, 'niche_1_lining' => $papel,
            'niche_2_board' => $papelao, 'niche_2_lining' => $papel,
        ];
        $bercoDesenhado = fn (string $tipo = 'board_niche', array $layout = [], ?array $custos = null, float $altura = 0.8): array => $this->cradle(
            $tipo, costPerUnit: 5.00, heightRatio: $altura, layout: $desenho($layout), pieceCosts: $custos ?? $doBerco,
        );

        /** Uma linha digitada; o id é a posição dela na lista. */
        $digitada = fn (string $id, array $o = []): array => [
            'id' => $id, 'group' => 'other', 'kind' => 'other', 'name' => "Item {$id}",
            'length_mm' => null, 'width_mm' => null, 'quantity' => 1.0,
            ...$o,
        ];
        $modelo = fn (string $tipo, array $o = []): array => ['model' => [
            'type' => $tipo, 'length_mm' => 60.5, 'width_mm' => 120.0, 'height_mm' => 30.0, 'margin_mm' => 15.0, ...$o,
        ]];
        $extra = fn (array $o): array => [
            'cost_per_m2' => null, 'cost_per_piece' => null, 'sheet_cost' => null,
            'sheet_width_mm' => null, 'sheet_length_mm' => null, 'allow_rotation' => true, ...$o,
        ];

        // Todo regime de cobrança, todo modelo pronto e as linhas pela metade.
        $digitadas = [
            'extraLines' => [
                $digitada('folha', ['group' => 'message', 'kind' => 'paper', 'length_mm' => 290.0, 'width_mm' => 210.0]),
                $digitada('sem-giro', ['group' => 'lid', 'kind' => 'lamination', 'length_mm' => 300.0, 'width_mm' => 220.5, 'quantity' => 2.0]),
                $digitada('area', ['group' => 'message', 'kind' => 'print', 'length_mm' => 290.3, 'width_mm' => 210.7, 'quantity' => 1.5]),
                $digitada('peca', ['name' => '  ', 'quantity' => 2.0]),
                $digitada('peca-medida', ['length_mm' => 100.0, 'width_mm' => 50.0, 'quantity' => 0.333]),
                $digitada('envio', ['group' => 'packaging', 'length_mm' => 333.3, 'width_mm' => 210.0, 'quantity' => 0.05]),
                $digitada('nao-cabe', ['length_mm' => 1500.0, 'width_mm' => 700.0]),
                $digitada('sem-material', ['length_mm' => 100.0, 'width_mm' => 50.0]),
                $digitada('sem-medida', ['length_mm' => 100.0]),
                $digitada('m1', ['group' => 'base', ...$modelo('paper_base')]),
                $digitada('m2', ['group' => 'base', ...$modelo('board_cut_1')]),
                $digitada('m3', ['group' => 'plate', ...$modelo('board_cut_2')]),
                $digitada('m4', ['group' => 'cradle', ...$modelo('lining_cut_1', ['margin_mm' => 12.5])]),
                $digitada('m5', ['group' => 'collar', ...$modelo('lining_cut_2')]),
                $digitada('m6', $modelo('outer_wrap', ['times_length' => 2, 'times_width' => 1, 'top_mm' => 15.0, 'bottom_mm' => 7.5])),
                $digitada('m7', $modelo('outer_wrap')),
                $digitada('m8', $modelo('paper_base', ['height_mm' => null])),
            ],
            'extraCosts' => [
                'folha' => $extra($papel),
                'sem-giro' => $extra($folha(11.90, 660.0, 960.0, false)),
                'area' => $extra(['cost_per_m2' => 7.35]),
                'peca' => $extra(['cost_per_piece' => 0.85]),
                'peca-medida' => $extra(['cost_per_piece' => 1.27]),
                'envio' => $extra(['cost_per_piece' => 4.10, 'sheet_cost' => 4.10, 'sheet_width_mm' => 600.0, 'sheet_length_mm' => 1000.0]),
                'nao-cabe' => $extra($papel),
                'sem-material' => null,
                'sem-medida' => $extra($papel),
                'm1' => $extra($papel), 'm2' => $extra($papelao), 'm3' => $extra($papelao),
                'm4' => $extra($papel), 'm5' => $extra($papel), 'm6' => $extra($papel),
                'm7' => $extra($papel), 'm8' => $extra($papel),
            ],
        ];

        $scenarios = [
            /* Linhas digitadas: valem em qualquer modelo. */
            'digitadas-por-folha' => $solta($digitadas),
            'digitadas-em-caixa-de-envio' => $base([...$digitadas, 'quantity' => 137, 'wastePercent' => 17.5]),
            'digitadas-no-modelo-livre' => $base([
                ...$digitadas, 'boxModel' => BoxModel::Free,
                'customParts' => [$peca('structure', 3.20, 12.0, 300.0, 200.0, 1)],
            ]),
            'digitadas-com-rateio-e-imposto' => $solta([
                ...$digitadas, 'settings' => ['overhead_percent' => 12.0, 'tax_percent' => 8.0], 'cradle' => $bercoDesenhado(),
            ]),

            /* Berço desenhado, peça a peça. */
            'berco-pecas' => $solta(['cradle' => $bercoDesenhado()]),
            'berco-pecas-base-propria-e-margens' => $solta(['cradle' => $bercoDesenhado('board_niche', [
                'width_mm' => 90.0, 'depth_mm' => 88.5, 'cut_margin_mm' => 7.5, 'lining_margin_mm' => 12.0,
            ])]),
            'berco-pecas-de-papel' => $solta(['cradle' => $bercoDesenhado('paper_niche')]),
            'berco-pecas-papel-dobrado' => $solta(['cradle' => $bercoDesenhado('paper_fold', [], null, 0.5)]),
            // Sem material resolvido: papelão do berço por área, forro da caixa.
            'berco-pecas-sem-folha' => $solta(['wrapCostPerM2' => 22.50, 'cradle' => $bercoDesenhado('board_niche', [], [])]),
            'berco-pecas-sem-forro' => $solta(['cradle' => $bercoDesenhado('board_niche', [], [...$doBerco, 'base_lining' => null, 'niche_2_lining' => null])]),
            'berco-pecas-em-caixa-de-envio' => $base(['cradle' => $bercoDesenhado()]),
            'berco-pecas-redonda' => $redonda([], ['cradle' => $bercoDesenhado()]),
            'berco-pecas-oval' => $redonda(['round_shape' => 'oval'], ['cradle' => $bercoDesenhado()]),
            'berco-pecas-colarinho' => $colarinho([], ['cradle' => $bercoDesenhado()]),
            // Desenho na espuma não muda a conta por volume; sem recorte, a antiga.
            'berco-desenho-na-espuma' => $solta(['cradle' => $bercoDesenhado('foam')]),
            'berco-desenho-vazio' => $solta(['cradle' => $bercoDesenhado('board_niche', ['niches' => []])]),

            /* Placa de elevação, em modelos com e sem tampa. */
            'placa-medida' => $solta([
                'sheetParams' => ['plate_length_mm' => 90.5, 'plate_width_mm' => 70.0], 'pieceCosts' => $porFolha + $placa,
            ]),
            'placa-reducao-ganha-da-medida' => $cesta(
                ['plate_length_mm' => 50.0, 'plate_width_mm' => 40.0, 'plate_reduction_mm' => 7.5, 'plate_wrap_margin_mm' => 12.0],
                ['pieceCosts' => $porFolha + $placa],
            ),
            'placa-so-um-lado-nao-existe' => $cesta(['plate_length_mm' => 50.0]),
            'placa-dobravel-sem-folha' => $dobravel(['plate_reduction_mm' => 4.0], ['wrapCostPerM2' => 22.50]),
            // Redonda: um diâmetro só, mesmo com outra profundidade recebida.
            'placa-redonda' => $redonda(['plate_reduction_mm' => 6.0], ['depthMm' => 333.0]),
            'placa-oval' => $redonda(['round_shape' => 'oval', 'plate_reduction_mm' => 6.0]),
            'placa-redonda-colarinho' => $redondaColarinho(['plate_reduction_mm' => 6.0]),

            /* Cesta ou bandeja. */
            'cesta' => $cesta(),
            'cesta-corte-2-unico' => $cesta(['base_cut' => 2, 'base_wrap' => 'single']),
            'cesta-corte-3' => $cesta(['base_cut' => 3, 'die_cut_margin_mm' => 2.5]),
            'cesta-acabamento-antes-do-corte' => $cesta(['base_lining_margin_mm' => 0, 'die_cut_margin_mm' => 4.5]),
            'cesta-margens' => $cesta(['base_cut' => 2, 'base_lining_margin_mm' => 12.0, 'base_wrap_margin_mm' => 18.5, 'die_cut_margin_mm' => 3.0]),
            'cesta-tira-dividida' => $cesta(['base_side_parts' => [
                ['length' => 2, 'width' => 0, 'margin' => 1], ['length' => 0, 'width' => 2, 'margin' => 2],
            ]]),
            // A tampa informada precisa ser ignorada.
            'cesta-sem-folha' => $cesta([], ['pieceCosts' => [], 'wrapCostPerM2' => 22.50, 'lidHeightMm' => 40.0]),
            'cesta-alca-rebite-berco' => $cesta([], [
                'cradle' => $this->cradle('foam', costPerUnit: 850.00),
                'hardware' => [['cost_per_piece' => 1.35, 'quantity' => 2], ['cost_per_piece' => 0.08, 'quantity' => 4]],
            ]),

            /* Dobrável. */
            'dobravel-papelao' => $dobravel(),
            'dobravel-papel' => $dobravel(['fold_side' => 'paper']),
            'dobravel-sem-fecho-inferior' => $dobravel(['fold_front_mm' => 0]),
            'dobravel-rasa' => $dobravel([], ['heightMm' => 22.0]),
            'dobravel-medidas' => $dobravel([
                'fold_closure_mm' => 42.5, 'fold_front_mm' => 21.0, 'fold_flap_mm' => 47.5,
                'fold_extra_top_mm' => 7.5, 'fold_extra_bottom_mm' => 3.0, 'fold_wrap_margin_mm' => 18.0,
                'fold_gap_mm' => 6.0, 'fold_guard_reduction_mm' => 8.0, 'fold_side_extra_mm' => 3.5,
                'fold_flap_gap_mm' => 2.5, 'fold_side_wrap_margin_mm' => 12.0,
            ]),
            'dobravel-sem-folha-nem-fita' => $dobravel([], ['pieceCosts' => [], 'wrapCostPerM2' => 22.50]),
            'dobravel-berco-ferragem' => $dobravel([], [
                'cradle' => $this->cradle('foam', costPerUnit: 850.00),
                'hardware' => [['cost_per_piece' => 0.42, 'quantity' => 4]],
            ]),

            /* Redonda e oval com colarinho, por folha. */
            'redonda-colarinho-folha' => $redondaColarinho(),
            'redonda-colarinho-folha-teto' => $redondaColarinho(['round_collar_thickness_mm' => 2.7], ['collarHeightMm' => null]),
            'redonda-colarinho-folha-acetato' => $redondaColarinho(['collar_type' => 'acetate', 'round_collar_thickness_mm' => 9.0]),
            'oval-colarinho-folha' => $redondaColarinho(['round_shape' => 'oval', 'round_wrap_overlap_mm' => 23.0]),
            'oval-colarinho-folha-acetato' => $redondaColarinho(['round_shape' => 'oval', 'collar_type' => 'acetate']),
            'redonda-colarinho-folha-berco' => $redondaColarinho([], ['cradle' => $this->cradle('foam', costPerUnit: 850.00)]),
            'oval-colarinho-acetato-berco' => $redondaColarinho(
                ['round_shape' => 'oval', 'collar_type' => 'acetate'], ['cradle' => $this->cradle('foam', costPerUnit: 850.00)],
            ),

            /* Com pescoço: a altura do colarinho pedida precisa ser ignorada. */
            'redonda-pescoco-folha' => $redondaColarinho([], ['boxModel' => BoxModel::RigidRoundNeck]),
            'redonda-pescoco-folha-faixa' => $redondaColarinho([], ['boxModel' => BoxModel::RigidRoundNeck, 'neckHeightMm' => 12.5]),
            'oval-pescoco-folha-acetato' => $redondaColarinho(
                ['round_shape' => 'oval', 'collar_type' => 'acetate'], ['boxModel' => BoxModel::RigidRoundNeck, 'neckHeightMm' => 20.0],
            ),
            'redonda-pescoco-folha-berco' => $redondaColarinho([], [
                'boxModel' => BoxModel::RigidRoundNeck, 'cradle' => $this->cradle('foam', costPerUnit: 850.00),
            ]),

            /* Redonda e oval por folha. */
            'redonda-folha' => $redonda(),
            'redonda-folha-folga' => $redonda(['lid_extra_mm' => 8.5]),
            'redonda-folha-dobro' => $redonda(['round_lid_fold_count' => 2, 'round_base_fold_count' => 2]),
            'oval-folha' => $redonda(['round_shape' => 'oval']),
            'oval-folha-margens' => $redonda([
                'round_shape' => 'oval', 'round_lid_fold_mm' => 12.5, 'round_base_fold_mm' => 17.0,
                'round_lid_disc_margin_mm' => 21.0, 'round_base_disc_margin_mm' => 13.0,
                'round_disc_cut_margin_mm' => 4.0, 'round_board_overlap_mm' => 6.0, 'round_wrap_overlap_mm' => 23.0,
            ], ['lidWidthMm' => 145.0, 'lidDepthMm' => 107.7]),
            'redonda-folha-berco' => $redonda([], ['cradle' => $this->cradle('foam', costPerUnit: 850.00)]),
            'oval-folha-berco' => $redonda(['round_shape' => 'oval'], ['cradle' => $this->cradle('foam', costPerUnit: 850.00)]),

            /* Ímã por folha: as três tampas, os dois revestimentos da base e cada medida. */
            'ima-folha-4-partes' => $ima(),
            'ima-folha-3-partes' => $ima(['cover_parts' => 3]),
            'ima-folha-3-partes-unico' => $ima(['cover_parts' => 3, 'base_wrap' => 'single', 'base_cut' => 2]),
            'ima-folha-corte-3' => $ima(['base_cut' => 3]),
            // Nas outras tampas o revestimento único não existe: é ignorado.
            'ima-folha-5-partes' => $ima(['cover_parts' => 5, 'base_wrap' => 'single']),
            'ima-folha-medidas' => $ima([
                'cover_parts' => 5, 'cover_closure_mm' => 42.5, 'cover_front_mm' => 21.0, 'cover_spine_mm' => 57.5,
                'cover_extra_length_mm' => 11.0, 'cover_extra_top_mm' => 7.5, 'cover_extra_bottom_mm' => 10.0,
                'cover_wrap_margin_mm' => 18.0, 'cover_gap_mm' => 6.0, 'cover_guard_reduction_mm' => 8.0,
            ]),
            'ima-folha-raso' => $ima(['cover_parts' => 5], ['heightMm' => 22.0]),
            'ima-folha-tira-dividida' => $ima(['base_side_parts' => [
                ['length' => 1, 'width' => 1, 'margin' => 1], ['length' => 1, 'width' => 1, 'margin' => 1],
            ]]),
            'ima-folha-berco' => $ima([], [
                'cradle' => $this->cradle('foam', costPerUnit: 850.00),
                'hardware' => [['cost_per_piece' => 0.42, 'quantity' => 4]],
            ]),

            /* Livro por folha: as duas tampas, e cada medida. */
            'livro-folha-3-partes' => $livro(),
            'livro-folha-2-partes' => $livro(['book_parts' => 2]),
            'livro-folha-2-partes-unico' => $livro(['book_parts' => 2, 'base_wrap' => 'single', 'base_cut' => 3]),
            // Com tampa inferior o revestimento único não existe: é ignorado.
            'livro-folha-medidas' => $livro([
                'base_wrap' => 'single', 'base_cut' => 2, 'cover_spine_mm' => 57.5,
                'cover_extra_length_mm' => 11.0, 'book_extra_width_mm' => 7.5,
                'cover_wrap_margin_mm' => 18.0, 'cover_gap_mm' => 6.0, 'cover_guard_reduction_mm' => 8.0,
            ]),
            'livro-folha-berco-placa' => $livro(['plate_reduction_mm' => 5.0], [
                'cradle' => $this->cradle('foam', costPerUnit: 850.00),
            ]),

            /* Gaveteiro: os três cortes, os dois revestimentos e cada medida. */
            'gaveteiro' => $gaveteiro(),
            'gaveteiro-corte-1' => $gaveteiro(['shell_cut' => 1, 'base_cut' => 3]),
            'gaveteiro-corte-1-margem-zero' => $gaveteiro([
                'shell_cut' => 1, 'lid_lining_margin_mm' => 0, 'die_cut_margin_mm' => 3.5,
            ]),
            'gaveteiro-corte-2-unico' => $gaveteiro([
                'shell_cut' => 2, 'base_cut' => 2, 'base_wrap' => 'single', 'lid_wrap' => 'single', 'die_cut_margin_mm' => 2.0,
            ]),
            'gaveteiro-corte-3-margem-zero' => $gaveteiro(['lid_lining_margin_mm' => 0, 'die_cut_margin_mm' => 3.5]),
            'gaveteiro-medidas' => $gaveteiro([
                'shell_extra_length_mm' => 9.5, 'shell_extra_width_mm' => 4.0, 'shell_extra_height_mm' => 6.5,
                'base_wrap_margin_mm' => 18.0, 'lid_wrap_margin_mm' => 12.0,
                'lid_side_parts' => [['length' => 2, 'width' => 0, 'margin' => 1], ['length' => 0, 'width' => 2, 'margin' => 1]],
            ]),
            'gaveteiro-berco-placa' => $gaveteiro(['plate_reduction_mm' => 5.0], [
                'pieceCosts' => $porFolha + $placa, 'cradle' => $this->cradle('foam', costPerUnit: 850.00),
            ]),

            /* Colarinho por folha: os três tipos, e cada fórmula que o documento bifurca. */
            'colarinho-folha' => $colarinho(),
            'colarinho-folha-interno-externo' => $colarinho(['collar_wrap' => 'split']),
            'colarinho-folha-interno-margem-zero' => $colarinho([
                'collar_wrap' => 'split', 'base_lining_margin_mm' => 0.0, 'die_cut_margin_mm' => 3.0,
            ]),
            'colarinho-folha-corte-2' => $colarinho([
                'collar_wrap' => 'split', 'collar_cut' => 2, 'base_cut' => 2, 'lid_cut' => 2,
            ]),
            'colarinho-folha-corte-3' => $colarinho(['collar_type' => 'sides', 'base_cut' => 3, 'lid_cut' => 3]),
            'colarinho-folha-laterais' => $colarinho(['collar_type' => 'sides', 'collar_wrap_margin_mm' => 22.0]),
            'colarinho-folha-acetato' => $colarinho(['collar_type' => 'acetate']),
            'colarinho-folha-medidas' => $colarinho(['collar_length_mm' => 125.0, 'collar_width_mm' => 90.5]),
            'colarinho-folha-reducao' => $colarinho(['collar_reduction_mm' => 9.5]),
            /* Pescoço por folha: sugerido, pedido, e nos outros dois tipos. */
            'pescoco-folha' => $colarinho([], ['boxModel' => BoxModel::RigidNeck, 'collarHeightMm' => null]),
            'pescoco-folha-pedido' => $colarinho(['collar_wrap' => 'split'], [
                'boxModel' => BoxModel::RigidNeck, 'neckHeightMm' => 12.5,
            ]),
            'pescoco-folha-acetato' => $colarinho(['collar_type' => 'acetate'], [
                'boxModel' => BoxModel::RigidNeck, 'neckHeightMm' => 8.0,
            ]),
            'pescoco-folha-berco' => $colarinho([], [
                'boxModel' => BoxModel::RigidNeck, 'neckHeightMm' => 20.0,
                'cradle' => $this->cradle('foam', costPerUnit: 850.00),
            ]),
            // Sem altura e sem material próprio, com berço no vão que sobra.
            'colarinho-folha-automatico' => $colarinho([], ['collarHeightMm' => null, 'lidHeightMm' => null]),
            'colarinho-acetato-sem-material' => $colarinho(['collar_type' => 'acetate'], [
                'pieceCosts' => [], 'wrapCostPerM2' => 22.50, 'collarWrapCostPerM2' => 48.00,
            ]),
            'colarinho-com-berco' => $colarinho([], ['cradle' => $this->cradle('foam', costPerUnit: 850.00)]),
            'colarinho-laterais-com-berco' => $colarinho(['collar_type' => 'sides'], [
                'cradle' => $this->cradle('foam', costPerUnit: 850.00),
            ]),
            /*
             * Tampa solta por folha. Cada caso muda uma chave da ficha; os
             * irregulares existem para as peças que a caixa quadrada esconde,
             * já que nela trocar largura por comprimento não muda nada.
             */
            'solta-por-folha' => $solta(),
            'solta-irregular' => $solta(['widthMm' => 237.5, 'heightMm' => 81.3, 'depthMm' => 142.7]),
            'solta-corte-2' => $solta([
                'widthMm' => 237.5, 'depthMm' => 142.7,
                'sheetParams' => ['base_cut' => 2, 'lid_cut' => 2],
            ]),
            'solta-corte-3' => $solta([
                'widthMm' => 237.5, 'depthMm' => 142.7,
                'sheetParams' => ['base_cut' => 3, 'lid_cut' => 3],
            ]),
            'solta-corte-3-margem-zero' => $solta([
                'widthMm' => 237.5, 'depthMm' => 142.7,
                'sheetParams' => [
                    'base_cut' => 3, 'lid_cut' => 3, 'die_cut_margin_mm' => 3.5,
                    'base_lining_margin_mm' => 0, 'lid_lining_margin_mm' => 0,
                ],
            ]),
            'solta-revestimento-unico' => $solta([
                'widthMm' => 237.5, 'depthMm' => 142.7,
                'sheetParams' => ['base_wrap' => 'single', 'lid_wrap' => 'single'],
            ]),
            'solta-margens' => $solta(['sheetParams' => [
                'base_lining_margin_mm' => 12.5, 'lid_lining_margin_mm' => 7.0,
                'base_wrap_margin_mm' => 18.0, 'lid_wrap_margin_mm' => 22.0,
                'die_cut_margin_mm' => 4.0,
            ]]),
            'solta-margem-zero' => $solta(['sheetParams' => [
                'base_lining_margin_mm' => 0.0, 'lid_lining_margin_mm' => 0.0,
                'die_cut_margin_mm' => 3.0,
            ]]),
            'solta-folga-da-tampa' => $solta(['sheetParams' => ['lid_extra_mm' => 12.5]]),
            'solta-folga-zero' => $solta(['sheetParams' => ['lid_extra_mm' => 0.0]]),
            // Com a largura digitada, a folga só vale para a profundidade.
            'solta-folga-e-tampa-manual' => $solta(['lidWidthMm' => 108.0, 'sheetParams' => ['lid_extra_mm' => 9.0]]),
            'solta-tampa-manual' => $solta(['lidWidthMm' => 108.0, 'lidHeightMm' => 25.0]),
            'solta-peca-retirada' => $solta(['pieceCosts' => [
                ...$porFolha, 'base_lining' => null, 'lid_lining' => null,
            ]]),
            'solta-fibra-travada' => $solta([
                'widthMm' => 180.0, 'depthMm' => 130.0,
                'pieceCosts' => [
                    ...$porFolha,
                    'base_board' => $folha(8.22, 800.0, 1000.0, false),
                    'base_side' => $folha(3.47, 660.0, 960.0, false),
                ],
            ]),
            'solta-nao-cabe' => $solta(['widthMm' => 900.0, 'depthMm' => 700.0]),
            // A tira lateral dividida, com partes desiguais e uma vazia no meio.
            'solta-lateral-dividida' => $solta([
                'widthMm' => 337.5, 'depthMm' => 242.7,
                'sheetParams' => [
                    'base_side_parts' => [
                        ['length' => 1, 'width' => 1, 'margin' => 1],
                        ['length' => 1, 'width' => 1, 'margin' => 1],
                    ],
                    'lid_side_parts' => [
                        ['length' => 2, 'width' => 0, 'margin' => 1],
                        ['length' => 0, 'width' => 0, 'margin' => 0],
                        ['length' => 0, 'width' => 2, 'margin' => 2],
                    ],
                ],
            ]),
            // Só parte dos materiais tem folha: as duas contas na mesma caixa.
            'solta-folha-mista' => $solta([
                'wrapCostPerM2' => 22.50,
                'pieceCosts' => ['base_board' => $papelao, 'lid_board' => $papelao],
            ]),
            'solta-lote-e-perda' => $solta(['quantity' => 1750, 'wastePercent' => 45.0]),
            'rsc-padrao' => $base(),
            'modo-margin' => $base(['pricingMode' => 'margin']),

            /*
             * Modo hora-empresa: a mão de obra sai do custo do minuto e o
             * rateio percentual é ignorado.
             *
             * O caso 'hora-empresa-com-rateio-ignorado' é o que importa: manda
             * overhead_percent alto JUNTO com o modo ligado, e o resultado
             * esperado tem overhead_cost zerado. Se algum dia alguém somar os
             * dois regimes — em qualquer uma das duas linguagens — é este caso
             * que denuncia.
             */
            'hora-empresa' => $base(['companyMinuteCost' => 0.9803]),
            'hora-empresa-com-rateio-ignorado' => $base([
                'companyMinuteCost' => 0.9803,
                'settings' => ['overhead_percent' => 35.0],
            ]),
            'hora-empresa-com-imposto' => $base([
                'companyMinuteCost' => 1.1112,
                'settings' => ['tax_percent' => 8.0],
            ]),
            'hora-empresa-tempo-zero' => $base([
                'companyMinuteCost' => 0.9803,
                'productionMinutes' => 0.0,
            ]),
            'hora-empresa-minuto-caro' => $base([
                'companyMinuteCost' => 12.5,
                'productionMinutes' => 8.0,
            ]),
            'hora-empresa-modo-margin' => $base([
                'companyMinuteCost' => 0.8333,
                'pricingMode' => 'margin',
            ]),

            /*
             * Cartonagem rígida: tampa solta telescópica.
             *
             * O caso 'rigida-sem-revestimento' é o que protege a fórmula: mesmo
             * modelo, mesmo blank de cinza, revestimento null. Se algum dia
             * alguém somar a área do revestimento à da estrutura — em qualquer
             * uma das duas linguagens — este caso e o de baixo deixam de ter a
             * mesma `area_m2_per_unit` e a paridade acusa.
             */
            'rigida-sem-revestimento' => $base(['boxModel' => BoxModel::RigidTelescopic]),

            /*
             * Caixa com colarinho. Os três jeitos de revestir o colarinho:
             * com o papel da caixa (sem material próprio), com outro material
             * (camurça), e sem papel nenhum — que não cobra o colarinho.
             */
            'colarinho-revestido' => $base([
                'boxModel' => BoxModel::RigidCollar,
                'wrapCostPerM2' => 22.50,
            ]),
            'colarinho-de-camurca' => $base([
                'boxModel' => BoxModel::RigidCollar,
                'wrapCostPerM2' => 22.50,
                'collarWrapCostPerM2' => 48.00,
            ]),
            'colarinho-so-camurca' => $base([
                'boxModel' => BoxModel::RigidCollar,
                'collarWrapCostPerM2' => 48.00,
            ]),
            'colarinho-espesso' => $base([
                'boxModel' => BoxModel::RigidCollar,
                'material' => ['thickness_mm' => 2.5],
                'wrapCostPerM2' => 22.50,
                'collarWrapCostPerM2' => 48.00,
            ]),
            // Tampa rasa: a base fica alta e o colarinho sobra pouco acima dela.
            'colarinho-tampa-rasa' => $base([
                'boxModel' => BoxModel::RigidCollar,
                'wrapCostPerM2' => 22.50,
                'lidHeightMm' => 40.0,
            ]),
            // Colarinho mais baixo que o teto, mas ainda passando da base.
            'colarinho-baixo' => $base([
                'boxModel' => BoxModel::RigidCollar,
                'wrapCostPerM2' => 22.50,
                'collarHeightMm' => 230.0,
            ]),

            /*
             * Caixa com pescoço: o pescoço sugerido, um pescoço pedido, e a
             * tampa mudada junto — as três alturas dividindo a caixa fechada.
             */
            'pescoco-sugerido' => $base([
                'boxModel' => BoxModel::RigidNeck,
                'wrapCostPerM2' => 22.50,
                'collarWrapCostPerM2' => 48.00,
            ]),
            'pescoco-alto' => $base([
                'boxModel' => BoxModel::RigidNeck,
                'wrapCostPerM2' => 22.50,
                'neckHeightMm' => 45.0,
            ]),
            'pescoco-tampa-rasa-espesso' => $base([
                'boxModel' => BoxModel::RigidNeck,
                'material' => ['thickness_mm' => 2.5],
                'wrapCostPerM2' => 22.50,
                'neckHeightMm' => 20.0,
                'lidHeightMm' => 50.0,
            ]),
            // Altura de colarinho num pescoço: ignorada, o colarinho vai ao teto.
            'pescoco-ignora-colarinho' => $base([
                'boxModel' => BoxModel::RigidNeck,
                'wrapCostPerM2' => 22.50,
                'collarHeightMm' => 90.0,
            ]),

            /*
             * Redondas: copos de cinza enrolado e discos. A profundidade vem
             * diferente de propósito — tem que ser ignorada, a largura é o
             * diâmetro.
             */
            'redonda-colarinho' => $base([
                'boxModel' => BoxModel::RigidRoundCollar,
                'wrapCostPerM2' => 22.50,
                'widthMm' => 120.0, 'heightMm' => 90.0, 'depthMm' => 999.0,
            ]),
            'redonda-colarinho-camurca-baixo' => $base([
                'boxModel' => BoxModel::RigidRoundCollar,
                'material' => ['thickness_mm' => 1.9],
                'wrapCostPerM2' => 22.50,
                'collarWrapCostPerM2' => 48.00,
                'widthMm' => 150.0, 'heightMm' => 120.0, 'depthMm' => 150.0,
                'collarHeightMm' => 150.0,
            ]),
            'redonda-pescoco' => $base([
                'boxModel' => BoxModel::RigidRoundNeck,
                'wrapCostPerM2' => 22.50,
                'widthMm' => 120.0, 'heightMm' => 90.0, 'depthMm' => 120.0,
            ]),
            'redonda-pescoco-alto-tampa' => $base([
                'boxModel' => BoxModel::RigidRoundNeck,
                'material' => ['thickness_mm' => 2.5],
                'wrapCostPerM2' => 22.50,
                'collarWrapCostPerM2' => 48.00,
                'widthMm' => 200.0, 'heightMm' => 160.0, 'depthMm' => 200.0,
                'neckHeightMm' => 30.0,
                'lidHeightMm' => 50.0,
            ]),

            'colarinho-fracionado' => $base([
                'boxModel' => BoxModel::RigidCollar,
                'material' => ['thickness_mm' => 1.9],
                'wrapCostPerM2' => 22.50,
                'widthMm' => 87.3, 'heightMm' => 41.9, 'depthMm' => 132.6,
            ]),
            'rigida-revestida' => $base([
                'boxModel' => BoxModel::RigidTelescopic,
                'wrapCostPerM2' => 22.50,
            ]),
            'rigida-revestida-espessa' => $base([
                'boxModel' => BoxModel::RigidTelescopic,
                'material' => ['thickness_mm' => 2.5],
                'wrapCostPerM2' => 22.50,
            ]),
            'rigida-tampa-manual' => $base([
                'boxModel' => BoxModel::RigidTelescopic,
                'wrapCostPerM2' => 22.50,
                'lidWidthMm' => 340.0, 'lidDepthMm' => 190.0, 'lidHeightMm' => 120.0,
            ]),
            'rigida-com-imas' => $base([
                'boxModel' => BoxModel::RigidTelescopic,
                'wrapCostPerM2' => 22.50,
                'hardware' => [['cost_per_piece' => 0.42, 'quantity' => 4]],
            ]),
            // Duas linhas de ferragem: ímãs e fita de cetim, como uma caixa
            // ímã real leva. Prova que a soma percorre a lista inteira.
            'rigida-ferragem-multipla' => $base([
                'boxModel' => BoxModel::RigidTelescopic,
                'wrapCostPerM2' => 22.50,
                'hardware' => [
                    ['cost_per_piece' => 0.42, 'quantity' => 4],
                    ['cost_per_piece' => 1.85, 'quantity' => 1],
                ],
            ]),
            // Ferragem sem cartonagem rígida: um RSC com fecho. O motor não
            // deve exigir revestimento para aceitar ferragem.
            'ferragem-em-modelo-dobrado' => $base([
                'hardware' => [['cost_per_piece' => 2.10, 'quantity' => 2]],
            ]),
            /*
             * Caixa livro. O par sem-aba / com-aba é o que protege a canaleta:
             * a variação com aba tem UM painel e UMA dobradiça a mais, então o
             * cinza e o revestimento precisam subir em proporções DIFERENTES —
             * o cinza só pelo painel, o papel pelo painel e pelo vão. Quem
             * somar a canaleta no cinza faz os dois subirem igual, e o par
             * denuncia.
             */
            'livro' => $base(['boxModel' => BoxModel::RigidBook, 'wrapCostPerM2' => 22.50]),
            'livro-com-aba' => $base([
                'boxModel' => BoxModel::RigidBookFlap,
                'wrapCostPerM2' => 22.50,
            ]),
            'livro-espesso' => $base([
                'boxModel' => BoxModel::RigidBook,
                'material' => ['thickness_mm' => 2.5],
                'wrapCostPerM2' => 22.50,
            ]),
            // Espessura zero: a canaleta vira zero junto, e o modelo não pode
            // degenerar nem dividir por nada.
            'livro-sem-espessura' => $base([
                'boxModel' => BoxModel::RigidBook,
                'material' => ['thickness_mm' => 0.0],
                'wrapCostPerM2' => 22.50,
            ]),
            'livro-raso' => $base([
                'boxModel' => BoxModel::RigidBookFlap,
                'heightMm' => 25.0,
                'wrapCostPerM2' => 22.50,
            ]),
            'livro-com-imas' => $base([
                'boxModel' => BoxModel::RigidBookFlap,
                'wrapCostPerM2' => 22.50,
                'hardware' => [['cost_per_piece' => 0.42, 'quantity' => 4]],
            ]),

            /*
             * Caixa ímã. O trio prova que as três variações são GEOMÉTRICAS: a
             * aba envolvente consome mais capa que a simples, e as laterais
             * acrescentam painéis próprios com virada nas quatro bordas. Se
             * alguém as reduzir ao mesmo blank, os três casos convergem e a
             * paridade não acusa — mas os testes PHP acusam.
             */
            'ima' => $base(['boxModel' => BoxModel::RigidMagnet, 'wrapCostPerM2' => 22.50]),
            'ima-laterais' => $base([
                'boxModel' => BoxModel::RigidMagnetSide,
                'wrapCostPerM2' => 22.50,
                'hardware' => [['cost_per_piece' => 0.42, 'quantity' => 4]],
            ]),
            'ima-envolvente' => $base([
                'boxModel' => BoxModel::RigidMagnetWrap,
                'wrapCostPerM2' => 22.50,
                'hardware' => [['cost_per_piece' => 0.42, 'quantity' => 2]],
            ]),
            'ima-espesso' => $base([
                'boxModel' => BoxModel::RigidMagnetSide,
                'material' => ['thickness_mm' => 2.5],
                'wrapCostPerM2' => 22.50,
            ]),
            // Caixa rasa: a aba envolvente vira a maior fração da capa, e é
            // onde a razão de avanço sob o fundo mais pesa.
            'ima-envolvente-raso' => $base([
                'boxModel' => BoxModel::RigidMagnetWrap,
                'heightMm' => 25.0,
                'wrapCostPerM2' => 22.50,
            ]),

            /*
             * Berços. Um caso por tipo, para que cada fórmula tenha seu próprio
             * ponto fixo, mais as bordas onde a grade degenera.
             *
             * `berco-espuma` é o único volumétrico: se alguém tratá-lo como
             * área em qualquer uma das duas linguagens, o custo muda de ordem
             * de grandeza e este caso denuncia na primeira comparação.
             */
            'berco-espuma' => $base([
                'cradle' => $this->cradle('foam', costPerUnit: 850.00),
            ]),
            'berco-nicho-cartonagem' => $base([
                'cradle' => $this->cradle('board_niche', costPerUnit: 5.00),
            ]),
            'berco-nicho-papel' => $base([
                'cradle' => $this->cradle('paper_niche', costPerUnit: 3.20),
            ]),
            'berco-papel-dobrado' => $base([
                'cradle' => $this->cradle('paper_fold', costPerUnit: 3.20),
            ]),
            'berco-grade-3x4' => $base([
                'cradle' => $this->cradle('divider_grid', costPerUnit: 5.00, rows: 3, columns: 4),
            ]),
            // Grade 1×1 é "sem divisória": zero tiras, custo zero, e nada pode
            // estourar por dividir a caixa em uma parte só.
            'berco-grade-degenerada' => $base([
                'cradle' => $this->cradle('divider_grid', costPerUnit: 5.00, rows: 1, columns: 1),
            ]),
            // Grade densa numa caixa estreita: as tiras que se cruzam podem
            // consumir a largura inteira, e o comprimento não pode ir a negativo.
            'berco-grade-densa-em-caixa-estreita' => $base([
                'widthMm' => 60.0, 'depthMm' => 60.0,
                'cradle' => $this->cradle('divider_grid', costPerUnit: 5.00, rows: 8, columns: 8,
                    stripThicknessMm: 3.0),
            ]),
            'berco-meia-altura' => $base([
                'cradle' => $this->cradle('board_niche', costPerUnit: 5.00, heightRatio: 0.5),
            ]),
            // Berço numa caixa rígida com revestimento e ferragem: o caso
            // completo, onde todas as linhas da BOM coexistem.
            'berco-em-caixa-rigida-completa' => $base([
                'boxModel' => BoxModel::RigidMagnetSide,
                'wrapCostPerM2' => 22.50,
                'hardware' => [['cost_per_piece' => 0.42, 'quantity' => 4]],
                'cradle' => $this->cradle('foam', costPerUnit: 850.00),
            ]),

            'rigida-quantidade-alta' => $base([
                'boxModel' => BoxModel::RigidTelescopic,
                'wrapCostPerM2' => 22.50,
                'hardware' => [['cost_per_piece' => 0.42, 'quantity' => 4]],
                'quantity' => 5000,
            ]),
            'margem-zero' => $base(['marginPercent' => 0.0]),
            'margem-alta-markup' => $base(['marginPercent' => 250.0]),
            'margem-99-margin' => $base(['marginPercent' => 99.0, 'pricingMode' => 'margin']),
            'sem-desperdicio' => $base(['wastePercent' => 0.0]),
            'desperdicio-alto' => $base(['wastePercent' => 45.5]),
            'com-rateio' => $base(['settings' => ['overhead_percent' => 12.0]]),
            'com-imposto' => $base(['settings' => ['tax_percent' => 8.0]]),
            'rateio-e-imposto' => $base(['settings' => ['overhead_percent' => 12.0, 'tax_percent' => 8.0]]),
            'material-por-quilo' => $base(['material' => [
                'cost_unit' => MaterialUnit::Kilogram,
                'cost_per_unit' => 8.50,
                'grammage_kg_per_m2' => 0.300,
            ]]),
            'material-espesso' => $base(['material' => ['thickness_mm' => 7.0]]),
            'caixa-minima' => $base(['widthMm' => 10.0, 'heightMm' => 10.0, 'depthMm' => 10.0, 'quantity' => 1]),
            'caixa-maxima' => $base(['widthMm' => 3000.0, 'heightMm' => 3000.0, 'depthMm' => 3000.0, 'quantity' => 1]),
            'dimensoes-fracionadas' => $base(['widthMm' => 237.5, 'heightMm' => 118.3, 'depthMm' => 91.7]),
            'quantidade-alta' => $base(['quantity' => 1000000]),
            'tempo-zero' => $base(['productionMinutes' => 0.0]),
            // Tampa informada pelo usuário: cada eixo e a combinação completa.
            'tampa-manual-completa' => $base([
                'boxModel' => BoxModel::Tray,
                'lidWidthMm' => 340.0, 'lidDepthMm' => 190.0, 'lidHeightMm' => 120.0,
            ]),
            'tampa-so-altura' => $base(['boxModel' => BoxModel::Tray, 'lidHeightMm' => 120.0]),
            'tampa-so-largura' => $base(['boxModel' => BoxModel::Tray, 'lidWidthMm' => 355.5]),
            'tampa-manual-espessa' => $base([
                'boxModel' => BoxModel::Tray,
                'material' => ['thickness_mm' => 7.0],
                'lidWidthMm' => 340.0, 'lidHeightMm' => 95.5,
            ]),
            // Medidas de tampa num modelo sem tampa: devem ser ignoradas.
            'tampa-ignorada-em-saco' => $base([
                'boxModel' => BoxModel::Pouch,
                'lidWidthMm' => 999.0, 'lidHeightMm' => 999.0,
            ]),

            // Embalagem cilíndrica: largura = diâmetro, profundidade ignorada.
            'tubo-padrao' => $base(['boxModel' => BoxModel::Tube, 'widthMm' => 100.0, 'heightMm' => 200.0]),
            'tubo-espesso' => $base([
                'boxModel' => BoxModel::Tube, 'widthMm' => 100.0, 'heightMm' => 200.0,
                'material' => ['thickness_mm' => 7.0],
            ]),
            'tubo-profundidade-absurda' => $base([
                'boxModel' => BoxModel::Tube, 'widthMm' => 100.0, 'depthMm' => 2500.0,
            ]),
            'tubo-tampa-manual' => $base([
                'boxModel' => BoxModel::Tube, 'widthMm' => 100.0,
                'lidWidthMm' => 118.0, 'lidHeightMm' => 130.0,
            ]),
            'tubo-fracionado' => $base([
                'boxModel' => BoxModel::Tube, 'widthMm' => 87.3, 'heightMm' => 241.9,
            ]),
            'tubo-minimo' => $base([
                'boxModel' => BoxModel::Tube, 'widthMm' => 10.0, 'heightMm' => 10.0, 'quantity' => 1,
            ]),

            // Caixa luva: gaveta + luva aberta nas duas pontas.
            'luva-padrao' => $base(['boxModel' => BoxModel::Sleeve]),
            'luva-espessa' => $base([
                'boxModel' => BoxModel::Sleeve,
                'material' => ['thickness_mm' => 7.0],
            ]),
            'luva-fracionada' => $base([
                'boxModel' => BoxModel::Sleeve,
                'widthMm' => 87.3, 'heightMm' => 41.9, 'depthMm' => 132.6,
            ]),

            // Caixa gaveta: a caixa luva com o fundo da luva fechado.
            'gaveta-padrao' => $base(['boxModel' => BoxModel::Drawer]),
            'gaveta-espessa' => $base([
                'boxModel' => BoxModel::Drawer,
                'material' => ['thickness_mm' => 7.0],
            ]),
            'gaveta-fracionada' => $base([
                'boxModel' => BoxModel::Drawer,
                'widthMm' => 87.3, 'heightMm' => 41.9, 'depthMm' => 132.6,
            ]),
            'gaveta-rasa' => $base([
                'boxModel' => BoxModel::Drawer,
                'widthMm' => 400.0, 'heightMm' => 20.0, 'depthMm' => 300.0,
            ]),

            'tudo-combinado' => $base([
                'material' => ['cost_unit' => MaterialUnit::Kilogram, 'cost_per_unit' => 24.0, 'grammage_kg_per_m2' => 0.18, 'thickness_mm' => 0.6],
                'settings' => ['overhead_percent' => 12.0, 'tax_percent' => 8.0],
                'boxModel' => BoxModel::Tray,
                'widthMm' => 412.7, 'heightMm' => 233.1, 'depthMm' => 187.9,
                'quantity' => 7500, 'wastePercent' => 17.5,
                'productionMinutes' => 4.25, 'marginPercent' => 42.0,
                'pricingMode' => 'margin',
            ]),

            /*
             * Modelo livre: o único caminho que NÃO passa pelo BlankCalculator.
             *
             * Os casos abaixo cobrem o que os dois motores teriam como divergir
             * em silêncio — a separação estrutura/revestimento, a perda POR
             * PEÇA e a multiplicação da quantidade por caixa.
             */
            'livre-uma-peca' => $base([
                'boxModel' => BoxModel::Free,
                'customParts' => [$peca('structure', 3.20, 12.0, 300.0, 200.0, 1)],
            ]),

            // Duas perdas diferentes no mesmo orçamento: é o caso que denuncia
            // qualquer motor que aplique um percentual único.
            'livre-perdas-diferentes' => $base([
                'boxModel' => BoxModel::Free,
                'wastePercent' => 45.0, // do orçamento — deve ser IGNORADA nas peças
                'customParts' => [
                    $peca('structure', 3.20, 12.0, 300.0, 200.0, 2),
                    $peca('structure', 3.20, 8.0, 150.0, 200.0, 4),
                ],
            ]),

            // Estrutura e revestimento somam em linhas separadas da ficha.
            'livre-com-revestimento' => $base([
                'boxModel' => BoxModel::Free,
                'customParts' => [
                    $peca('structure', 3.20, 12.0, 300.0, 200.0, 1),
                    $peca('wrap', 22.50, 8.0, 330.0, 230.0, 1),
                ],
            ]),

            // Quantidade por caixa × lote: o erro de multiplicar uma vez só
            // apareceria aqui, e em nenhum outro caso.
            'livre-multiplas-por-caixa' => $base([
                'boxModel' => BoxModel::Free,
                'quantity' => 250,
                'customParts' => [
                    $peca('structure', 4.10, 12.0, 420.0, 310.0, 6),
                    $peca('wrap', 18.75, 15.0, 450.0, 340.0, 2),
                ],
            ]),

            /*
             * Peças com medida fracionada e material por quilo, no modo margin
             * e com imposto — o modelo livre atravessando todo o resto da
             * cadeia. Se a soma das áreas divergir num décimo de milímetro, é
             * aqui que o efeito aparece amplificado.
             */
            'livre-tudo-combinado' => $base([
                'boxModel' => BoxModel::Free,
                'settings' => ['overhead_percent' => 12.0, 'tax_percent' => 8.0],
                'quantity' => 1750,
                'productionMinutes' => 8.5,
                'marginPercent' => 38.0,
                'pricingMode' => 'margin',
                'customParts' => [
                    $peca('structure', 5.4321, 12.5, 287.3, 141.9, 3),
                    $peca('structure', 5.4321, 12.5, 91.7, 141.9, 2),
                    $peca('wrap', 28.3333, 9.75, 317.3, 171.9, 1),
                ],
            ]),

            // Uma peça mínima: exercita o arredondamento com área ínfima.
            'livre-peca-minima' => $base([
                'boxModel' => BoxModel::Free,
                'quantity' => 1,
                'customParts' => [$peca('structure', 3.20, 0.0, 1.0, 1.0, 1)],
            ]),
        ];

        /*
         * Um caso por modelo de caixa: cada um tem sua própria planificação.
         *
         * O modelo livre fica de fora porque ele não TEM planificação — sem
         * peças na entrada, os dois motores lançam exceção, que é justamente o
         * comportamento correto. Os casos dele estão acima, com peças.
         */
        foreach (BoxModel::cases() as $model) {
            if ($model->isFree()) {
                continue;
            }

            $scenarios["modelo-{$model->value}"] = $base(['boxModel' => $model]);
            $scenarios["modelo-{$model->value}-espesso"] = $base([
                'boxModel' => $model,
                'material' => ['thickness_mm' => 3.0],
            ]);
        }

        return $scenarios;
    }

    private function material(array $overrides = []): Material
    {
        return new Material([
            'name' => 'Fixture',
            'cost_unit' => MaterialUnit::SquareMeter,
            'cost_per_unit' => 3.20,
            'thickness_mm' => 0.0,
            ...$overrides,
        ]);
    }

    private function settings(array $overrides = []): CostSetting
    {
        return new CostSetting([
            'energy_tariff_per_kwh' => 0.92,
            'machine_hour_rate' => 45.00,
            'machine_power_kw' => 7.50,
            'labor_hour_rate' => 28.00,
            'overhead_percent' => 0.0,
            'tax_percent' => 0.0,
            'currency' => 'BRL',
            ...$overrides,
        ]);
    }
}
