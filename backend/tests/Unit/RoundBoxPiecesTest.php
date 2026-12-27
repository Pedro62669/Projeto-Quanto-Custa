<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Services\Pricing\RoundBoxPieces;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;

/**
 * As fórmulas do documento 3.8.1.4, conferidas à mão: diâmetro 100, altura 80,
 * tampa de 105 (K7 = 5) por 30, com os padrões do documento.
 *
 * Volta da base: 100 × π = 314,159. Volta da tampa: 105 × π = 329,867.
 */
class RoundBoxPiecesTest extends TestCase
{
    /** @return array<string, array{float, float}> */
    private function pecas(array $params = [], float $k2 = 100.0, float $tampaMenor = 105.0): array
    {
        $lid = ['width' => 105.0, 'depth' => $tampaMenor, 'height' => 30.0];

        return array_map(
            fn (array $p) => [round($p['length_mm'], 3), round($p['width_mm'], 3)],
            array_column(RoundBoxPieces::pieces(100.0, 80.0, $k2, $lid, $params), null, 'key'),
        );
    }

    #[Test]
    public function redonda_com_os_padroes_do_documento(): void
    {
        $this->assertEquals([
            'base_disc_board' => [110, 110],
            'base_disc_lining' => [110, 110],
            'base_wall_board' => [324.159, 80],
            'base_wall_lining' => [344.159, 80],
            'base_wall_wrap' => [344.159, 95],
            'base_disc_wrap' => [110, 110],
            'lid_disc_board' => [115, 115],
            'lid_disc_lining' => [115, 115],
            'lid_wall_board' => [339.867, 30],
            'lid_wall_lining' => [359.867, 30],
            'lid_wall_wrap' => [359.867, 45],
            // B19 usa K11 (15) e B20 usa K14 (10): não é quadrado, e é de propósito.
            'lid_disc_wrap' => [120, 115],
        ], $this->pecas());
    }

    #[Test]
    public function virada_em_dobro_soma_duas_vezes_so_na_parte_marcada(): void
    {
        $base = $this->pecas(['round_base_fold_count' => 2]);
        $this->assertEquals(110, $base['base_wall_wrap'][1]);
        $this->assertEquals(45, $base['lid_wall_wrap'][1]);

        $tampa = $this->pecas(['round_lid_fold_count' => 2]);
        $this->assertEquals(95, $tampa['base_wall_wrap'][1]);
        $this->assertEquals(60, $tampa['lid_wall_wrap'][1]);
    }

    #[Test]
    public function a_oval_usa_o_contorno_da_elipse_e_o_diametro_menor(): void
    {
        // Raios 50 e 30: π × (240 − √(180 × 140)) = 255,270.
        // Tampa, 52,5 e 32,5: π × (255 − √(190 × 150)) = 270,744.
        $m = $this->pecas(['round_shape' => 'oval'], 60.0, 65.0);

        $this->assertEqualsWithDelta(265.270, $m['base_wall_board'][0], 0.002);
        $this->assertEqualsWithDelta(285.270, $m['base_wall_wrap'][0], 0.002);
        $this->assertEqualsWithDelta(280.744, $m['lid_wall_board'][0], 0.002);
        $this->assertEquals([110, 70], $m['base_disc_board']);
        $this->assertEquals([115, 75], $m['lid_disc_board']);
        $this->assertEquals([120, 75], $m['lid_disc_wrap']);
    }

    #[Test]
    public function a_oval_de_diametros_iguais_e_a_redonda(): void
    {
        $this->assertEquals($this->pecas(), $this->pecas(['round_shape' => 'oval']));
    }

    /**
     * Com colarinho: base 100 × 80, tampa 30 e colarinho 90 (o exemplo do
     * documento), K20 = 1,2. Volta da caixa 314,159; do colarinho 98,8 × π = 310,389.
     *
     * @return array<string, array{float, float}>
     */
    private function comColarinho(array $params = [], float $k2 = 100.0): array
    {
        return array_map(
            fn (array $p) => [round($p['length_mm'], 3), round($p['width_mm'], 3)],
            array_column(RoundBoxPieces::withCollar(100.0, 80.0, $k2, 30.0, 90.0, $params), null, 'key'),
        );
    }

    #[Test]
    public function com_colarinho_a_tampa_tem_o_diametro_da_base(): void
    {
        $m = $this->comColarinho();

        $this->assertCount(14, $m);
        $this->assertEquals([110, 110], $m['lid_disc_board']);
        $this->assertEquals([324.159, 30], $m['lid_wall_board']);
        $this->assertEquals([344.159, 45], $m['lid_wall_wrap']);
        // B19 = K1 + K11 e B20 = K1 + K14.
        $this->assertEquals([115, 110], $m['lid_disc_wrap']);
        $this->assertEquals([320.389, 90], $m['collar_board']);
        $this->assertEquals([340.389, 90], $m['collar_strip']);
    }

    #[Test]
    public function o_acetato_troca_o_colarinho_e_tira_o_forro_da_lateral_da_base(): void
    {
        // K20 fica desabilitado: o 9 digitado antes não conta.
        $m = $this->comColarinho(['collar_type' => 'acetate', 'round_collar_thickness_mm' => 9]);

        $this->assertEquals([330.389, 90], $m['collar_acetate']);
        $this->assertArrayNotHasKey('collar_board', $m);
        $this->assertArrayNotHasKey('collar_strip', $m);
        $this->assertArrayNotHasKey('base_wall_lining', $m);
        $this->assertArrayHasKey('lid_wall_lining', $m);
    }

    #[Test]
    public function na_oval_so_o_colarinho_de_papelao_desconta_a_espessura(): void
    {
        // Colarinho, raios 49,4 e 29,4: π × (236,4 − √(177,6 × 137,6)) = 251,560.
        // Acetato (B23), a elipse da caixa: 255,270.
        $papelao = $this->comColarinho(['round_shape' => 'oval'], 60.0);
        $acetato = $this->comColarinho(['round_shape' => 'oval', 'collar_type' => 'acetate'], 60.0);

        $this->assertEqualsWithDelta(261.560, $papelao['collar_board'][0], 0.01);
        $this->assertEqualsWithDelta(281.560, $papelao['collar_strip'][0], 0.01);
        $this->assertEqualsWithDelta(275.270, $acetato['collar_acetate'][0], 0.002);
    }

    #[Test]
    public function o_vao_desconta_o_colarinho_de_papelao(): void
    {
        // 100 − 1,2 − 2 × 1,2 = 96,4; altura 80 + 30 − fundo e teto de 2.
        $this->assertEqualsWithDelta(
            ['width' => 96.4, 'height' => 106, 'depth' => 96.4],
            RoundBoxPieces::interior(100.0, 80.0, 999.0, 30.0, 2.0, []), 0.0001,
        );
        $this->assertEqualsWithDelta(
            98.8, RoundBoxPieces::interior(100.0, 80.0, 100.0, 30.0, 2.0, ['collar_type' => 'acetate'])['width'], 0.0001,
        );
    }

    #[Test]
    public function cada_margem_entra_na_peca_certa(): void
    {
        $m = $this->pecas([
            'round_lid_fold_mm' => 7, 'round_base_fold_mm' => 9, 'round_lid_disc_margin_mm' => 21,
            'round_base_disc_margin_mm' => 13, 'round_disc_cut_margin_mm' => 4,
            'round_board_overlap_mm' => 6, 'round_wrap_overlap_mm' => 23,
        ]);

        $this->assertEquals([104, 104], $m['base_disc_board']);
        $this->assertEquals([320.159, 80], $m['base_wall_board']);
        $this->assertEquals([343.159, 89], $m['base_wall_wrap']);
        $this->assertEquals([113, 113], $m['base_disc_wrap']);
        $this->assertEquals([358.867, 37], $m['lid_wall_wrap']);
        $this->assertEquals([126, 118], $m['lid_disc_wrap']);
    }
}
