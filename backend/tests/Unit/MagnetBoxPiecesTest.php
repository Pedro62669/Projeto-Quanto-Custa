<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Services\Pricing\MagnetBoxPieces;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;

/**
 * As fórmulas do documento da caixa ímã, conferidas à mão com o exemplo dele:
 * 20 × 15 × 6 cm e fechos de 3 cm, com os padrões K7 1,5 · K8 0,6 · K9 1,5 ·
 * K10 0,5 · K11 0,5.
 */
class MagnetBoxPiecesTest extends TestCase
{
    /** @return array<string, array{float, float}> */
    private function pecas(array $params = []): array
    {
        return array_map(
            fn (array $p) => [$p['length_mm'], $p['width_mm']],
            array_column(MagnetBoxPieces::pieces(200.0, 60.0, 150.0, $params), null, 'key'),
        );
    }

    #[Test]
    public function tampa_de_4_partes(): void
    {
        $this->assertEquals([
            'base_board' => [320, 270],
            'base_lining' => [340, 290],
            // B5: 2 × 200 + 2 × 150 + 2 × 15, e não 1 × 15 como na tampa solta.
            'base_side' => [730, 90],
            'cover_closure_board' => [215, 30],
            'cover_top_board' => [215, 156],
            'cover_spine_board' => [215, 60],
            'cover_bottom_board' => [215, 156],
            // 30 + 156 + 60 + 156 + 3 coifas de 5 + 2 viradas de 15.
            'cover_wrap' => [245, 447],
            // 30 + 156 + 60 + 2 coifas.
            'cover_guard' => [210, 256],
        ], $this->pecas());
    }

    #[Test]
    public function tampa_de_3_partes_reveste_o_fundo_da_base(): void
    {
        $m = $this->pecas(['cover_parts' => 3]);

        $this->assertEquals([200, 150], $m['base_bottom']);
        $this->assertEquals([245, 286], $m['cover_wrap']);
        $this->assertEquals([210, 256], $m['cover_guard']);
        $this->assertArrayNotHasKey('cover_bottom_board', $m);

        $unico = $this->pecas(['cover_parts' => 3, 'base_wrap' => 'single']);

        $this->assertEquals([350, 300], $unico['base_single']);
        $this->assertArrayNotHasKey('base_side', $unico);
        $this->assertArrayNotHasKey('base_bottom', $unico);
    }

    #[Test]
    public function tampa_de_5_partes_ganha_o_fecho_inferior(): void
    {
        // K12 só aparece na tampa de 3 partes: aqui o único é ignorado.
        $m = $this->pecas(['cover_parts' => 5, 'cover_front_mm' => 25, 'base_wrap' => 'single']);

        $this->assertEquals([215, 25], $m['cover_front_board']);
        // 30 + 156 + 60 + 156 + 25 + 4 × 5 + 2 × 15.
        $this->assertEquals([245, 477], $m['cover_wrap']);
        $this->assertArrayHasKey('base_side', $m);
        $this->assertArrayNotHasKey('base_single', $m);
    }

    #[Test]
    public function cada_medida_entra_na_peca_certa(): void
    {
        $m = $this->pecas([
            'cover_closure_mm' => 41, 'cover_spine_mm' => 52, 'cover_extra_length_mm' => 11,
            'cover_extra_top_mm' => 7, 'cover_extra_bottom_mm' => 13, 'cover_wrap_margin_mm' => 17,
            'cover_gap_mm' => 3, 'cover_guard_reduction_mm' => 9,
        ]);

        $this->assertEquals([211, 41], $m['cover_closure_board']);
        $this->assertEquals([211, 157], $m['cover_top_board']);
        $this->assertEquals([211, 52], $m['cover_spine_board']);
        $this->assertEquals([211, 163], $m['cover_bottom_board']);
        $this->assertEquals([245, 456], $m['cover_wrap']);
        $this->assertEquals([202, 256], $m['cover_guard']);
    }

    #[Test]
    public function o_fecho_automatico_nao_passa_da_altura(): void
    {
        $this->assertEquals(20, MagnetBoxPieces::cover(200.0, 20.0, 150.0, [])['closure']);
    }

    #[Test]
    public function a_lombada_nao_pode_passar_da_altura(): void
    {
        $this->expectExceptionMessage('A lombada (61 mm) não pode ser maior que a altura da caixa (60 mm)');
        $this->pecas(['cover_spine_mm' => 61]);
    }

    #[Test]
    public function a_guarda_nao_pode_sumir(): void
    {
        $this->expectExceptionMessage('A redução da guarda');
        MagnetBoxPieces::pieces(100.0, 60.0, 100.0, ['cover_guard_reduction_mm' => 115]);
    }
}
