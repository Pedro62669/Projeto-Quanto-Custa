<?php

declare(strict_types=1);

namespace App\Services\Pricing;

/**
 * A placa de elevação, que os documentos repetem em todos os modelos: um
 * papelão revestido dentro da caixa, que levanta o produto.
 *
 * Códigos dos documentos: K4 comprimento, K5 largura e K6 redução (na dobrável,
 * K17, K18 e K20). Com redução a placa é a caixa menos ela, e K4 e K5 não
 * contam. Sem redução e sem as duas medidas, a caixa não tem placa.
 *
 * ⚠️  Espelha frontend/lib/pricing/elevation-plate.ts.
 */
final class ElevationPlatePieces
{
    public const KEYS = ['plate_board', 'plate_wrap'];

    /** K4, K5, K6 e a virada do revestimento (K9). */
    public const PARAMS = ['plate_length_mm', 'plate_width_mm', 'plate_reduction_mm', 'plate_wrap_margin_mm'];

    private const WRAP_MARGIN_MM = 15.0;

    /**
     * @param  array<string, mixed>  $params
     * @return list<array<string, mixed>>
     */
    public static function pieces(float $k1, float $k2, array $params = []): array
    {
        $k6 = (float) ($params['plate_reduction_mm'] ?? 0);
        $p1 = $k6 > 0 ? $k1 - $k6 : (float) ($params['plate_length_mm'] ?? 0);
        $p2 = $k6 > 0 ? $k2 - $k6 : (float) ($params['plate_width_mm'] ?? 0);

        if ($k6 > 0 && ($p1 <= 0 || $p2 <= 0)) {
            throw new \DomainException(sprintf(
                'A redução da placa de elevação (%s mm) precisa ser menor que a caixa (%s × %s mm).',
                round($k6, 1), round($k1, 1), round($k2, 1),
            ));
        }

        if ($p1 <= 0 || $p2 <= 0) {
            return [];
        }

        $k9 = (float) ($params['plate_wrap_margin_mm'] ?? self::WRAP_MARGIN_MM);

        $peca = fn (string $key, string $role, string $name, float $length, float $width): array => [
            'key' => $key, 'group' => 'plate', 'role' => $role, 'name' => "Placa de elevação — {$name}",
            'length_mm' => $length, 'width_mm' => $width, 'quantity' => 1,
        ];

        return [
            $peca('plate_board', 'structure', 'papelão', $p1, $p2),
            $peca('plate_wrap', 'wrap', 'arte ou revestimento', $p1 + 2 * $k9, $p2 + 2 * $k9),
        ];
    }
}
