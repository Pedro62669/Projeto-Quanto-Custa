<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Services\Pricing\CradlePieces;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;

/** As fórmulas de "Outros campos" do documento da caixa ímã, com os números de lá. */
class CradlePiecesTest extends TestCase
{
    /** @return array<string, array{float, float}> */
    private function pecas(string $tipo, array $layout = [], bool $redonda = false): array
    {
        $layout += ['niches' => [[
            'id' => 'a', 'name' => 'Vela', 'shape' => 'rect',
            // O exemplo do documento: 6 × 12, com 3 de altura.
            'width_mm' => 55, 'depth_mm' => 115, 'clearance_mm' => 5, 'x_mm' => 0, 'y_mm' => 0,
        ]]];

        return collect(CradlePieces::pieces($tipo, ['width' => 202.0, 'height' => 30.0, 'depth' => 152.0], 1.0, $redonda, $layout))
            ->mapWithKeys(fn (array $p): array => [$p['key'] => [round($p['length_mm'], 2), round($p['width_mm'], 2)]])
            ->all();
    }

    #[Test]
    public function papelao_e_forro_do_exemplo_do_documento(): void
    {
        // 6 + 2 × 3 + 2 × 1,5 = 15 cm; 12 + 2 × 3 + 2 × 1,5 = 21 cm.
        $this->assertEquals([
            'cradle_base_board' => [290, 240], 'cradle_base_lining' => [290, 240],
            'cradle_niche_1_board' => [150, 210], 'cradle_niche_1_lining' => [150, 210],
        ], $this->pecas('board_niche'));
    }

    #[Test]
    public function cada_margem_mexe_so_na_peca_dela(): void
    {
        $p = $this->pecas('board_niche', ['cut_margin_mm' => 10, 'lining_margin_mm' => 0]);

        $this->assertEquals([140, 200], $p['cradle_niche_1_board']);
        $this->assertEquals([120, 180], $p['cradle_niche_1_lining']);
    }

    #[Test]
    public function o_de_papel_nao_tem_forro(): void
    {
        foreach (['paper_niche', 'paper_fold'] as $tipo) {
            $this->assertEquals(
                ['cradle_base_board' => [290, 240], 'cradle_niche_1_board' => [150, 210]],
                $this->pecas($tipo),
            );
        }
    }

    #[Test]
    public function o_nicho_redondo_e_um_disco_e_uma_lateral(): void
    {
        $p = $this->pecas('board_niche', ['niches' => [[
            'id' => 'a', 'name' => null, 'shape' => 'circle',
            'width_mm' => 95, 'depth_mm' => 95, 'clearance_mm' => 5, 'x_mm' => 0, 'y_mm' => 0,
        ]]]);

        $this->assertEquals([110, 110], $p['cradle_niche_1_disc_board']);
        $this->assertEquals([324.16, 30], $p['cradle_niche_1_wall_board']);
        $this->assertEquals([344.16, 30], $p['cradle_niche_1_wall_lining']);
    }

    #[Test]
    public function so_vale_com_recorte_desenhado_e_fora_da_espuma_e_da_grade(): void
    {
        $com = ['niches' => [['id' => 'a']]];

        $this->assertTrue(CradlePieces::applies('board_niche', $com));
        $this->assertFalse(CradlePieces::applies('board_niche', ['niches' => []]));
        $this->assertFalse(CradlePieces::applies('board_niche', null));
        $this->assertFalse(CradlePieces::applies('foam', $com));
        $this->assertFalse(CradlePieces::applies('divider_grid', $com));
    }
}
