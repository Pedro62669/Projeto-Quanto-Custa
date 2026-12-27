<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Services\Pricing\LiftOffLidPieces;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;

/** As fórmulas do documento 3.8.1.10, com o exemplo dele: 20 × 15 × 6 cm. */
class BasketPiecesTest extends TestCase
{
    /** @return array<string, array{float, float}> */
    private function pecas(array $params = []): array
    {
        return array_map(
            fn (array $p) => [$p['length_mm'], $p['width_mm']],
            array_column(LiftOffLidPieces::baseAlone(200.0, 60.0, 150.0, $params), null, 'key'),
        );
    }

    #[Test]
    public function corte_1_com_lateral_e_fundo(): void
    {
        $this->assertEquals([
            'base_board' => [320, 270],
            'base_lining' => [340, 290],
            // B5: 2 × 200 + 2 × 150 + 2 × 15.
            'base_side' => [730, 90],
            'base_bottom' => [200, 150],
        ], $this->pecas());
    }

    #[Test]
    public function corte_2_com_revestimento_unico(): void
    {
        $this->assertEquals([
            'base_board' => [700, 210],
            'base_lining' => [720, 230],
            'base_single' => [350, 300],
        ], $this->pecas(['base_cut' => 2, 'base_wrap' => 'single']));
    }

    #[Test]
    public function acabamento_antes_do_corte_usa_a_folga_do_corte_e_vinco(): void
    {
        $m = $this->pecas(['base_lining_margin_mm' => 0, 'die_cut_margin_mm' => 5]);

        $this->assertEquals([330, 280], $m['base_board']);
        $this->assertEquals([330, 280], $m['base_lining']);
    }

    #[Test]
    public function a_lateral_dividida_usa_as_vezes_pedidas(): void
    {
        $m = $this->pecas(['base_side_parts' => [
            ['length' => 2, 'width' => 0, 'margin' => 1], ['length' => 0, 'width' => 2, 'margin' => 2],
        ]]);

        $this->assertArrayNotHasKey('base_side', $m);
        $this->assertEquals([415, 90], $m['base_side_1']);
        $this->assertEquals([330, 90], $m['base_side_2']);
    }
}
