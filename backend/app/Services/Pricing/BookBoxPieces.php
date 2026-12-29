<?php

declare(strict_types=1);

namespace App\Services\Pricing;

/**
 * As peças da caixa livro (documento 3.8.1.1, grupos 1 e 2).
 *
 * A base é a mesma da caixa ímã; a tampa é uma capa sem fecho, em 2 partes
 * (tampa superior e lombada) ou 3 (mais a tampa inferior). Códigos: K0 modelo da
 * tampa, K7 e K8 acréscimos, KL1 lombada, K9 a K11 virada, coifa e guarda. O que
 * a capa tem em comum com a da ímã usa os mesmos parâmetros `cover_*`.
 *
 * ⚠️  Fórmulas AO PÉ DA LETRA, por decisão do dono do produto.
 *
 * ⚠️  Espelha frontend/lib/pricing/book-box.ts.
 */
final class BookBoxPieces
{
    public const DEFAULTS = [
        // K0: o exemplo do documento é o de 3 partes.
        'book_parts' => 3,
        // K8: quanto a tampa passa da base na largura.
        'book_extra_width_mm' => 10.0,
    ];

    public const KEYS = ['cover_top_board', 'cover_spine_board', 'cover_wrap', 'cover_guard'];

    /**
     * @param  array<string, mixed>  $params
     * @return list<array<string, mixed>>
     */
    public static function pieces(float $k1, float $k3, float $k2, array $params = []): array
    {
        $p = LiftOffLidPieces::resolve($params, self::DEFAULTS + MagnetBoxPieces::DEFAULTS);
        $k9 = $p['cover_wrap_margin_mm'];
        $k10 = $p['cover_gap_mm'];
        $comInferior = $p['book_parts'] === 3;

        // RCT e KL1, com as mesmas recusas da ímã.
        ['length' => $rct, 'spine' => $kl1] = MagnetBoxPieces::cover($k1, $k3, $k2, $params);
        $rlt = $k2 + $p['book_extra_width_mm'];

        $peca = fn (string $key, string $role, string $name, float $length, float $width, int $quantity = 1): array => [
            'key' => $key, 'group' => 'lid', 'role' => $role, 'name' => "Tampa — {$name}",
            'length_mm' => $length, 'width_mm' => $width, 'quantity' => $quantity,
        ];

        return [
            ...MagnetBoxPieces::basePieces($k1, $k3, $k2, ! $comInferior, $params),

            $comInferior
                ? $peca('cover_top_board', 'structure', 'superior e inferior', $rct, $rlt, 2)
                : $peca('cover_top_board', 'structure', 'tampa superior', $rct, $rlt),
            $peca('cover_spine_board', 'structure', 'lombada', $rct, $kl1),
            $peca('cover_wrap', 'wrap', 'revestimento externo', $rct + 2 * $k9, $comInferior
                ? 2 * $rlt + 2 * $k10 + $kl1 + 2 * $k9
                : $rlt + $k10 + $kl1 + 2 * $k9),
            // RE3 e RE4: a guarda vai até a lombada nas duas variações.
            $peca('cover_guard', 'lining', 'guarda', $rct - $p['cover_guard_reduction_mm'], $rlt + $k10 + $kl1),
        ];
    }
}
