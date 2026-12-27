<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Services\Pricing\LiftOffLidPieces;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;

/**
 * As fórmulas do documento 3.8.1.3, com valores conferidos à mão.
 *
 * As medidas dos três lados são diferentes de propósito: numa caixa quadrada,
 * trocar comprimento por largura não muda nenhum número.
 */
class LiftOffLidPiecesTest extends TestCase
{
    /** Base 200 × 150 × 60, tampa 205 × 155 × 30. */
    private function medidas(array $params = []): array
    {
        $pecas = LiftOffLidPieces::pieces(
            200.0, 60.0, 150.0, ['width' => 205.0, 'depth' => 155.0, 'height' => 30.0], $params,
        );

        return array_map(
            fn (array $p) => [$p['length_mm'], $p['width_mm']],
            array_column($pecas, null, 'key'),
        );
    }

    #[Test]
    public function o_padrao_e_corte_1_com_lateral_e_fundo(): void
    {
        $this->assertEquals([
            'base_board' => [320.0, 270.0],
            'base_lining' => [340.0, 290.0],
            'base_side' => [715.0, 90.0],
            'base_bottom' => [200.0, 150.0],
            'lid_board' => [265.0, 215.0],
            // T3 literal: o comprimento soma a altura da BASE, 205 + 120 + 20.
            'lid_lining' => [345.0, 235.0],
            'lid_side' => [735.0, 60.0],
            'lid_top' => [205.0, 155.0],
        ], $this->medidas());
    }

    #[Test]
    public function o_corte_2_abre_as_laterais_em_tira(): void
    {
        $m = $this->medidas(['base_cut' => 2, 'lid_cut' => 2]);

        $this->assertEquals([700.0, 210.0], $m['base_board']);
        $this->assertEquals([720.0, 230.0], $m['base_lining']);
        $this->assertEquals([720.0, 185.0], $m['lid_board']);
        // T3 literal: a largura entra sem o acréscimo da tampa, 410 + 300 + 20.
        $this->assertEquals([730.0, 205.0], $m['lid_lining']);
    }

    #[Test]
    public function o_revestimento_unico_substitui_lateral_e_fundo(): void
    {
        $m = $this->medidas(['base_wrap' => 'single', 'lid_wrap' => 'single']);

        $this->assertEquals([350.0, 300.0], $m['base_single']);
        $this->assertEquals([295.0, 245.0], $m['lid_single']);
        $this->assertArrayNotHasKey('base_side', $m);
        $this->assertArrayNotHasKey('lid_top', $m);
    }

    #[Test]
    public function a_emenda_da_tampa_usa_a_margem_da_base(): void
    {
        $m = $this->medidas(['base_wrap_margin_mm' => 20, 'lid_wrap_margin_mm' => 10]);

        // T5 literal: 410 + 310 + K14 (20), por 30 + 2 × K16 (10).
        $this->assertEquals([740.0, 50.0], $m['lid_side']);
    }

    #[Test]
    public function a_tira_lateral_pode_ser_dividida(): void
    {
        $uma = ['length' => 1, 'width' => 1, 'margin' => 1];
        $m = $this->medidas([
            'base_side_parts' => [$uma, $uma],
            'lid_side_parts' => [$uma, ['length' => 0, 'width' => 0, 'margin' => 0], ['length' => 1, 'width' => 1, 'margin' => 0]],
        ]);

        // B11: 200 + 150 + 15. A largura continua a de B6.
        $this->assertEquals([365.0, 90.0], $m['base_side_1']);
        $this->assertEquals([365.0, 90.0], $m['base_side_2']);
        $this->assertArrayNotHasKey('base_side', $m);

        // T11 literal: K1 e K2 da base, sem o acréscimo da tampa.
        $this->assertEquals([365.0, 60.0], $m['lid_side_1']);
        $this->assertArrayNotHasKey('lid_side_2', $m);
        $this->assertEquals([350.0, 60.0], $m['lid_side_3']);
    }

    #[Test]
    public function margem_interna_zero_usa_a_folga_da_placa(): void
    {
        $m = $this->medidas([
            'base_lining_margin_mm' => 0, 'lid_lining_margin_mm' => 0, 'die_cut_margin_mm' => 3,
        ]);

        $this->assertEquals([326.0, 276.0], $m['base_lining']);
        $this->assertEquals([271.0, 221.0], $m['lid_lining']);
    }
}
