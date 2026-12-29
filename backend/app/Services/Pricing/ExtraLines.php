<?php

declare(strict_types=1);

namespace App\Services\Pricing;

/**
 * As linhas digitadas da ficha de materiais: mensagem, embalagens, fitas e os
 * "Outros campos" que os documentos 3.8.1.x repetem em cada grupo.
 *
 * Diferente das peças da caixa, a medida é da pessoa, digitada ou saída de um
 * modelo pronto do 3.8.1.2. O valor nunca é digitado: sai do cadastro do
 * material, por folha (valor ÷ rende), por peça ou, sem folha cadastrada, por
 * área mais a perda.
 *
 * Linha sem material ou sem medida não é cobrada e diz o que falta, para uma
 * digitação pela metade não travar o orçamento.
 *
 * ⚠️  Espelha frontend/lib/pricing/extra-lines.ts.
 */
final class ExtraLines
{
    public const GROUPS = ['base', 'lid', 'collar', 'plate', 'message', 'other', 'packaging', 'cradle'];

    public const GROUP_LABELS = [
        'base' => 'Base', 'lid' => 'Tampa', 'collar' => 'Colarinho', 'plate' => 'Placa de elevação',
        'message' => 'Mensagem', 'other' => 'Outros', 'packaging' => 'Embalagens', 'cradle' => 'Berço',
    ];

    /** Nas três primeiras a descrição é fixa; em "outros campos" ela é livre. */
    public const KINDS = ['paper', 'print', 'lamination', 'other'];

    private const FIXED_NAMES = [
        'paper' => 'Papel', 'print' => 'Impressão', 'lamination' => 'Laminação para impressão',
    ];

    public const MODELS = [
        'paper_base', 'board_cut_1', 'board_cut_2', 'lining_cut_1', 'lining_cut_2', 'outer_wrap',
    ];

    /** Folga contra o erro do ponto flutuante na conta das folhas. */
    private const EPSILON = 1e-9;

    /**
     * Comprimento e largura de um modelo pronto. Null = falta medida.
     *
     * O corte 2 segue o documento ao pé da letra: 2 × comprimento + 2 × altura.
     *
     * @param  array<string, mixed>  $m
     * @return array{length: float, width: float}|null
     */
    public static function modelSize(array $m): ?array
    {
        $c = (float) ($m['length_mm'] ?? 0);
        $l = (float) ($m['width_mm'] ?? 0);
        $a = (float) ($m['height_mm'] ?? 0);
        $margem = 2 * (float) ($m['margin_mm'] ?? 0);

        if ($c <= 0 || $l <= 0 || $a <= 0) {
            return null;
        }

        return match ($m['type']) {
            'paper_base', 'board_cut_1', 'lining_cut_1' => [
                'length' => $c + 2 * $a + $margem, 'width' => $l + 2 * $a + $margem,
            ],
            'board_cut_2', 'lining_cut_2' => [
                'length' => 2 * $c + 2 * $a + $margem, 'width' => $l + $a + $margem,
            ],
            'outer_wrap' => [
                'length' => $c * (int) ($m['times_length'] ?? 0) + $l * (int) ($m['times_width'] ?? 0) + $margem,
                'width' => $a + (float) ($m['top_mm'] ?? 0) + (float) ($m['bottom_mm'] ?? 0),
            ],
        };
    }

    /**
     * @param  list<array<string, mixed>>  $lines
     * @param  array<string, array<string, mixed>|null>  $costs  Por id da linha; null = sem material.
     * @return array{lines: list<array<string, mixed>>, cost: float}
     */
    public static function consumption(array $lines, array $costs, int $orderQuantity, float $wastePercent): array
    {
        $saida = [];
        $total = 0.0;

        foreach ($lines as $linha) {
            $medida = isset($linha['model'])
                ? self::modelSize($linha['model'])
                : ['length' => (float) ($linha['length_mm'] ?? 0), 'width' => (float) ($linha['width_mm'] ?? 0)];

            if ($medida !== null && ($medida['length'] <= 0 || $medida['width'] <= 0)) {
                $medida = null;
            }

            $nome = trim((string) ($linha['name'] ?? ''));
            $custo = $costs[$linha['id']] ?? null;
            $quantidade = (float) $linha['quantity'];

            $r = [
                'id' => $linha['id'], 'group' => $linha['group'], 'kind' => $linha['kind'],
                'name' => self::FIXED_NAMES[$linha['kind']] ?? ($nome === '' ? 'Item sem descrição' : $nome),
                'length_mm' => $medida === null ? null : round($medida['length'], 2),
                'width_mm' => $medida === null ? null : round($medida['width'], 2),
                'quantity' => $quantidade,
                'priced' => true, 'missing' => null, 'by_area' => false,
                'per_sheet' => null, 'rotated' => false, 'fits' => true, 'sheets' => null,
                'cost_per_box' => 0.0,
            ];
            $valor = 0.0;

            if ($custo === null) {
                $r['priced'] = false;
                $r['missing'] = 'material';
            } elseif ($medida !== null && $custo['sheet_cost'] !== null && $custo['sheet_width_mm'] && $custo['sheet_length_mm']) {
                $rende = (new SheetYieldCalculator)->yield(
                    $medida['width'], $medida['length'],
                    $custo['sheet_width_mm'], $custo['sheet_length_mm'], $custo['allow_rotation'],
                );

                $r = [...$r, ...$rende];
                $r['sheets'] = (int) ceil($quantidade * $orderQuantity / $rende['per_sheet'] - self::EPSILON);
                $valor = $quantidade * $custo['sheet_cost'] / $rende['per_sheet'];
            } elseif ($custo['cost_per_piece'] !== null) {
                $valor = $quantidade * $custo['cost_per_piece'];
            } elseif ($medida !== null && $custo['cost_per_m2'] !== null) {
                $r['by_area'] = true;
                $valor = $medida['length'] * $medida['width'] / 1_000_000.0 * $quantidade
                    * (1 + $wastePercent / 100) * $custo['cost_per_m2'];
            } else {
                $r['priced'] = false;
                $r['missing'] = 'size';
            }

            $r['cost_per_box'] = round($valor, 4);
            $saida[] = $r;
            $total += $valor;
        }

        return ['lines' => $saida, 'cost' => $total];
    }
}
