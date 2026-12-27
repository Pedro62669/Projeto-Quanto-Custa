<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Services\Pricing\FoldableBoxPieces;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;

/**
 * As fórmulas do documento 3.8.1.5, conferidas à mão com o exemplo dele:
 * 20 × 15 × 6 cm e fechos de 3 cm. Aba = 15 ÷ 3 = 5 cm.
 */
class FoldableBoxPiecesTest extends TestCase
{
    /** @return array<string, array{float, float, int}> */
    private function pecas(array $params = [], float $k2 = 150.0): array
    {
        return array_map(
            fn (array $p) => [round($p['length_mm'], 3), round($p['width_mm'], 3), $p['quantity']],
            array_column(FoldableBoxPieces::pieces(200.0, 60.0, $k2, $params), null, 'key'),
        );
    }

    #[Test]
    public function com_laterais_de_papelao(): void
    {
        // Diagonal da aba: √(50² + 60²) = 78,1025.
        $this->assertEquals([
            'fold_side_board' => [152, 60, 2],
            // 50 − 4 × 78,1025 ÷ 120 e 60 − 4 × 78,1025 ÷ 100.
            'fold_flap_board' => [47.397, 56.876, 4],
            // 2 × 50 + 150 + 2 × 2 + 2 × 4 + 2 × 15 por (60 + 15) × 2.
            'fold_side_wrap' => [292, 150, 2],
            'fold_tape' => [50, 60, 4],
            'cover_closure_board' => [200, 30, 1],
            'cover_top_board' => [200, 150, 1],
            'cover_spine_board' => [200, 60, 1],
            'cover_bottom_board' => [200, 150, 1],
            'cover_front_board' => [200, 30, 1],
            // 30 + 150 + 60 + 150 + 30 + 4 coifas de 5 + 2 viradas de 15.
            'cover_wrap' => [230, 470, 1],
            'cover_guard' => [195, 435, 1],
        ], $this->pecas());
    }

    #[Test]
    public function com_abas_de_papel_a_lateral_continua_de_papelao(): void
    {
        $m = $this->pecas(['fold_side' => 'paper']);

        $this->assertEquals([152, 60, 2], $m['fold_side_board']);
        $this->assertArrayNotHasKey('fold_flap_board', $m);
        $this->assertEquals([182, 90, 2], $m['fold_side_wrap']);
        $this->assertEquals([252, 75, 2], $m['fold_side_paper']);
    }

    #[Test]
    public function a_aba_automatica_arredonda_para_baixo_no_centimetro(): void
    {
        // 20 ÷ 3 = 6,67, que o documento arredonda para 6.
        $this->assertEquals(60, $this->pecas([], 200.0)['fold_tape'][0]);
        $this->assertEquals(47.5, $this->pecas(['fold_flap_mm' => 47.5])['fold_tape'][0]);
    }

    #[Test]
    public function sem_fecho_inferior_a_peca_some_e_a_coifa_fica(): void
    {
        $m = $this->pecas(['fold_front_mm' => 0]);

        $this->assertArrayNotHasKey('cover_front_board', $m);
        $this->assertEquals([230, 440, 1], $m['cover_wrap']);
    }

    #[Test]
    public function cada_medida_entra_na_peca_certa(): void
    {
        $m = $this->pecas([
            'fold_closure_mm' => 41, 'fold_front_mm' => 23, 'fold_extra_top_mm' => 7, 'fold_extra_bottom_mm' => 3,
            'fold_wrap_margin_mm' => 17, 'fold_gap_mm' => 6, 'fold_guard_reduction_mm' => 9,
            'fold_side_extra_mm' => 5, 'fold_flap_gap_mm' => 0, 'fold_side_wrap_margin_mm' => 11,
        ]);

        $this->assertEquals([155, 60, 2], $m['fold_side_board']);
        $this->assertEquals([50, 60, 4], $m['fold_flap_board']);
        $this->assertEquals([282, 142, 2], $m['fold_side_wrap']);
        $this->assertEquals([200, 157, 1], $m['cover_top_board']);
        $this->assertEquals([200, 153, 1], $m['cover_bottom_board']);
        // 41 + 157 + 60 + 153 + 23 + 24 = 458.
        $this->assertEquals([234, 492, 1], $m['cover_wrap']);
        $this->assertEquals([191, 449, 1], $m['cover_guard']);
    }

    #[Test]
    public function recusa_a_aba_que_nao_existe(): void
    {
        foreach ([
            [[], 25.0, 'a aba da lateral daria zero'],
            [['fold_flap_gap_mm' => 80], 150.0, 'não deixa papelão na aba'],
            [['fold_guard_reduction_mm' => 200], 150.0, 'A redução da guarda'],
        ] as [$params, $k2, $motivo]) {
            try {
                $this->pecas($params, $k2);
                $this->fail("Aceitou: {$motivo}.");
            } catch (\DomainException $e) {
                $this->assertStringContainsString($motivo, $e->getMessage());
            }
        }
    }
}
