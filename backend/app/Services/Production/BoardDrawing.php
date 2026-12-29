<?php

declare(strict_types=1);

namespace App\Services\Production;

use App\Enums\BoxModel;
use App\Services\Pricing\CollarBoxPieces;
use App\Services\Pricing\DrawerBoxPieces;
use App\Services\Pricing\LiftOffLidPieces;

/**
 * O papelão aberto, com as medidas de cada parte, como na "Ficha técnica de
 * produção" dos documentos 3.8.1.x: linha contínua é corte, tracejada é vinco.
 *
 * E0, a espessura do papelão, entra nas partes que cobrem a ponta de outra
 * quando a caixa é montada: duas vezes nos cortes 1 e 3, em que a parede cobre
 * as duas laterais, e uma no corte 2. O rótulo do documento é sempre "+E0"; as
 * vezes saem dos exemplos dele (15,34 e 15,17 para 15 cm e papelão de 0,17).
 *
 * Não muda o preço. As margens de corte e vinco não aparecem: são sobra em volta
 * da peça.
 */
final class BoardDrawing
{
    /** Só estes documentos trazem o desenho; o do colarinho vem sem a espessura. */
    private const COM_BASE = [
        BoxModel::RigidTelescopic, BoxModel::RigidCollar, BoxModel::RigidNeck, BoxModel::RigidMagnet,
        BoxModel::RigidBook, BoxModel::RigidBasket, BoxModel::Drawer,
    ];

    /**
     * Os desenhos das placas que a caixa tem.
     *
     * @param  array{width: float, depth: float, height: float}  $box  K1, K2 e K3.
     * @param  array{width: float, depth: float, height: float}|null  $lid  A tampa vendida.
     * @param  array<string, float>  $boards  Espessura de cada placa que vai para o corte, pela chave da peça.
     * @param  array<string, mixed>  $params
     * @return list<array<string, mixed>>
     */
    public static function forBox(BoxModel $model, array $box, ?array $lid, ?float $collarHeight, array $boards, array $params): array
    {
        if (! in_array($model, self::COM_BASE, true)) {
            return [];
        }

        $p = LiftOffLidPieces::resolve($params, LiftOffLidPieces::DEFAULTS + CollarBoxPieces::DEFAULTS + DrawerBoxPieces::DEFAULTS);
        $soma = fn (string $chave): float => $p['thickness_compensation'] === 1 ? $boards[$chave] : 0.0;
        $gaveta = $model === BoxModel::Drawer;
        $saida = [];

        if (isset($boards['base_board'])) {
            $saida[] = self::board(
                $gaveta ? 'Gaveta' : 'Base', $p['base_cut'], $box['width'], $box['depth'], $box['height'], $soma('base_board'),
            );
        }

        if (isset($boards['lid_board']) && $gaveta) {
            // O fundo do gaveteiro é G1 × G3, e as paredes têm a profundidade G2.
            $saida[] = self::board(
                'Gaveteiro', $p['shell_cut'],
                $box['width'] + $p['shell_extra_length_mm'],
                $box['height'] + $p['shell_extra_height_mm'],
                $box['depth'] + $p['shell_extra_width_mm'],
                $soma('lid_board'), ultimaParede: true,
            );
        } elseif (isset($boards['lid_board']) && $lid !== null) {
            $saida[] = self::board(
                'Tampa', $p['lid_cut'], $lid['width'], $lid['depth'], $lid['height'], $soma('lid_board'), ultimaParede: true,
            );
        }

        if (isset($boards['collar_board']) && $collarHeight !== null) {
            $saida[] = self::board(
                'Colarinho', $p['collar_cut'],
                (float) ($params['collar_length_mm'] ?? $box['width'] - $p['collar_reduction_mm']),
                (float) ($params['collar_width_mm'] ?? $box['depth'] - $p['collar_reduction_mm']),
                $collarHeight, 0.0,
            );
        }

        return $saida;
    }

    /**
     * Uma placa: fundo A × B e paredes de altura H.
     *
     * Cada medida diz o ponto dela e o lado em que o número é escrito.
     *
     * @param  float  $e  E0; zero = sem compensação.
     * @param  bool  $ultimaParede  No corte 2 da tampa e do gaveteiro a última parede também leva E0 no comprimento.
     * @return array{name: string, cut: int, width_mm: float, height_mm: float, thickness_mm: float, outline: list<array{float, float}>, cuts: list<array{array{float, float}, array{float, float}}>, folds: list<array{array{float, float}, array{float, float}}>, measures: list<array{x: float, y: float, side: string, mm: float, compensated: bool}>}
     */
    public static function board(string $name, int $cut, float $a, float $b, float $h, float $e, bool $ultimaParede = false): array
    {
        $partes = match ($cut) {
            2 => self::strip($a, $b, $h, $e, $ultimaParede ? $e : 0.0),
            3 => self::block($a, $b, $h, 2 * $e),
            default => self::cross($a, $b, $h, 2 * $e),
        };
        $arredonda = fn (array $ponto): array => [round($ponto[0], 2), round($ponto[1], 2)];
        $xs = array_column($partes['outline'], 0);
        $ys = array_column($partes['outline'], 1);

        return [
            'name' => $name,
            'cut' => $cut,
            'width_mm' => round(max($xs) - min($xs), 2),
            'height_mm' => round(max($ys) - min($ys), 2),
            'thickness_mm' => $e,
            'outline' => array_map($arredonda, $partes['outline']),
            'cuts' => $e > 0 ? array_map(fn (array $l): array => array_map($arredonda, $l), $partes['cuts']) : [],
            'folds' => array_map(fn (array $l): array => array_map($arredonda, $l), $partes['folds']),
            'measures' => array_map(fn (array $m): array => [
                'x' => round($m[0], 2), 'y' => round($m[1], 2), 'side' => $m[2], 'mm' => round($m[3], 2),
                'compensated' => ($m[4] ?? false) && $e > 0,
            ], $partes['measures']),
        ];
    }

    /** Corte 1: o fundo no meio e uma parede de cada lado. As de A levam a espessura. */
    private static function cross(float $a, float $b, float $h, float $soma): array
    {
        $x1 = $h;
        $x2 = $h + $a;
        $y1 = $h;
        $y2 = $h + $b;
        $s = $soma / 2;
        $fundo = 2 * $h + $b;
        $direita = 2 * $h + $a;

        return [
            'outline' => [
                [$x1 - $s, 0.0], [$x2 + $s, 0.0], [$x2 + $s, $y1], [$direita, $y1], [$direita, $y2], [$x2 + $s, $y2],
                [$x2 + $s, $fundo], [$x1 - $s, $fundo], [$x1 - $s, $y2], [0.0, $y2], [0.0, $y1], [$x1 - $s, $y1],
            ],
            // A parte da parede que passa do fundo é solta da lateral vizinha.
            'cuts' => [
                [[$x1 - $s, $y1], [$x1, $y1]], [[$x2, $y1], [$x2 + $s, $y1]],
                [[$x1 - $s, $y2], [$x1, $y2]], [[$x2, $y2], [$x2 + $s, $y2]],
            ],
            'folds' => [
                [[$x1, $y1], [$x2, $y1]], [[$x2, $y1], [$x2, $y2]], [[$x1, $y2], [$x2, $y2]], [[$x1, $y1], [$x1, $y2]],
            ],
            'measures' => [
                [$x1 + $a / 2, 0.0, 'top', $a + $soma, true],
                [$x1 + $a / 2, $fundo, 'bottom', $a + $soma, true],
                [0.0, $y1 + $b / 2, 'left', $b],
                [$x1 - $s, $h / 2, 'left', $h],
                [$x1 - $s, $y2 + $h / 2, 'left', $h],
                [$h / 2, $y2, 'bottom', $h],
                [$x2 + $h / 2, $y2, 'bottom', $h],
                [$x1 + $a / 2, $y2, 'top', $a],
                [$x1, $y1 + $b / 2, 'right', $b],
            ],
        ];
    }

    /** Corte 2: as quatro paredes em tira, com o fundo preso na segunda. */
    private static function strip(float $a, float $b, float $h, float $e, float $final): array
    {
        $x1 = $b;
        $x2 = $b + $a;
        $x3 = 2 * $b + $a;
        $x4 = $x3 + $a + $final;
        $alta = $h + $e;

        return [
            'outline' => [
                [0.0, 0.0], [$x4, 0.0], [$x4, $alta], [$x2, $alta], [$x2, $h + $b], [$x1, $h + $b], [$x1, $alta], [0.0, $alta],
            ],
            // As paredes que descem a mais são soltas do fundo.
            'cuts' => [[[$x1, $h], [$x1, $alta]], [[$x2, $h], [$x2, $alta]]],
            'folds' => [
                [[$x1, 0.0], [$x1, $h]], [[$x2, 0.0], [$x2, $h]], [[$x3, 0.0], [$x3, $alta]], [[$x1, $h], [$x2, $h]],
            ],
            'measures' => [
                [$b / 2, 0.0, 'top', $b],
                [$x1 + $a / 2, 0.0, 'top', $a],
                [$x2 + $b / 2, 0.0, 'top', $b],
                [($x3 + $x4) / 2, 0.0, 'top', $a + $final, $final > 0],
                [0.0, $alta / 2, 'left', $alta, true],
                [$x1, $h / 2, 'right', $h],
                [$x4, $alta / 2, 'right', $alta, true],
                [$x1, $h + $b / 2, 'left', $b],
                [$x1 + $a / 2, $h + $b, 'bottom', $a],
            ],
        ];
    }

    /** Corte 3: três paredes em cima; embaixo o fundo e a quarta, com a espessura. */
    private static function block(float $a, float $b, float $h, float $soma): array
    {
        $x1 = $b;
        $x2 = $b + $a;
        $s = $soma / 2;
        $fundo = 2 * $h + $b;

        return [
            'outline' => [
                [0.0, 0.0], [$x2 + $b, 0.0], [$x2 + $b, $h], [$x2 + $s, $h],
                [$x2 + $s, $fundo], [$x1 - $s, $fundo], [$x1 - $s, $h], [0.0, $h],
            ],
            'cuts' => [[[$x1 - $s, $h], [$x1, $h]], [[$x2, $h], [$x2 + $s, $h]]],
            'folds' => [
                [[$x1, 0.0], [$x1, $h]], [[$x2, 0.0], [$x2, $h]], [[$x1, $h], [$x2, $h]],
                [[$x1 - $s, $h + $b], [$x2 + $s, $h + $b]],
            ],
            'measures' => [
                [$b / 2, 0.0, 'top', $b],
                [$x1 + $a / 2, 0.0, 'top', $a],
                [$x2 + $b / 2, 0.0, 'top', $b],
                [0.0, $h / 2, 'left', $h],
                [$x1 - $s, $h + $b / 2, 'left', $b],
                [$x1 - $s, $h + $b + $h / 2, 'left', $h],
                [$x1 + $a / 2, $h, 'top', $a],
                [$x1 + $a / 2, $h + $b, 'top', $a + $soma, true],
                [$x1 + $a / 2, $fundo, 'bottom', $a + $soma, true],
            ],
        ];
    }
}
