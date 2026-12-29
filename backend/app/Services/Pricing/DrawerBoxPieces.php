<?php

declare(strict_types=1);

namespace App\Services\Pricing;

/**
 * As peças da caixa gaveta (documento 3.8.1.8, que a chama de gaveteiro; grupos 1
 * e 2).
 *
 * A gaveta é uma base como a da tampa solta. O gaveteiro é a caixa em volta dela,
 * fechada atrás e aberta na frente: o fundo dele é G1 × G3 e as paredes têm a
 * profundidade G2. As peças do gaveteiro ocupam as linhas `lid_*`, e usam os
 * parâmetros da tampa (K12T, K13T, K16). Códigos: K7C, K7L e K7A quanto o
 * gaveteiro passa da gaveta; G1, G2 e G3 as medidas dele.
 *
 * ⚠️  Fórmulas AO PÉ DA LETRA, por decisão do dono do produto, menos duas
 * que ele mandou corrigir: a folga K15 em T1 e T2 do corte 3, que faltava, e T4
 * do corte 1, que trocava G2 e G3.
 *
 * ⚠️  Espelha frontend/lib/pricing/drawer-box.ts.
 */
final class DrawerBoxPieces
{
    public const DEFAULTS = [
        // O corte do gaveteiro. O documento marca o 3 como o padrão.
        'shell_cut' => 3,
        // K7C, K7L e K7A.
        'shell_extra_length_mm' => 7.0,
        'shell_extra_width_mm' => 6.0,
        'shell_extra_height_mm' => 5.0,
    ];

    /**
     * @param  array<string, mixed>  $params
     * @return list<array<string, mixed>>
     */
    public static function pieces(float $k1, float $k3, float $k2, array $params = []): array
    {
        $p = LiftOffLidPieces::resolve($params, self::DEFAULTS + LiftOffLidPieces::DEFAULTS);

        $k14 = $p['base_wrap_margin_mm'];
        $k15 = $p['die_cut_margin_mm'];
        $k16 = $p['lid_wrap_margin_mm'];
        $k13t = $p['lid_lining_margin_mm'];
        $corte = $p['shell_cut'];

        $g1 = $k1 + $p['shell_extra_length_mm'];
        $g2 = $k2 + $p['shell_extra_width_mm'];
        $g3 = $k3 + $p['shell_extra_height_mm'];

        $papelao = LiftOffLidPieces::cut($corte, $g1, $g3, $g2, $k15);
        $forro = LiftOffLidPieces::cut($corte, $g1, $g3, $g2, $k13t > 0 ? $k13t : $k15);

        $peca = fn (string $key, string $role, string $name, float $length, float $width): array => [
            'key' => $key, 'group' => 'lid', 'role' => $role, 'name' => "Gaveteiro — {$name}",
            'length_mm' => $length, 'width_mm' => $width, 'quantity' => 1,
        ];

        // B5: neste documento a margem K14 entra uma vez.
        $gaveta = array_map(
            fn (array $x): array => [...$x, 'name' => str_replace('Base —', 'Gaveta —', $x['name'])],
            LiftOffLidPieces::baseAlone($k1, $k3, $k2, $params, viradasB5: 1),
        );

        return [
            ...$gaveta,
            $peca('lid_board', 'structure', 'papelão', ...$papelao),
            $peca('lid_lining', 'lining', 'revestimento interno', ...$forro),
            ...($p['lid_wrap'] === 'single'
                ? [$peca('lid_single', 'wrap', 'revestimento externo único', $g1 + 2 * $g2 + 2 * $k16, $g3 + 2 * $g2 + 2 * $k16)]
                : [
                    // T5 e T11 a T13: a emenda usa a margem da GAVETA (K14).
                    ...(LiftOffLidPieces::sideParts('lid', 'Gaveteiro', $params['lid_side_parts'] ?? [], $g1, $g3, $k14, $g2 + 2 * $k16)
                        ?? [$peca('lid_side', 'wrap', 'revestimento externo lateral', 2 * $g1 + 2 * $g3 + $k14, $g2 + 2 * $k16)]),
                    $peca('lid_top', 'wrap', 'revestimento externo do fundo', $g1, $g3),
                ]),
        ];
    }
}
