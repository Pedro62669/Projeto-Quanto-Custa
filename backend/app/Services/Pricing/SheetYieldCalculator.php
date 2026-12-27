<?php

declare(strict_types=1);

namespace App\Services\Pricing;

/**
 * Custo de material por FOLHA: quantas peças cabem, e quanto de folha cada uma
 * gasta.
 *
 * É a conta da ficha técnica de materiais (documentos 3.8.1.x). Cada peça da
 * caixa é uma linha, com a folha de onde sai:
 *
 *   rende  = quantas cabem no comprimento × quantas cabem na largura, só inteiros
 *   peça   = valor da folha ÷ rende
 *   custo  = peças do pedido × valor da peça
 *
 * Cobra-se a parte USADA da folha, como nos documentos: a sobra continua no
 * estoque de quem produz. As folhas inteiras (`sheets`) saem junto, mas só para
 * a lista de compras — elas não entram no custo.
 *
 * ⚠️  Espelha frontend/lib/pricing/sheet-yield.ts, com paridade conferida por
 * `npm run test:parity`. Ainda NÃO alimenta o PricingEngine: entra no preço
 * modelo a modelo.
 */
class SheetYieldCalculator
{
    /**
     * Folga contra o erro do ponto flutuante: 960 ÷ (0,1 × 3200) dá 2,9999…, e
     * o truncamento perderia uma peça que cabe.
     */
    private const EPSILON = 1e-9;

    /**
     * Quantas peças cabem numa folha.
     *
     * Com a rotação liberada, vale a posição que rende mais; no empate, a
     * original. Todas as peças ficam na mesma posição — misturar as duas é
     * trabalho do plano de corte, e o preço não pode depender dele.
     *
     * Peça maior que a folha rende 1 e volta com `fits` falso, como o documento
     * pede: a tela sinaliza em vermelho e a pessoa resolve (emenda ou outra
     * folha), em vez de o orçamento travar no meio da digitação.
     *
     * @return array{per_sheet: int, rotated: bool, fits: bool}
     */
    public function yield(
        float $pieceWidthMm,
        float $pieceLengthMm,
        float $sheetWidthMm,
        float $sheetLengthMm,
        bool $allowRotation = true,
    ): array {
        if ($pieceWidthMm <= 0 || $pieceLengthMm <= 0) {
            throw new \DomainException('A peça precisa ter comprimento e largura.');
        }

        if ($sheetWidthMm <= 0 || $sheetLengthMm <= 0) {
            throw new \DomainException('Cadastre a medida da folha do material para calcular o rendimento.');
        }

        $original = $this->fit($sheetWidthMm, $pieceWidthMm) * $this->fit($sheetLengthMm, $pieceLengthMm);

        $girada = $allowRotation
            ? $this->fit($sheetWidthMm, $pieceLengthMm) * $this->fit($sheetLengthMm, $pieceWidthMm)
            : 0;

        $melhor = max($original, $girada);

        return [
            'per_sheet' => max($melhor, 1),
            'rotated' => $girada > $original,
            'fits' => $melhor > 0,
        ];
    }

    /**
     * Uma linha da ficha: peças, custo do pedido e folhas a comprar.
     *
     * @param  int  $quantityPerBox  Quantas desta peça vão em CADA caixa.
     * @param  int  $orderQuantity  Quantas caixas o pedido tem.
     * @return array{
     *     per_sheet: int, rotated: bool, fits: bool,
     *     pieces: int, sheets: int, total_cost: float, cost_per_box: float
     * }
     */
    public function line(
        float $pieceWidthMm,
        float $pieceLengthMm,
        int $quantityPerBox,
        int $orderQuantity,
        float $sheetWidthMm,
        float $sheetLengthMm,
        float $sheetCost,
        bool $allowRotation = true,
    ): array {
        if ($quantityPerBox < 1 || $orderQuantity < 1) {
            throw new \DomainException('Informe ao menos uma peça por caixa e uma caixa no pedido.');
        }

        $rende = $this->yield($pieceWidthMm, $pieceLengthMm, $sheetWidthMm, $sheetLengthMm, $allowRotation);

        $pecas = $quantityPerBox * $orderQuantity;
        $folhas = intdiv($pecas + $rende['per_sheet'] - 1, $rende['per_sheet']);

        // Pelas PEÇAS, e não pelas folhas: a sobra da última não é cobrada.
        $total = $pecas * $sheetCost / $rende['per_sheet'];

        return [
            ...$rende,
            'pieces' => $pecas,
            'sheets' => $folhas,
            'total_cost' => round($total, 2),
            // 4 casas: é valor unitário, e volta a ser multiplicado pelo lote.
            'cost_per_box' => round($total / $orderQuantity, 4),
        ];
    }

    private function fit(float $folha, float $peca): int
    {
        return (int) floor($folha / $peca + self::EPSILON);
    }
}
