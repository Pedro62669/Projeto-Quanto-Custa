<?php

declare(strict_types=1);

namespace App\Services\Pricing;

/**
 * As peças da caixa tampa solta, como a ficha técnica de materiais as lista.
 *
 * Transcrição do documento 3.8.1.3 (Caixa tampa solta), grupos 1 e 2. Os
 * códigos nos comentários são os de lá: K1 comprimento, K2 largura, K3 altura
 * da base, K3T altura da tampa, K7 acréscimo da tampa. Aqui as medidas estão em
 * mm, `length_mm` é a coluna COMPRIMENTO e `width_mm` a coluna LARGURA.
 *
 * ⚠️  As fórmulas seguem o documento AO PÉ DA LETRA, por decisão do dono do
 * produto, inclusive onde a tampa usa uma medida da base (T3 e T5, marcadas
 * abaixo). Não "consertar" sem combinar com ele.
 *
 * ⚠️  Espelha frontend/lib/pricing/lift-off-lid.ts.
 */
final class LiftOffLidPieces
{
    /** Os valores que o documento manda usar quando a pessoa não informa. */
    public const DEFAULTS = [
        // Corte 1 (cruz, o padrão) ou 2 (laterais em tira).
        'base_cut' => 1,
        'lid_cut' => 1,
        // K12 e K12T: 'split' = lateral e fundo; 'single' = revestimento único.
        'base_wrap' => 'split',
        'lid_wrap' => 'split',
        // K13 e K13T: virada do revestimento interno.
        'base_lining_margin_mm' => 10.0,
        'lid_lining_margin_mm' => 10.0,
        // K14 e K16: virada do revestimento externo.
        'base_wrap_margin_mm' => 15.0,
        'lid_wrap_margin_mm' => 15.0,
        // K15: folga da placa para corte e vinco.
        'die_cut_margin_mm' => 0.0,
    ];

    /** As linhas da base, que a caixa ímã e a cesta também têm. */
    public const BASE_KEYS = [
        'base_board', 'base_lining', 'base_side', 'base_side_1', 'base_side_2', 'base_side_3',
        'base_bottom', 'base_single',
    ];

    /** Todas as linhas possíveis — nem todas existem ao mesmo tempo. */
    public const KEYS = [
        ...self::BASE_KEYS,
        'lid_board', 'lid_lining', 'lid_side', 'lid_side_1', 'lid_side_2', 'lid_side_3',
        'lid_top', 'lid_single',
    ];

    /** Nem papelão nem revestimento: só são cobradas com material escolhido. */
    public const WITHOUT_DEFAULT_MATERIAL = ['collar_acetate', 'fold_tape'];

    /** Em quantas partes a tira lateral pode ser dividida (B11 a B13, T11 a T13). */
    public const MAX_SIDE_PARTS = 3;

    /**
     * @param  array{width: float, depth: float, height: float}  $lid
     * @param  array<string, mixed>  $params  Ver DEFAULTS; o que faltar usa o padrão.
     * @return list<array{key: string, group: string, role: string, name: string, length_mm: float, width_mm: float, quantity: int}>
     */
    public static function pieces(float $k1, float $k3, float $k2, array $lid, array $params = []): array
    {
        $p = self::resolve($params);

        $k14 = $p['base_wrap_margin_mm'];
        $k15 = $p['die_cut_margin_mm'];
        $k16 = $p['lid_wrap_margin_mm'];

        // K13 zero = o acabamento é feito antes do corte: vale a folga da placa.
        $k13 = $p['base_lining_margin_mm'] > 0 ? $p['base_lining_margin_mm'] : $k15;
        $k13t = $p['lid_lining_margin_mm'] > 0 ? $p['lid_lining_margin_mm'] : $k15;

        // K1 + K7 e K2 + K7.
        $t1 = $lid['width'];
        $t2 = $lid['depth'];
        $k3t = $lid['height'];

        // T3, corte 1: com K13T informado o documento soma a altura da BASE (K3).
        $alturaT3 = $p['lid_lining_margin_mm'] > 0 ? $k3 : $k3t;

        return [
            // ── Grupo 1: base ────────────────────────────────────────────────
            $p['base_cut'] === 2
                ? self::piece('base_board', 'base', 'structure', 'Base — papelão', 2 * $k1 + 2 * $k2 + 2 * $k15, $k3 + $k2 + 2 * $k15)
                : self::piece('base_board', 'base', 'structure', 'Base — papelão', $k1 + 2 * $k3 + 2 * $k15, $k2 + 2 * $k3 + 2 * $k15),
            $p['base_cut'] === 2
                ? self::piece('base_lining', 'base', 'lining', 'Base — revestimento interno', 2 * $k1 + 2 * $k2 + 2 * $k13, $k3 + $k2 + 2 * $k13)
                : self::piece('base_lining', 'base', 'lining', 'Base — revestimento interno', $k1 + 2 * $k3 + 2 * $k13, $k2 + 2 * $k3 + 2 * $k13),
            ...($p['base_wrap'] === 'single'
                ? [self::piece('base_single', 'base', 'wrap', 'Base — revestimento externo único', $k1 + 2 * $k3 + 2 * $k14, $k2 + 2 * $k3 + 2 * $k14)]
                : [
                    ...(self::sideParts('base', 'Base', $params['base_side_parts'] ?? [], $k1, $k2, $k14, $k3 + 2 * $k14)
                        ?? [self::piece('base_side', 'base', 'wrap', 'Base — revestimento externo lateral', 2 * $k1 + 2 * $k2 + $k14, $k3 + 2 * $k14)]),
                    self::piece('base_bottom', 'base', 'wrap', 'Base — revestimento externo do fundo', $k1, $k2),
                ]),

            // ── Grupo 2: tampa ───────────────────────────────────────────────
            $p['lid_cut'] === 2
                ? self::piece('lid_board', 'lid', 'structure', 'Tampa — papelão', 2 * $t1 + 2 * $t2 + 2 * $k15, $k3t + $t2 + 2 * $k15)
                : self::piece('lid_board', 'lid', 'structure', 'Tampa — papelão', $t1 + 2 * $k3t + 2 * $k15, $t2 + 2 * $k3t + 2 * $k15),
            $p['lid_cut'] === 2
                // T3, corte 2: a largura entra SEM o acréscimo da tampa (K2).
                ? self::piece('lid_lining', 'lid', 'lining', 'Tampa — revestimento interno', 2 * $t1 + 2 * $k2 + 2 * $k13t, $k3t + $t2 + 2 * $k13t)
                : self::piece('lid_lining', 'lid', 'lining', 'Tampa — revestimento interno', $t1 + 2 * $alturaT3 + 2 * $k13t, $t2 + 2 * $k3t + 2 * $k13t),
            ...($p['lid_wrap'] === 'single'
                ? [self::piece('lid_single', 'lid', 'wrap', 'Tampa — revestimento externo único', $t1 + 2 * $k3t + 2 * $k16, $t2 + 2 * $k3t + 2 * $k16)]
                : [
                    // T5: a emenda da lateral usa a margem da BASE (K14).
                    // T11 a T13: K1 e K2 da BASE, sem o acréscimo da tampa.
                    ...(self::sideParts('lid', 'Tampa', $params['lid_side_parts'] ?? [], $k1, $k2, $k14, $k3t + 2 * $k16)
                        ?? [self::piece('lid_side', 'lid', 'wrap', 'Tampa — revestimento externo lateral', 2 * $t1 + 2 * $t2 + $k14, $k3t + 2 * $k16)]),
                    self::piece('lid_top', 'lid', 'wrap', 'Tampa — revestimento externo superior', $t1, $t2),
                ]),
        ];
    }

    /**
     * A base sem a tampa: a caixa ímã e a cesta ou bandeja (documentos 3.8.1.2 e
     * 3.8.1.10). As fórmulas são as mesmas, menos B5, em que a margem K14 entra
     * duas vezes, e não uma como na tampa solta.
     *
     * @param  array<string, mixed>  $params
     * @return list<array<string, mixed>>
     */
    public static function baseAlone(float $k1, float $k3, float $k2, array $params = []): array
    {
        $k14 = self::resolve($params)['base_wrap_margin_mm'];
        $saida = [];

        foreach (self::pieces($k1, $k3, $k2, ['width' => $k1, 'depth' => $k2, 'height' => $k3], $params) as $x) {
            if ($x['group'] !== 'base') {
                continue;
            }

            if ($x['key'] === 'base_side') {
                $x['length_mm'] = 2 * $k1 + 2 * $k2 + 2 * $k14;
            }

            $saida[] = $x;
        }

        return $saida;
    }

    /**
     * A tira lateral dividida: em cada parte, quantas vezes entram K1, K2 e a
     * virada K14. Null = não dividida. Parte sem medida nenhuma não vira peça.
     *
     * @param  list<array{length: int, width: int, margin: int}>  $parts
     * @return list<array<string, mixed>>|null
     */
    private static function sideParts(string $group, string $label, array $parts, float $k1, float $k2, float $k14, float $width): ?array
    {
        if ($parts === []) {
            return null;
        }

        $saida = [];

        foreach (array_values($parts) as $i => $parte) {
            $comprimento = $k1 * $parte['length'] + $k2 * $parte['width'] + $k14 * $parte['margin'];

            if ($comprimento > 0) {
                $n = $i + 1;
                $saida[] = self::piece("{$group}_side_{$n}", $group, 'wrap', "{$label} — revestimento externo lateral, parte {$n}", $comprimento, $width);
            }
        }

        return $saida;
    }

    /**
     * Os parâmetros com os padrões no lugar do que faltou.
     *
     * @param  array<string, mixed>  $params
     * @param  array<string, mixed>  $defaults
     * @return array<string, mixed>
     */
    public static function resolve(array $params, array $defaults = self::DEFAULTS): array
    {
        $saida = $defaults;

        foreach ($saida as $chave => $padrao) {
            if (! isset($params[$chave])) {
                continue;
            }

            $saida[$chave] = match (true) {
                is_int($padrao) => (int) $params[$chave],
                is_float($padrao) => (float) $params[$chave],
                default => (string) $params[$chave],
            };
        }

        return $saida;
    }

    /** @return array{key: string, group: string, role: string, name: string, length_mm: float, width_mm: float, quantity: int} */
    private static function piece(string $key, string $group, string $role, string $name, float $length, float $width): array
    {
        return [
            'key' => $key, 'group' => $group, 'role' => $role, 'name' => $name,
            'length_mm' => $length, 'width_mm' => $width, 'quantity' => 1,
        ];
    }
}
