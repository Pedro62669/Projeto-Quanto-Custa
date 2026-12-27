<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Services\Pricing\CollarBoxPieces;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;

/**
 * As fórmulas do documento da tampa solta com colarinho, conferidas à mão.
 *
 * Base 200 × 150 × 30, tampa de 32, colarinho de 40 com redução de 5:
 * C4 = 195 e C5 = 145. Todas as medidas diferentes, para nenhuma troca passar.
 */
class CollarBoxPiecesTest extends TestCase
{
    /** @return array<string, array{float, float, int}> */
    private function pecas(array $params = []): array
    {
        $colarinho = CollarBoxPieces::collar(200.0, 30.0, 150.0, 32.0, 40.0, 0.0, $params);

        return array_map(
            fn (array $p) => [$p['length_mm'], $p['width_mm'], $p['quantity']],
            array_column(CollarBoxPieces::pieces(200.0, 30.0, 150.0, 32.0, $colarinho, $params), null, 'key'),
        );
    }

    #[Test]
    public function o_padrao_e_bandeja_com_revestimento_unico(): void
    {
        $this->assertEquals([
            'base_board' => [260, 210, 1],
            // Sem revestimento interno da base: a bandeja a cobre por dentro.
            'base_side' => [715, 60, 1],
            'base_bottom' => [200, 150, 1],
            // A tampa tem a seção da base, sem o acréscimo da tampa solta.
            'lid_board' => [264, 214, 1],
            'lid_lining' => [280, 234, 1],
            'lid_side' => [715, 62, 1],
            'lid_top' => [200, 150, 1],
            'collar_board' => [275, 225, 1],
            // CL7 e CL8: a margem C6 entra uma vez só.
            'collar_single' => [290, 240, 1],
        ], $this->pecas());
    }

    #[Test]
    public function interno_e_externo_seguem_a_letra_do_documento(): void
    {
        $m = $this->pecas(['collar_wrap' => 'split']);

        // CL3: 195 + 2 × K3 + 20. CL4: K2 (150, da caixa) + 2 × K3 + 20.
        $this->assertEquals([275, 230, 1], $m['collar_lining']);
        // CL6: C2 + C4, e não C2 + C6.
        $this->assertEquals([695, 235, 1], $m['collar_side']);
        $this->assertArrayNotHasKey('collar_single', $m);
    }

    #[Test]
    public function margem_interna_zero_usa_a_altura_do_colarinho(): void
    {
        $m = $this->pecas(['collar_wrap' => 'split', 'base_lining_margin_mm' => 0, 'die_cut_margin_mm' => 3]);

        $this->assertEquals([281, 231, 1], $m['collar_lining']);
    }

    #[Test]
    public function o_corte_2_abre_o_colarinho_em_tira(): void
    {
        $m = $this->pecas(['collar_wrap' => 'split', 'collar_cut' => 2]);

        $this->assertEquals([680, 185, 1], $m['collar_board']);
        $this->assertEquals([700, 205, 1], $m['collar_lining']);
    }

    #[Test]
    public function so_laterais_leva_duas_de_cada_e_reveste_a_base_por_dentro(): void
    {
        $m = $this->pecas(['collar_type' => 'sides']);

        $this->assertEquals([195, 40, 2], $m['collar_long_board']);
        $this->assertEquals([145, 40, 2], $m['collar_short_board']);
        $this->assertEquals([695, 55, 1], $m['collar_strip']);
        $this->assertEquals([280, 230, 1], $m['base_lining']);
        $this->assertArrayNotHasKey('collar_board', $m);
    }

    #[Test]
    public function o_acetato_e_uma_tira_so(): void
    {
        $m = $this->pecas(['collar_type' => 'acetate']);

        $this->assertEquals([695, 40, 1], $m['collar_acetate']);
        $this->assertArrayHasKey('base_lining', $m);
        $this->assertArrayNotHasKey('collar_single', $m);
    }

    #[Test]
    public function as_medidas_digitadas_valem_mais_que_a_reducao(): void
    {
        $c = CollarBoxPieces::collar(200.0, 30.0, 150.0, 32.0, null, 2.0, [
            'collar_reduction_mm' => 9, 'collar_length_mm' => 180,
        ]);

        // Sem altura informada vai até o teto: 30 + 32 − 2 × 2.
        $this->assertEquals(['height' => 58, 'length' => 180, 'width' => 141], $c);
    }

    #[Test]
    public function o_vao_desconta_as_paredes_e_os_fundos(): void
    {
        $c = ['height' => 40.0, 'length' => 195.0, 'width' => 145.0];

        $this->assertEquals(
            ['width' => 191, 'height' => 56, 'depth' => 141],
            CollarBoxPieces::interior(30.0, 32.0, $c, 2.0, []),
        );
        // Sem fundo no colarinho o vão ganha uma espessura.
        $this->assertEquals(58, CollarBoxPieces::interior(30.0, 32.0, $c, 2.0, ['collar_type' => 'sides'])['height']);
        $this->assertEquals(195, CollarBoxPieces::interior(30.0, 32.0, $c, 2.0, ['collar_type' => 'acetate'])['width']);
    }

    #[Test]
    public function um_colarinho_mais_alto_que_o_teto_e_recusado(): void
    {
        $this->expectExceptionMessage('Diminua a altura do colarinho');
        CollarBoxPieces::collar(200.0, 30.0, 150.0, 32.0, 63.0, 0.0, []);
    }

    #[Test]
    public function um_colarinho_que_nao_passa_da_base_e_recusado(): void
    {
        $this->expectExceptionMessage('não passa da borda da base');
        CollarBoxPieces::collar(200.0, 30.0, 150.0, 32.0, 30.0, 0.0, []);
    }

    #[Test]
    public function um_colarinho_maior_que_a_caixa_e_recusado(): void
    {
        $this->expectExceptionMessage('precisa ser menor que a caixa');
        CollarBoxPieces::collar(200.0, 30.0, 150.0, 32.0, 40.0, 0.0, ['collar_width_mm' => 151]);
    }
}
