<?php

declare(strict_types=1);

namespace App\Services\Pricing;

/**
 * As peças da caixa ímã (documento 3.8.1.2, grupos 1 e 2).
 *
 * A base é a da tampa solta; a tampa é uma capa de painéis articulados, em 3, 4
 * ou 5 partes. Códigos: K1 comprimento, K2 largura, K3 altura, KF1 e KF2 fechos
 * superior e inferior, KL1 lombada, K7 a K11 acréscimos e margens da capa.
 *
 * ⚠️  Fórmulas AO PÉ DA LETRA, por decisão do dono do produto. Diferença para a
 * tampa solta: aqui a emenda da lateral (B5) soma a margem K14 DUAS vezes.
 *
 * ⚠️  Espelha frontend/lib/pricing/magnet-box.ts.
 */
final class MagnetBoxPieces
{
    public const DEFAULTS = [
        // 3 = fecho, tampa e lombada; 4 = mais a tampa inferior; 5 = mais o
        // fecho inferior. O documento não dá padrão: 4 é a caixa que o sistema
        // sempre desenhou.
        'cover_parts' => 4,
        // K7, K8S e K8F: quanto a capa passa da base.
        'cover_extra_length_mm' => 15.0,
        'cover_extra_top_mm' => 6.0,
        'cover_extra_bottom_mm' => 6.0,
        // K9: virada do revestimento da capa.
        'cover_wrap_margin_mm' => 15.0,
        // K10: a coifa, o vão entre dois painéis.
        'cover_gap_mm' => 5.0,
        // K11: quanto a guarda é menor que a capa.
        'cover_guard_reduction_mm' => 5.0,
    ];

    /** KF1, KF2 e KL1 digitados; sem eles, ver cover(). */
    public const OPTIONAL = ['cover_closure_mm', 'cover_front_mm', 'cover_spine_mm'];

    /** Terminar em `_board` é o que marca a peça de papelão. */
    public const KEYS = [
        'cover_closure_board', 'cover_top_board', 'cover_spine_board',
        'cover_bottom_board', 'cover_front_board', 'cover_wrap', 'cover_guard',
    ];

    /** O fecho do exemplo do documento, que o exige mas não lhe dá padrão. */
    private const CLOSURE_MM = 30.0;

    /**
     * As medidas da capa. Painel que a variação não tem volta zero.
     *
     * @param  array<string, mixed>  $params
     * @return array{length: float, closure: float, top: float, spine: float, bottom: float, front: float}
     */
    public static function cover(float $k1, float $k3, float $k2, array $params): array
    {
        $p = LiftOffLidPieces::resolve($params, self::DEFAULTS);

        $fecho = min(self::CLOSURE_MM, $k3);
        $kl1 = (float) ($params['cover_spine_mm'] ?? $k3);

        if ($kl1 > $k3) {
            throw new \DomainException(sprintf(
                'A lombada (%s mm) não pode ser maior que a altura da caixa (%s mm).',
                round($kl1, 1), round($k3, 1),
            ));
        }

        $rct = $k1 + $p['cover_extra_length_mm'];

        if ($p['cover_guard_reduction_mm'] >= $rct) {
            throw new \DomainException(sprintf(
                'A redução da guarda (%s mm) não pode ser maior que a tampa (%s mm).',
                round($p['cover_guard_reduction_mm'], 1), round($rct, 1),
            ));
        }

        return [
            'length' => $rct,
            'closure' => (float) ($params['cover_closure_mm'] ?? $fecho),
            'top' => $k2 + $p['cover_extra_top_mm'],
            'spine' => $kl1,
            'bottom' => $p['cover_parts'] >= 4 ? $k2 + $p['cover_extra_bottom_mm'] : 0.0,
            'front' => $p['cover_parts'] >= 5 ? (float) ($params['cover_front_mm'] ?? $fecho) : 0.0,
        ];
    }

    /**
     * @param  array<string, mixed>  $params
     * @return list<array<string, mixed>>
     */
    public static function pieces(float $k1, float $k3, float $k2, array $params = []): array
    {
        $p = LiftOffLidPieces::resolve($params, self::DEFAULTS);
        $c = self::cover($k1, $k3, $k2, $params);
        $k9 = $p['cover_wrap_margin_mm'];
        $k10 = $p['cover_gap_mm'];

        $peca = fn (string $key, string $role, string $name, float $length, float $width): array => [
            'key' => $key, 'group' => 'lid', 'role' => $role, 'name' => "Tampa — {$name}",
            'length_mm' => $length, 'width_mm' => $width, 'quantity' => 1,
        ];

        // Cada parte além da primeira traz mais uma coifa.
        $aberta = $c['closure'] + $c['top'] + $c['spine'] + $c['bottom'] + $c['front']
            + $k10 * ($p['cover_parts'] - 1);

        return [
            ...self::basePieces($k1, $k3, $k2, $p['cover_parts'], $params),

            $peca('cover_closure_board', 'structure', 'fecho superior', $c['length'], $c['closure']),
            $peca('cover_top_board', 'structure', 'tampa superior', $c['length'], $c['top']),
            $peca('cover_spine_board', 'structure', 'lombada', $c['length'], $c['spine']),
            ...($p['cover_parts'] >= 4 ? [$peca('cover_bottom_board', 'structure', 'tampa inferior', $c['length'], $c['bottom'])] : []),
            ...($p['cover_parts'] >= 5 ? [$peca('cover_front_board', 'structure', 'fecho inferior', $c['length'], $c['front'])] : []),
            $peca('cover_wrap', 'wrap', 'revestimento externo', $c['length'] + 2 * $k9, $aberta + 2 * $k9),
            // RE3 e RE4: a guarda vai até a lombada nas três variações.
            $peca('cover_guard', 'lining', 'guarda', $c['length'] - $p['cover_guard_reduction_mm'], $c['closure'] + $c['top'] + $c['spine'] + 2 * $k10),
        ];
    }

    /**
     * B1 a B13.
     *
     * O tipo de revestimento da base (K12) só existe na tampa de 3 partes. Nas
     * outras o fundo cola na tampa inferior, e só as laterais são revestidas.
     *
     * @param  array<string, mixed>  $params
     * @return list<array<string, mixed>>
     */
    private static function basePieces(float $k1, float $k3, float $k2, int $partes, array $params): array
    {
        $temFundo = $partes === 3;

        if (! $temFundo) {
            $params['base_wrap'] = 'split';
        }

        return array_values(array_filter(
            LiftOffLidPieces::baseAlone($k1, $k3, $k2, $params),
            fn (array $x): bool => $temFundo || $x['key'] !== 'base_bottom',
        ));
    }
}
