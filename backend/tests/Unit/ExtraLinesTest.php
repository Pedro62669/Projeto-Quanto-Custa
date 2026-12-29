<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Services\Pricing\ExtraLines;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;

/** Os modelos prontos de "Outros campos" do 3.8.1.2 e os regimes de cobrança. */
class ExtraLinesTest extends TestCase
{
    /** @return iterable<string, array{string, array<string, mixed>, float, float}> */
    public static function modelos(): iterable
    {
        yield 'papel' => ['paper_base', [], 150, 210];
        yield 'papelão corte 1' => ['board_cut_1', [], 150, 210];
        yield 'papelão corte 2, como está escrito' => ['board_cut_2', [], 210, 180];
        yield 'revestimento corte 1' => ['lining_cut_1', [], 150, 210];
        yield 'revestimento corte 2' => ['lining_cut_2', [], 210, 180];
        yield 'externo' => ['outer_wrap', ['times_length' => 2, 'times_width' => 1, 'top_mm' => 15, 'bottom_mm' => 10], 270, 55];
    }

    /** O exemplo do documento: 6 × 12 × 3, com 1,5 cm de margem. */
    #[Test]
    #[DataProvider('modelos')]
    public function a_medida_sai_do_modelo_pronto(string $tipo, array $o, float $comprimento, float $largura): void
    {
        $this->assertEquals(['length' => $comprimento, 'width' => $largura], ExtraLines::modelSize([
            'type' => $tipo, 'length_mm' => 60, 'width_mm' => 120, 'height_mm' => 30, 'margin_mm' => 15, ...$o,
        ]));
    }

    private function linha(array $linha, ?array $custo, int $pedido = 100): array
    {
        $padrao = ['id' => 'a', 'group' => 'other', 'kind' => 'other', 'name' => 'Fita', 'quantity' => 1];
        $semNada = ['cost_per_m2' => null, 'cost_per_piece' => null, 'sheet_cost' => null, 'sheet_width_mm' => null, 'sheet_length_mm' => null, 'allow_rotation' => true];

        return ExtraLines::consumption(
            [[...$padrao, ...$linha]], ['a' => $custo === null ? null : [...$semNada, ...$custo]], $pedido, 10,
        )['lines'][0];
    }

    #[Test]
    public function por_folha_o_custo_e_o_valor_dividido_pelo_que_rende(): void
    {
        // 660 × 960 com peça de 210 × 290: 9 (3 × 3).
        $l = $this->linha(['length_mm' => 290, 'width_mm' => 210], ['sheet_cost' => 9.0, 'sheet_width_mm' => 660.0, 'sheet_length_mm' => 960.0]);

        $this->assertSame([9, 12, 1.0, true], [$l['per_sheet'], $l['sheets'], $l['cost_per_box'], $l['fits']]);
    }

    #[Test]
    public function por_peca_por_area_e_o_que_falta(): void
    {
        $this->assertSame(1.7, $this->linha(['quantity' => 2], ['cost_per_piece' => 0.85])['cost_per_box']);

        // 0,06 m² × 10 % de perda × R$ 5.
        $area = $this->linha(['length_mm' => 300, 'width_mm' => 200], ['cost_per_m2' => 5.0]);
        $this->assertSame([true, 0.33], [$area['by_area'], $area['cost_per_box']]);

        $this->assertSame('material', $this->linha(['length_mm' => 300, 'width_mm' => 200], null)['missing']);
        $this->assertSame('size', $this->linha(['length_mm' => 300], ['cost_per_m2' => 5.0])['missing']);
    }

    #[Test]
    public function peca_maior_que_a_folha_rende_uma_e_avisa(): void
    {
        $l = $this->linha(['length_mm' => 1500, 'width_mm' => 700], ['sheet_cost' => 9.0, 'sheet_width_mm' => 660.0, 'sheet_length_mm' => 960.0]);

        $this->assertSame([1, false, 9.0], [$l['per_sheet'], $l['fits'], $l['cost_per_box']]);
    }
}
