<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Services\Pricing\BookBoxPieces;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;

/**
 * As fórmulas do documento da caixa livro (3.8.1.1), conferidas à mão com o
 * exemplo dele: 20 × 15 × 6 cm e os padrões K7 1,5 · K8 1,0 · K9 1,5 · K10 0,5 ·
 * K11 0,5.
 */
class BookBoxPiecesTest extends TestCase
{
    /** @return array<string, array{float, float, int}> */
    private function pecas(array $params = []): array
    {
        return array_map(
            fn (array $p) => [$p['length_mm'], $p['width_mm'], $p['quantity']],
            array_column(BookBoxPieces::pieces(200.0, 60.0, 150.0, $params), null, 'key'),
        );
    }

    #[Test]
    public function tampa_de_3_partes_corta_duas_tampas_iguais(): void
    {
        $this->assertEquals([
            'base_board' => [320, 270, 1],
            'base_lining' => [340, 290, 1],
            'base_side' => [730, 90, 1],
            'cover_top_board' => [215, 160, 2],
            'cover_spine_board' => [215, 60, 1],
            // 2 × 160 + 2 coifas de 5 + 60 + 2 viradas de 15.
            'cover_wrap' => [245, 420, 1],
            // 160 + 5 + 60.
            'cover_guard' => [210, 225, 1],
        ], $this->pecas());
    }

    #[Test]
    public function tampa_de_2_partes_reveste_o_fundo_da_base(): void
    {
        $m = $this->pecas(['book_parts' => 2]);

        $this->assertEquals([215, 160, 1], $m['cover_top_board']);
        // 160 + 5 + 60 + 2 × 15.
        $this->assertEquals([245, 255, 1], $m['cover_wrap']);
        $this->assertEquals([210, 225, 1], $m['cover_guard']);
        $this->assertEquals([200, 150, 1], $m['base_bottom']);

        $unico = $this->pecas(['book_parts' => 2, 'base_wrap' => 'single']);
        $this->assertEquals([350, 300, 1], $unico['base_single']);
        $this->assertArrayNotHasKey('base_side', $unico);
    }

    #[Test]
    public function com_tampa_inferior_o_revestimento_unico_nao_existe(): void
    {
        $m = $this->pecas(['base_wrap' => 'single']);

        $this->assertArrayHasKey('base_side', $m);
        $this->assertArrayNotHasKey('base_single', $m);
        $this->assertArrayNotHasKey('base_bottom', $m);
    }

    #[Test]
    public function a_lombada_digitada_nao_passa_da_altura(): void
    {
        $this->assertEquals([215, 50, 1], $this->pecas(['cover_spine_mm' => 50])['cover_spine_board']);

        $this->expectException(\DomainException::class);
        $this->pecas(['cover_spine_mm' => 61]);
    }
}
