<?php

declare(strict_types=1);

namespace App\Services\Pricing;

/**
 * As peças da caixa redonda e da oval (documento 3.8.1.4, grupos 1 e 2).
 *
 * Base e tampa são a mesma coisa em tamanhos diferentes: um disco e uma lateral
 * enrolada, cada um com papelão, revestimento interno e externo. Códigos: K1
 * diâmetro maior, K2 diâmetro menor, K3 altura da base, K8 altura da tampa, K7
 * acréscimo da tampa, K9 a K17 margens. O disco é cortado do quadrado que o
 * contém.
 *
 * A redonda COM COLARINHO tem as mesmas peças, com a tampa na seção da base (sem
 * K7), mais o colarinho: K18 altura, K20 espessura, K21 tipo. O K19 do documento
 * não entra em fórmula nenhuma, e por isso não existe aqui.
 *
 * ⚠️  Fórmulas AO PÉ DA LETRA, por decisão do dono do produto, inclusive B20,
 * B6 e B23, marcadas abaixo. Não "consertar" sem combinar com ele.
 *
 * ⚠️  Espelha frontend/lib/pricing/round-box.ts.
 */
final class RoundBoxPieces
{
    public const DEFAULTS = [
        // K0.
        'round_shape' => 'round',
        // K9 e K12: virada da lateral externa; K10 e K13: 2 = em dobro.
        'round_lid_fold_mm' => 15.0,
        'round_lid_fold_count' => 1,
        'round_base_fold_mm' => 15.0,
        'round_base_fold_count' => 1,
        // K11 e K14: margem do revestimento externo do disco.
        'round_lid_disc_margin_mm' => 15.0,
        'round_base_disc_margin_mm' => 10.0,
        // K15: folga dos discos para corte e vinco.
        'round_disc_cut_margin_mm' => 10.0,
        // K16 e K17: arremate das laterais, de papelão e de papel.
        'round_board_overlap_mm' => 10.0,
        'round_wrap_overlap_mm' => 20.0,
        // K20: só o colarinho de papelão deixa mudar.
        'round_collar_thickness_mm' => 1.2,
    ];

    /** Terminar em `_board` é o que marca a peça de papelão. */
    public const KEYS = [
        'base_disc_board', 'base_disc_lining', 'base_wall_board', 'base_wall_lining', 'base_wall_wrap', 'base_disc_wrap',
        'lid_disc_board', 'lid_disc_lining', 'lid_wall_board', 'lid_wall_lining', 'lid_wall_wrap', 'lid_disc_wrap',
    ];

    /** As da redonda com colarinho, além de KEYS. */
    public const COLLAR_KEYS = ['collar_board', 'collar_strip', 'collar_acetate'];

    /** @param  array<string, mixed>  $params */
    public static function isOval(array $params): bool
    {
        return ($params['round_shape'] ?? null) === 'oval';
    }

    /**
     * @param  array{width: float, depth: float, height: float}  $lid  Diâmetros e altura da tampa.
     * @param  array<string, mixed>  $params
     * @return list<array<string, mixed>>
     */
    public static function pieces(float $k1, float $k3, float $k2, array $lid, array $params = []): array
    {
        $p = LiftOffLidPieces::resolve($params, self::DEFAULTS);
        $oval = self::isOval($params);
        $k14 = $p['round_base_disc_margin_mm'];

        return [
            ...self::cup(
                'base', 'Base', 'fundo', $oval, $k1, $oval ? $k2 : $k1, $k3,
                $k3 + $p['round_base_fold_mm'] * $p['round_base_fold_count'], $k14, $k14, $p,
            ),
            // B20: o segundo lado do disco usa a margem da BASE (K14), e não a
            // da tampa (K11).
            ...self::cup(
                'lid', 'Tampa', 'topo', $oval, $lid['width'], $oval ? $lid['depth'] : $lid['width'], $lid['height'],
                $lid['height'] + $p['round_lid_fold_mm'] * $p['round_lid_fold_count'], $p['round_lid_disc_margin_mm'], $k14, $p,
            ),
        ];
    }

    /**
     * Base, tampa e colarinho. K21 é o `collar_type`: acetato, ou papelão em
     * qualquer outro valor (a redonda não tem o colarinho de laterais soltas).
     *
     * @param  float  $k18  De CollarBoxPieces::height().
     * @param  array<string, mixed>  $params
     * @return list<array<string, mixed>>
     */
    public static function withCollar(float $k1, float $k3, float $k2, float $lidHeight, float $k18, array $params = []): array
    {
        $p = LiftOffLidPieces::resolve($params, self::DEFAULTS);
        $oval = self::isOval($params);
        $acetato = self::isAcetate($params);
        $k16 = $p['round_board_overlap_mm'];
        $k17 = $p['round_wrap_overlap_mm'];

        $pecas = self::pieces($k1, $k3, $k2, ['width' => $k1, 'depth' => $k2, 'height' => $lidHeight], $params);

        $c1 = self::collarDiameter($k1, $params);
        $c2 = self::collarDiameter($oval ? $k2 : $k1, $params);
        $volta = $oval ? self::ellipse($c1 / 2, $c2 / 2) : $c1 * M_PI;

        $peca = fn (string $key, string $role, string $name, float $length): array => [
            'key' => $key, 'group' => 'collar', 'role' => $role, 'name' => "Colarinho — {$name}",
            'length_mm' => $length, 'width_mm' => $k18, 'quantity' => 1,
        ];

        if ($acetato) {
            // B6: o documento só habilita o revestimento interno da lateral da
            // base quando o colarinho é de papelão.
            $pecas = array_values(array_filter($pecas, fn (array $x): bool => $x['key'] !== 'base_wall_lining'));

            // B23: na oval o documento usa a elipse da CAIXA, sem descontar K20.
            return [...$pecas, $peca('collar_acetate', 'wrap', 'acetato', ($oval ? self::ellipse($k1 / 2, $k2 / 2) : $volta) + $k17)];
        }

        return [
            ...$pecas,
            $peca('collar_board', 'structure', 'papelão', $volta + $k16),
            $peca('collar_strip', 'wrap', 'revestimento', $volta + $k16 + $k17),
        ];
    }

    /**
     * O vão que sobra para o produto e para o berço, em mm.
     *
     * @param  array<string, mixed>  $params
     * @return array{width: float, height: float, depth: float}
     */
    public static function interior(float $k1, float $k3, float $k2, float $lidHeight, float $t, array $params): array
    {
        // O acetato não tem espessura que conte, e o colarinho não tem fundo.
        $parede = self::isAcetate($params) ? 0.0 : 2 * self::collarThickness($params);

        return [
            'width' => max(self::collarDiameter($k1, $params) - $parede, 1.0),
            'height' => max($k3 + $lidHeight - 2 * $t, 1.0),
            'depth' => max(self::collarDiameter(self::isOval($params) ? $k2 : $k1, $params) - $parede, 1.0),
        ];
    }

    /** @param  array<string, mixed>  $params */
    private static function isAcetate(array $params): bool
    {
        return ($params['collar_type'] ?? null) === 'acetate';
    }

    /**
     * K20. Com acetato o campo fica desabilitado, e vale o padrão.
     *
     * @param  array<string, mixed>  $params
     */
    private static function collarThickness(array $params): float
    {
        return self::isAcetate($params)
            ? self::DEFAULTS['round_collar_thickness_mm']
            : LiftOffLidPieces::resolve($params, self::DEFAULTS)['round_collar_thickness_mm'];
    }

    /** @param  array<string, mixed>  $params */
    private static function collarDiameter(float $diametro, array $params): float
    {
        return max($diametro - self::collarThickness($params), 1.0);
    }

    /**
     * Disco e lateral de uma das duas partes.
     *
     * @param  array<string, mixed>  $p
     * @return list<array<string, mixed>>
     */
    private static function cup(
        string $group, string $label, string $disco, bool $oval, float $maior, float $menor, float $altura,
        float $alturaExterna, float $margemMaior, float $margemMenor, array $p,
    ): array {
        $k15 = $p['round_disc_cut_margin_mm'];
        $k16 = $p['round_board_overlap_mm'];
        $k17 = $p['round_wrap_overlap_mm'];
        $volta = $oval ? self::ellipse($maior / 2, $menor / 2) : $maior * M_PI;

        $peca = fn (string $key, string $role, string $name, float $length, float $width): array => [
            'key' => "{$group}_{$key}", 'group' => $group, 'role' => $role, 'name' => "{$label} — {$name}",
            'length_mm' => $length, 'width_mm' => $width, 'quantity' => 1,
        ];

        return [
            $peca('disc_board', 'structure', "disco do {$disco}, papelão", $maior + $k15, $menor + $k15),
            $peca('disc_lining', 'lining', "revestimento interno do {$disco}", $maior + $k15, $menor + $k15),
            $peca('wall_board', 'structure', 'lateral, papelão', $volta + $k16, $altura),
            $peca('wall_lining', 'lining', 'revestimento interno da lateral', $volta + $k16 + $k17, $altura),
            $peca('wall_wrap', 'wrap', 'revestimento externo da lateral', $volta + $k16 + $k17, $alturaExterna),
            $peca('disc_wrap', 'wrap', "revestimento externo do {$disco}", $maior + $margemMaior, $menor + $margemMenor),
        ];
    }

    /** O contorno da elipse, pela fórmula do documento. */
    private static function ellipse(float $a, float $b): float
    {
        return M_PI * (3 * ($a + $b) - sqrt((3 * $a + $b) * ($a + 3 * $b)));
    }
}
