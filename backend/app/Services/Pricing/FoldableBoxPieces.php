<?php

declare(strict_types=1);

namespace App\Services\Pricing;

/**
 * As peças da caixa dobrável (documento 3.8.1.5, grupos 1 e 2).
 *
 * Uma capa de cinco painéis, como a da caixa ímã, e duas laterais no lugar da
 * base montada: cada uma tem uma aba (K13) em cada ponta, vincada na diagonal,
 * que cola por dentro da capa e deixa a caixa desmontar. Códigos: K0 estrutura
 * das laterais, K1 comprimento, K2 largura, K3 altura, K4 e K5 fechos, K7 a K11
 * medidas da tampa, K12 a K15 medidas das laterais.
 *
 * ⚠️  Fórmulas AO PÉ DA LETRA, por decisão do dono do produto. O K16 do
 * documento não entra em fórmula nenhuma, e por isso não existe aqui.
 *
 * ⚠️  Espelha frontend/lib/pricing/foldable-box.ts.
 */
final class FoldableBoxPieces
{
    public const DEFAULTS = [
        // K0: 'board' (papelão) ou 'paper' nas abas das laterais.
        'fold_side' => 'board',
        // K7 e K8: o documento não dá valor.
        'fold_extra_top_mm' => 0.0,
        'fold_extra_bottom_mm' => 0.0,
        // K9, K10 e K11: virada do revestimento, coifa e redução da guarda.
        'fold_wrap_margin_mm' => 15.0,
        'fold_gap_mm' => 5.0,
        'fold_guard_reduction_mm' => 5.0,
        // K12 e K14: os valores do exemplo.
        'fold_side_extra_mm' => 2.0,
        'fold_flap_gap_mm' => 4.0,
        // K15.
        'fold_side_wrap_margin_mm' => 15.0,
    ];

    /** K4, K5 e K13 digitados; sem eles, ver measures(). */
    public const OPTIONAL = ['fold_closure_mm', 'fold_front_mm', 'fold_flap_mm'];

    /** Terminar em `_board` é o que marca a peça de papelão. */
    public const KEYS = [
        'fold_side_board', 'fold_flap_board', 'fold_side_wrap', 'fold_side_paper', 'fold_tape',
        'cover_closure_board', 'cover_top_board', 'cover_spine_board', 'cover_bottom_board',
        'cover_front_board', 'cover_wrap', 'cover_guard',
    ];

    /** O fecho superior do exemplo do documento, que o exige sem dar padrão. */
    private const CLOSURE_MM = 30.0;

    /**
     * K4, K5 e K13, ou a recusa quando a aba não existe.
     *
     * Sem K5 informado, os dois fechos juntos cobrem a frente, como no exemplo
     * do documento (3 + 3 numa altura de 6).
     *
     * @param  array<string, mixed>  $params
     * @return array{closure: float, front: float, flap: float}
     */
    public static function measures(float $k3, float $k2, array $params): array
    {
        $k4 = (float) ($params['fold_closure_mm'] ?? min(self::CLOSURE_MM, $k3));

        // K13: K2 ÷ 3, arredondado para baixo no CENTÍMETRO.
        $k13 = (float) ($params['fold_flap_mm'] ?? floor($k2 / 30) * 10);

        if ($k13 <= 0) {
            throw new \DomainException(sprintf(
                'Com %s mm de profundidade a aba da lateral daria zero. Informe a medida da aba.', round($k2, 1),
            ));
        }

        return [
            'closure' => $k4,
            'front' => (float) ($params['fold_front_mm'] ?? max($k3 - $k4, 0.0)),
            'flap' => $k13,
        ];
    }

    /**
     * @param  array<string, mixed>  $params
     * @return list<array<string, mixed>>
     */
    public static function pieces(float $k1, float $k3, float $k2, array $params = []): array
    {
        $p = LiftOffLidPieces::resolve($params, self::DEFAULTS);
        ['closure' => $k4, 'front' => $k5, 'flap' => $k13] = self::measures($k3, $k2, $params);
        $k9 = $p['fold_wrap_margin_mm'];
        $k11 = $p['fold_guard_reduction_mm'];
        $k12 = $p['fold_side_extra_mm'];
        $k14 = $p['fold_flap_gap_mm'];
        $k15 = $p['fold_side_wrap_margin_mm'];
        $papelao = $p['fold_side'] === 'board';

        if ($k11 >= $k1) {
            throw new \DomainException(sprintf(
                'A redução da guarda (%s mm) não pode ser maior que a tampa (%s mm).', round($k11, 1), round($k1, 1),
            ));
        }

        $d = sqrt($k13 ** 2 + $k3 ** 2);
        $b2 = $k13 - $k14 * $d / (2 * $k3);
        $b3 = $k3 - $k14 * $d / (2 * $k13);

        if ($papelao && ($b2 <= 0 || $b3 <= 0)) {
            throw new \DomainException(sprintf(
                'A coifa das abas (%s mm) não deixa papelão na aba da lateral (%s × %s mm). Diminua a coifa ou aumente a aba.',
                round($k14, 1), round($k13, 1), round($k3, 1),
            ));
        }

        $peca = fn (string $key, string $group, string $role, string $name, int $quantity, float $length, float $width): array => [
            'key' => $key, 'group' => $group, 'role' => $role,
            'name' => ($group === 'base' ? 'Laterais' : 'Tampa')." — {$name}",
            'length_mm' => $length, 'width_mm' => $width, 'quantity' => $quantity,
        ];

        $b8 = $k2 + $p['fold_extra_top_mm'];
        $b9 = $k2 + $p['fold_extra_bottom_mm'];
        // As quatro coifas entram mesmo sem fecho inferior: é a fórmula.
        $aberta = $k4 + $b8 + $k3 + $b9 + $k5 + 4 * $p['fold_gap_mm'];

        return [
            $peca('fold_side_board', 'base', 'structure', 'papelão', 2, $k2 + $k12, $k3),
            ...($papelao ? [
                // Cada retângulo é cortado na diagonal e rende dois triângulos.
                $peca('fold_flap_board', 'base', 'structure', 'abas, papelão', 4, $b2, $b3),
                $peca('fold_side_wrap', 'base', 'wrap', 'revestimento', 2, 2 * $k13 + $k2 + 2 * $k12 + 2 * $k14 + 2 * $k15, 2 * ($k3 + $k15)),
            ] : [
                $peca('fold_side_wrap', 'base', 'wrap', 'revestimento 1', 2, $k2 + $k12 + 2 * $k15, $k3 + 2 * $k15),
                $peca('fold_side_paper', 'base', 'wrap', 'revestimento 2, com as abas', 2, $k2 + $k12 + 2 * $k13, $k3 + $k15),
            ]),
            $peca('fold_tape', 'base', 'wrap', 'fita dupla face das abas', 4, $k13, $k3),

            $peca('cover_closure_board', 'lid', 'structure', 'fecho superior', 1, $k1, $k4),
            $peca('cover_top_board', 'lid', 'structure', 'tampa superior', 1, $k1, $b8),
            $peca('cover_spine_board', 'lid', 'structure', 'lombada', 1, $k1, $k3),
            $peca('cover_bottom_board', 'lid', 'structure', 'tampa inferior', 1, $k1, $b9),
            ...($k5 > 0 ? [$peca('cover_front_board', 'lid', 'structure', 'fecho inferior', 1, $k1, $k5)] : []),
            $peca('cover_wrap', 'lid', 'wrap', 'revestimento externo', 1, $k1 + 2 * $k9, $aberta + 2 * $k9),
            // B13: aqui a guarda cobre a capa inteira, e a redução vale nos dois lados.
            $peca('cover_guard', 'lid', 'lining', 'guarda', 1, $k1 - $k11, $aberta - $k11),
        ];
    }
}
