<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Enums\MaterialUnit;
use App\Models\Material;
use App\Services\Pricing\SheetYieldCalculator;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;

/**
 * Custo de material por folha. Puro, como o PricingEngineTest: sem banco.
 *
 * O caso-base é o exemplo dos documentos 3.8.1.x — peça de 34 × 29 cm numa
 * folha de 100 × 80 cm a R$ 8,22 —, com os valores conferidos à mão.
 */
class SheetYieldCalculatorTest extends TestCase
{
    /** @return array<string, mixed> */
    private function linha(array $o = []): array
    {
        return (new SheetYieldCalculator)->line(...[
            'pieceWidthMm' => 340, 'pieceLengthMm' => 290,
            'quantityPerBox' => 1, 'orderQuantity' => 10,
            'sheetWidthMm' => 1000, 'sheetLengthMm' => 800,
            'sheetCost' => 8.22, 'allowRotation' => true,
            ...$o,
        ]);
    }

    #[Test]
    public function sem_girar_da_o_valor_por_peca_do_documento(): void
    {
        // 1000/340 = 2,94 → 2 e 800/290 = 2,76 → 2: rende 4.
        // 8,22 ÷ 4 = 2,055 por peça (o documento mostra R$ 2,06); × 10 = 20,55.
        // Compram-se 3 folhas, mas a sobra da terceira não é cobrada.
        $r = $this->linha(['allowRotation' => false]);

        $this->assertSame(4, $r['per_sheet']);
        $this->assertSame(3, $r['sheets']);
        $this->assertSame(20.55, $r['total_cost']);
        $this->assertSame(2.055, $r['cost_per_box']);
    }

    #[Test]
    public function girar_a_peca_rende_mais_e_barateia_cada_uma(): void
    {
        // Girada: 1000/290 → 3 e 800/340 → 2: rende 6. 8,22 ÷ 6 = 1,37.
        $r = $this->linha();

        $this->assertSame(6, $r['per_sheet']);
        $this->assertTrue($r['rotated']);
        $this->assertSame(2, $r['sheets']);
        $this->assertSame(1.37, $r['cost_per_box']);
        $this->assertSame(13.7, $r['total_cost']);
    }

    #[Test]
    public function no_empate_a_peca_fica_na_posicao_original(): void
    {
        $this->assertFalse($this->linha(['pieceWidthMm' => 220, 'pieceLengthMm' => 220])['rotated']);
    }

    #[Test]
    public function a_folha_extra_so_entra_quando_o_lote_passa_da_conta(): void
    {
        // Rende 6: 12 peças fecham 2 folhas; a 13ª abre a terceira.
        $this->assertSame(2, $this->linha(['orderQuantity' => 12])['sheets']);
        $this->assertSame(3, $this->linha(['orderQuantity' => 13])['sheets']);
    }

    #[Test]
    public function o_tamanho_do_pedido_nao_muda_o_custo_por_caixa(): void
    {
        // Uma caixa só paga o pedaço dela, e não a folha inteira.
        $uma = $this->linha(['orderQuantity' => 1]);

        $this->assertSame(1, $uma['sheets']);
        $this->assertSame(1.37, $uma['total_cost']);
        $this->assertSame($uma['cost_per_box'], $this->linha(['orderQuantity' => 13])['cost_per_box']);
    }

    #[Test]
    public function as_pecas_por_caixa_multiplicam_o_pedido(): void
    {
        // 2 por caixa × 75 caixas = 150 peças ÷ 6 = 25 folhas.
        $r = $this->linha(['quantityPerBox' => 2, 'orderQuantity' => 75]);

        $this->assertSame(150, $r['pieces']);
        $this->assertSame(25, $r['sheets']);
    }

    #[Test]
    public function peca_maior_que_a_folha_conta_uma_por_folha_e_e_sinalizada(): void
    {
        $r = $this->linha(['pieceWidthMm' => 1200]);

        $this->assertFalse($r['fits']);
        $this->assertSame(1, $r['per_sheet']);
        $this->assertSame(10, $r['sheets']);
    }

    #[Test]
    public function o_ponto_flutuante_nao_perde_uma_peca_que_cabe(): void
    {
        // 0,1 × 3200 passa de 320 por um fio, e 960 ÷ isso daria 2,99…
        $r = $this->linha([
            'pieceWidthMm' => 0.1 * 3200 + 1e-10, 'pieceLengthMm' => 220,
            'sheetWidthMm' => 960, 'sheetLengthMm' => 660, 'allowRotation' => false,
        ]);

        $this->assertSame(9, $r['per_sheet']);
    }

    #[Test]
    public function sem_medida_da_folha_a_conta_e_recusada(): void
    {
        $this->expectException(\DomainException::class);
        $this->expectExceptionMessage('Cadastre a medida da folha');

        $this->linha(['sheetWidthMm' => 0]);
    }

    #[Test]
    public function o_valor_da_folha_sai_do_lote_com_frete_ou_do_metro_quadrado(): void
    {
        // Exemplo do cadastro de insumos: (155 + 58,30) ÷ 40 = 5,3325 a folha.
        $lote = new Material([
            'cost_unit' => MaterialUnit::SquareMeter, 'cost_per_unit' => 99,
            'sheet_width_mm' => 800, 'sheet_length_mm' => 1000,
            'lot_quantity' => 40, 'lot_purchase_cost' => 155.00, 'lot_freight_cost' => 58.30,
        ]);
        $this->assertEqualsWithDelta(5.3325, $lote->costPerSheet(), 0.000001);

        // Sem lote: R$ 9,80/m² × 0,8 m² = 7,84.
        $metro = new Material([
            'cost_unit' => MaterialUnit::SquareMeter, 'cost_per_unit' => 9.80,
            'sheet_width_mm' => 800, 'sheet_length_mm' => 1000,
        ]);
        $this->assertEqualsWithDelta(7.84, $metro->costPerSheet(), 0.000001);

        // Sem medida da folha não há folha a cobrar.
        $this->assertNull((new Material([
            'cost_unit' => MaterialUnit::SquareMeter, 'cost_per_unit' => 9.80,
        ]))->costPerSheet());
    }
}
