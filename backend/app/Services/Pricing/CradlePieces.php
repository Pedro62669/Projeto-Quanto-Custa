<?php

declare(strict_types=1);

namespace App\Services\Pricing;

/**
 * O berço peça a peça (grupo "Berço" dos documentos): a base e um nicho por
 * recorte, cada um com o revestimento interno dele.
 *
 * O documento lista as linhas e não dá a medida; as fórmulas são as dos modelos
 * prontos de "Outros campos" (3.8.1.2):
 *  - papelão, modelo de corte 1: (comprimento + 2 × altura + 2 × espaçamento) ×
 *    (largura + 2 × altura + 2 × espaçamento);
 *  - revestimento interno do corte 1: a mesma conta, com a virada;
 *  - base de papel: a mesma conta, com a aba no lugar do espaçamento.
 *
 * O nicho redondo não está ali: usa o disco e a lateral da caixa redonda
 * (3.8.1.4), com as margens padrão dela. A base da caixa redonda também.
 *
 * Só vale com recortes desenhados. Espuma é bloco e a grade é de tiras: as duas
 * seguem no CradleCalculator, como o berço sem desenho.
 *
 * ⚠️  Espelha frontend/lib/pricing/cradle-pieces.ts.
 */
final class CradlePieces
{
    /** Espaçamento, virada e aba do exemplo do documento: 1,5 cm. */
    public const MARGIN_MM = 15.0;

    /** Folga do berço contra as paredes, em mm por lado. Ver CradleCalculator. */
    private const CLEARANCE_MM = 1.0;

    /** @param  array<string, mixed>|null  $layout */
    public static function applies(string $type, ?array $layout): bool
    {
        return in_array($type, ['board_niche', 'paper_niche', 'paper_fold'], true)
            && ($layout['niches'] ?? []) !== [];
    }

    /**
     * De onde sai o material de cada peça: chave => [campo no desenho, é papelão].
     *
     * No nicho redondo o disco e a lateral saem do mesmo material, por isso a
     * chave é a do nicho, e não a da peça.
     *
     * @param  array<string, mixed>  $layout
     * @return array<string, array{chosen: bool, id: int|null, board: bool}>
     */
    public static function materialSlots(array $layout): array
    {
        $vaga = fn (array $dono, string $campo, bool $papelao): array => [
            'chosen' => array_key_exists($campo, $dono),
            'id' => $dono[$campo] ?? null,
            'board' => $papelao,
        ];

        $saida = [
            'base_board' => $vaga($layout, 'base_board_material_id', true),
            'base_lining' => $vaga($layout, 'base_lining_material_id', false),
        ];

        foreach (array_values($layout['niches'] ?? []) as $i => $nicho) {
            $n = $i + 1;
            $saida["niche_{$n}_board"] = $vaga($nicho, 'board_material_id', true);
            $saida["niche_{$n}_lining"] = $vaga($nicho, 'lining_material_id', false);
        }

        return $saida;
    }

    /**
     * @param  array{width: float, height: float, depth: float}  $interior  O vão da caixa.
     * @param  array<string, mixed>  $layout
     * @return list<array<string, mixed>>
     */
    public static function pieces(string $type, array $interior, float $heightRatio, bool $round, array $layout): array
    {
        $altura = max($interior['height'] * $heightRatio, 0.0);
        $folga = 2 * self::CLEARANCE_MM;

        $pecas = self::tray(
            'base', 'Base do berço', $type, $round,
            (float) ($layout['width_mm'] ?? max($interior['width'] - $folga, 1.0)),
            (float) ($layout['depth_mm'] ?? max($interior['depth'] - $folga, 1.0)),
            $altura, $layout,
        );

        foreach (array_values($layout['niches'] ?? []) as $i => $nicho) {
            $n = $i + 1;
            $nome = trim((string) ($nicho['name'] ?? ''));
            $vaga = (float) $nicho['clearance_mm'];

            array_push($pecas, ...self::tray(
                "niche_{$n}", $nome === '' ? "Nicho {$n}" : "Nicho {$n} ({$nome})", $type,
                $nicho['shape'] === 'circle',
                (float) $nicho['width_mm'] + $vaga, (float) $nicho['depth_mm'] + $vaga,
                $altura, $layout,
            ));
        }

        return $pecas;
    }

    /**
     * Uma bandeja: a base do berço ou a caixinha de um nicho.
     *
     * @param  array<string, mixed>  $layout
     * @return list<array<string, mixed>>
     */
    private static function tray(
        string $key, string $label, string $type, bool $round, float $w, float $d, float $h, array $layout,
    ): array {
        // No berço de papel a peça é uma só, sem revestimento.
        $papel = $type !== 'board_niche';
        $material = $papel ? 'papel' : 'papelão';
        $corte = 2 * (float) ($layout['cut_margin_mm'] ?? self::MARGIN_MM);
        $virada = 2 * (float) ($layout['lining_margin_mm'] ?? self::MARGIN_MM);

        $peca = fn (string $sufixo, string $vaga, string $nome, float $length, float $width): array => [
            'key' => "cradle_{$key}_{$sufixo}", 'group' => 'cradle',
            'role' => $vaga === 'board' ? 'structure' : 'lining',
            'name' => "{$label} — {$nome}",
            'length_mm' => $length, 'width_mm' => $width, 'quantity' => 1,
            'material_key' => "{$key}_{$vaga}",
        ];

        if ($round) {
            $disco = RoundBoxPieces::DEFAULTS['round_disc_cut_margin_mm'];
            $arremate = RoundBoxPieces::DEFAULTS['round_board_overlap_mm'];
            $doPapel = RoundBoxPieces::DEFAULTS['round_wrap_overlap_mm'];
            $volta = RoundBoxPieces::ellipse($w / 2, $d / 2);

            $pecas = [
                $peca('disc_board', 'board', "disco, {$material}", $w + $disco, $d + $disco),
                $peca('wall_board', 'board', "lateral, {$material}", $volta + $arremate, $h),
            ];

            return $papel ? $pecas : [
                ...$pecas,
                $peca('disc_lining', 'lining', 'revestimento do disco', $w + $disco, $d + $disco),
                $peca('wall_lining', 'lining', 'revestimento da lateral', $volta + $arremate + $doPapel, $h),
            ];
        }

        $pecas = [$peca('board', 'board', $material, $w + 2 * $h + $corte, $d + 2 * $h + $corte)];

        return $papel ? $pecas : [
            ...$pecas,
            $peca('lining', 'lining', 'revestimento interno', $w + 2 * $h + $virada, $d + 2 * $h + $virada),
        ];
    }
}
