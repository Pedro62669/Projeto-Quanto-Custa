<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Services\Pricing\DrawerBoxPieces;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;

/**
 * As fórmulas do documento 3.8.1.8, conferidas à mão. Gaveta de 200 × 150 × 60;
 * com os padrões K7C 7, K7L 6 e K7A 5, G1 = 207, G2 = 156 e G3 = 65.
 */
class DrawerBoxPiecesTest extends TestCase
{
    /** @return array<string, array{float, float}> */
    private function pecas(array $params = []): array
    {
        return array_map(
            fn (array $p) => [$p['length_mm'], $p['width_mm']],
            array_column(DrawerBoxPieces::pieces(200.0, 60.0, 150.0, $params), null, 'key'),
        );
    }

    #[Test]
    public function o_padrao_do_gaveteiro_e_o_corte_3(): void
    {
        $this->assertEquals([
            'base_board' => [320, 270],
            'base_lining' => [340, 290],
            // B5 literal: a margem K14 entra uma vez, 400 + 300 + 15.
            'base_side' => [715, 90],
            'base_bottom' => [200, 150],
            // 207 + 2 × 65, por 2 × 156 + 65.
            'lid_board' => [337, 377],
            'lid_lining' => [357, 397],
            // 2 × 207 + 2 × 65 + 15, por 156 + 2 × 15.
            'lid_side' => [559, 186],
            'lid_top' => [207, 65],
        ], $this->pecas());
    }

    #[Test]
    public function os_outros_cortes_e_o_revestimento_unico(): void
    {
        $um = $this->pecas(['shell_cut' => 1, 'lid_wrap' => 'single']);
        $this->assertEquals([519, 377], $um['lid_board']);
        // T4 corrigida: 65 + 2 × 156 + 20.
        $this->assertEquals([539, 397], $um['lid_lining']);
        $this->assertEquals([549, 407], $um['lid_single']);
        $this->assertArrayNotHasKey('lid_side', $um);

        $dois = $this->pecas(['shell_cut' => 2]);
        $this->assertEquals([544, 221], $dois['lid_board']);
        $this->assertEquals([564, 241], $dois['lid_lining']);
    }

    #[Test]
    public function a_folga_do_corte_e_vinco_entra_nos_tres_cortes(): void
    {
        $zero = ['die_cut_margin_mm' => 3, 'lid_lining_margin_mm' => 0];

        $tres = $this->pecas($zero);
        $this->assertEquals([343, 383], $tres['lid_board']);
        $this->assertEquals([343, 383], $tres['lid_lining']);

        $um = $this->pecas([...$zero, 'shell_cut' => 1]);
        $this->assertEquals([525, 383], $um['lid_board']);
        $this->assertEquals([525, 383], $um['lid_lining']);
    }

    #[Test]
    public function a_lateral_dividida_soma_comprimento_e_altura_do_gaveteiro(): void
    {
        $m = $this->pecas(['lid_side_parts' => [['length' => 2, 'width' => 1, 'margin' => 1]]]);

        $this->assertEquals([494, 186], $m['lid_side_1']);
        $this->assertArrayNotHasKey('lid_side', $m);
    }
}
