<?php

declare(strict_types=1);

namespace App\Services\Pricing;

/**
 * As peças da caixa tampa solta COM COLARINHO (documento 3.8.1.3, grupos 1 a 3).
 *
 * Base e tampa são as da tampa solta sem o acréscimo K7: as duas têm a mesma
 * seção, K1 × K2. O que este documento acrescenta é o colarinho. Códigos: C1
 * tipo, C2 altura, C3 redução, C4 comprimento, C5 largura, C6 margem, C7
 * revestimento.
 *
 * As medidas informadas são as da CAIXA, e a altura é a da BASE (K3) — e não o
 * vão dentro do colarinho, como era antes do motor 1.7.0.
 *
 * ⚠️  Fórmulas AO PÉ DA LETRA, por decisão do dono do produto, inclusive CL3,
 * CL4 e CL6, marcadas abaixo. Não "consertar" sem combinar com ele.
 *
 * ⚠️  Espelha frontend/lib/pricing/collar-box.ts.
 */
final class CollarBoxPieces
{
    public const DEFAULTS = [
        // C1: 'board' = bandeja com fundo; 'sides' = só as laterais; 'acetate'.
        'collar_type' => 'board',
        // Corte 1 (cruz) ou 2 (laterais em tira); só na bandeja.
        'collar_cut' => 1,
        // C7: 'single' = único; 'split' = interno e externo; só na bandeja.
        'collar_wrap' => 'single',
        // C3: quanto o colarinho é menor que a caixa.
        'collar_reduction_mm' => 5.0,
        // C6.
        'collar_wrap_margin_mm' => 15.0,
    ];

    /** C4 e C5 digitados; sem eles, a caixa menos a redução. */
    public const OPTIONAL = ['collar_length_mm', 'collar_width_mm'];

    /** Terminar em `_board` é o que marca a peça de papelão. */
    public const KEYS = [
        'collar_board', 'collar_long_board', 'collar_short_board',
        'collar_lining', 'collar_side', 'collar_single', 'collar_strip', 'collar_acetate',
    ];

    /** Pescoço sugerido, em fração da base mais a tampa. */
    private const NECK_RATIO = 0.15;

    /**
     * A faixa do colarinho que fica à mostra, na caixa com pescoço.
     *
     * Ela entra na conta como se a tampa fosse mais alta: quem chama soma o
     * pescoço à altura da tampa em collar() e interior(), e nunca em pieces().
     */
    public static function neck(float $k3, float $lidHeight, ?float $informado): float
    {
        return $informado ?? self::NECK_RATIO * ($k3 + $lidHeight);
    }

    /**
     * C2, C4 e C5, ou a recusa quando a caixa não fecha.
     *
     * Sem altura informada o colarinho vai até o teto da tampa: as duas alturas
     * menos o fundo da base e o teto.
     *
     * @param  array<string, mixed>  $params
     * @return array{height: float, length: float, width: float}
     */
    public static function collar(float $k1, float $k3, float $k2, float $lidHeight, ?float $height, float $t, array $params): array
    {
        $p = LiftOffLidPieces::resolve($params, self::DEFAULTS);

        $c4 = (float) ($params['collar_length_mm'] ?? $k1 - $p['collar_reduction_mm']);
        $c5 = (float) ($params['collar_width_mm'] ?? $k2 - $p['collar_reduction_mm']);

        if ($c4 <= 0 || $c5 <= 0 || $c4 > $k1 || $c5 > $k2) {
            throw new \DomainException(sprintf(
                'O colarinho (%s × %s mm) precisa ser menor que a caixa (%s × %s mm). Ajuste a redução ou as medidas dele.',
                round($c4, 1), round($c5, 1), round($k1, 1), round($k2, 1),
            ));
        }

        return ['height' => self::height($k3, $lidHeight, $height, $t), 'length' => $c4, 'width' => $c5];
    }

    /** C2 (K18 na redonda), ou a recusa quando ele não cabe ou não passa da base. */
    public static function height(float $k3, float $lidHeight, ?float $height, float $t): float
    {
        $teto = $k3 + $lidHeight - 2 * $t;
        $c2 = $height ?? $teto;

        if ($c2 > $teto + 0.001) {
            throw new \DomainException(sprintf(
                'O colarinho (%s mm) não cabe na caixa fechada: até o teto da tampa são %s mm. '
                .'Diminua a altura do colarinho.',
                round($c2, 1), round($teto, 1),
            ));
        }

        // Ele assenta no fundo da base, e precisa passar da borda dela.
        if ($t + $c2 <= $k3) {
            throw new \DomainException(sprintf(
                'O colarinho (%s mm) não passa da borda da base (%s mm): a tampa não teria onde '
                .'encaixar. Aumente a altura do colarinho ou da tampa.',
                round($c2, 1), round($k3 - $t, 1),
            ));
        }

        return $c2;
    }

    /**
     * O vão que sobra para o produto e para o berço, em mm.
     *
     * @param  array{height: float, length: float, width: float}  $collar
     * @param  array<string, mixed>  $params
     * @return array{width: float, height: float, depth: float}
     */
    public static function interior(float $k3, float $lidHeight, array $collar, float $t, array $params): array
    {
        $tipo = LiftOffLidPieces::resolve($params, self::DEFAULTS)['collar_type'];

        // O acetato não tem espessura que conte; só a bandeja tem fundo próprio.
        $parede = $tipo === 'acetate' ? 0.0 : 2 * $t;
        $fundos = $tipo === 'board' ? 3 * $t : 2 * $t;

        return [
            'width' => max($collar['length'] - $parede, 1.0),
            'height' => max($k3 + $lidHeight - $fundos, 1.0),
            'depth' => max($collar['width'] - $parede, 1.0),
        ];
    }

    /**
     * @param  array{height: float, length: float, width: float}  $collar  De collar().
     * @param  array<string, mixed>  $params
     * @return list<array<string, mixed>>
     */
    public static function pieces(float $k1, float $k3, float $k2, float $lidHeight, array $collar, array $params = []): array
    {
        $comum = LiftOffLidPieces::resolve($params);
        $p = LiftOffLidPieces::resolve($params, self::DEFAULTS);

        // T1 a T10 são as da tampa solta com K7 zero: aqui a tampa tem a seção
        // da base. (T5 ainda cita K7, que este documento não define.)
        $pecas = LiftOffLidPieces::pieces(
            $k1, $k3, $k2, ['width' => $k1, 'depth' => $k2, 'height' => $lidHeight], $params,
            viradasB5: 1, // Neste documento a B5 soma K14 uma vez.
        );

        // A bandeja do colarinho cobre a base por dentro: sem revestimento lá.
        if ($p['collar_type'] === 'board') {
            $pecas = array_values(array_filter($pecas, fn (array $x): bool => $x['key'] !== 'base_lining'));
        }

        return [...$pecas, ...self::collarPieces($k2, $k3, $collar, $comum, $p)];
    }

    /**
     * @param  array{height: float, length: float, width: float}  $collar
     * @param  array<string, mixed>  $comum
     * @param  array<string, mixed>  $p
     * @return list<array<string, mixed>>
     */
    private static function collarPieces(float $k2, float $k3, array $collar, array $comum, array $p): array
    {
        ['height' => $c2, 'length' => $c4, 'width' => $c5] = $collar;
        $c6 = $p['collar_wrap_margin_mm'];
        $k13 = $comum['base_lining_margin_mm'];
        $k14 = $comum['base_wrap_margin_mm'];
        $k15 = $comum['die_cut_margin_mm'];

        $peca = fn (string $key, string $role, string $name, float $length, float $width, int $quantity = 1): array => [
            'key' => $key, 'group' => 'collar', 'role' => $role, 'name' => "Colarinho — {$name}",
            'length_mm' => $length, 'width_mm' => $width, 'quantity' => $quantity,
        ];

        if ($p['collar_type'] === 'acetate') {
            return [$peca('collar_acetate', 'wrap', 'acetato', 2 * $c4 + 2 * $c5 + $k14, $c2)];
        }

        if ($p['collar_type'] === 'sides') {
            return [
                $peca('collar_long_board', 'structure', 'lateral maior, papelão', $c4, $c2, 2),
                $peca('collar_short_board', 'structure', 'lateral menor, papelão', $c5, $c2, 2),
                $peca('collar_strip', 'wrap', 'revestimento das laterais', 2 * $c4 + 2 * $c5 + $k14, $c2 + $c6),
            ];
        }

        $emTira = $p['collar_cut'] === 2;

        $papelao = $emTira
            ? $peca('collar_board', 'structure', 'papelão', 2 * $c4 + 2 * $c5 + 2 * $k15, $c2 + $c5 + 2 * $k15)
            : $peca('collar_board', 'structure', 'papelão', $c4 + 2 * $c2 + 2 * $k15, $c5 + 2 * $c2 + 2 * $k15);

        if ($p['collar_wrap'] === 'single') {
            return [$papelao, $peca('collar_single', 'wrap', 'revestimento único', $c4 + 2 * $c2 + $c6, $c5 + 2 * $c2 + $c6)];
        }

        $margem = $k13 > 0 ? $k13 : $k15;

        return [
            $papelao,
            match (true) {
                $emTira => $peca('collar_lining', 'lining', 'revestimento interno', 2 * $c4 + 2 * $c5 + 2 * $margem, $c2 + $c5 + 2 * $margem),
                // CL3 e CL4, corte 1 com K13: o documento usa a altura da BASE
                // (K3) nas duas, e a largura da CAIXA (K2) na segunda.
                $k13 > 0 => $peca('collar_lining', 'lining', 'revestimento interno', $c4 + 2 * $k3 + 2 * $k13, $k2 + 2 * $k3 + 2 * $k13),
                default => $peca('collar_lining', 'lining', 'revestimento interno', $c4 + 2 * $c2 + 2 * $k15, $c5 + 2 * $c2 + 2 * $k15),
            },
            // CL6: o documento soma C4 (o comprimento), e não a margem C6.
            $peca('collar_side', 'wrap', 'revestimento externo das laterais', 2 * $c4 + 2 * $c5 + $k14, $c2 + $c4),
        ];
    }
}
