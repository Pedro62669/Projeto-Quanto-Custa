import type { PaperRelief } from "@/lib/paper-relief";

/**
 * A altura do relevo num ponto da folha, de 0 (fundo) a 1 (topo), em GLSL.
 *
 * O passo é maior que o do papel de verdade: um telado tem um fio por
 * milímetro, e numa caixa inteira na tela isso daria menos de dois pixels.
 */
const ALTURA: Record<PaperRelief, string> = {
  telado: `
    float fioU = 0.5 + 0.5 * sin(p.x * 210.0 + graoRuido(vec3(p * 9.0, 1.0)) * 2.0);
    float fioV = 0.5 + 0.5 * sin(p.y * 210.0 + graoRuido(vec3(p * 9.0, 5.0)) * 2.0);
    return 0.5 * (fioU + fioV) * (0.75 + 0.25 * graoRuido(vec3(p * vec2(12.0, 60.0), 3.0)));`,
  microcotele: `return 0.5 + 0.5 * sin(p.x * 190.0);`,
  ondas: `return 0.5 + 0.5 * sin((p.y + 0.018 * sin(p.x * 26.0)) * 120.0);`,
  linhas: `return smoothstep(0.0, 0.28, abs(fract(p.y * 33.0) - 0.5));`,
  diamantes: `
    vec2 q = abs(fract(vec2(p.x + p.y, p.x - p.y) * 13.0) - 0.5);
    return 1.0 - 2.0 * max(q.x, q.y);`,
  gofrado: `return graoRuido(vec3(p * 62.0, 2.0));`,
  gofrado_profundo: `
    return 0.7 * graoRuido(vec3(p * 34.0, 2.0)) + 0.3 * graoRuido(vec3(p * 80.0, 7.0));`,
  dapple: `return smoothstep(0.25, 0.75, graoRuido(vec3(p * 24.0, 4.0)));`,
  metalizado: `return 0.5;`,
};

/**
 * O passo do desenho e a profundidade dele, em unidades de cena, e quanto o
 * fundo do relevo escurece. O escurecido é o que se vê no papel claro sob luz
 * forte, onde a sombra do relevo sozinha estoura no branco.
 */
const MEDIDAS: Record<PaperRelief, { passo: number; fundo: number; sombra: number }> = {
  telado: { passo: 0.03, fundo: 0.0022, sombra: 0.2 },
  microcotele: { passo: 0.033, fundo: 0.003, sombra: 0.2 },
  ondas: { passo: 0.052, fundo: 0.0018, sombra: 0.1 },
  linhas: { passo: 0.03, fundo: 0.0016, sombra: 0.16 },
  diamantes: { passo: 0.055, fundo: 0.011, sombra: 0.3 },
  gofrado: { passo: 0.032, fundo: 0.006, sombra: 0.2 },
  gofrado_profundo: { passo: 0.06, fundo: 0.013, sombra: 0.32 },
  dapple: { passo: 0.084, fundo: 0.007, sombra: 0.2 },
  metalizado: { passo: 1, fundo: 0, sombra: 0 },
};

type Shader = { vertexShader: string; fragmentShader: string };

/**
 * Acrescenta o relevo ao shader do papel. Roda depois do grão, de quem usa a
 * posição na peça (`vGrao`) e o ruído.
 *
 * O desenho corre no plano de cada face, e não por UV, que esticaria junto com
 * o painel. Nas peças redondas a folha é a parede desenrolada.
 */
export function aplicaRelevo(shader: Shader, relevo: PaperRelief, redonda: boolean) {
  const { passo, fundo, sombra } = MEDIDAS[relevo];
  const folha = redonda
    ? "abs(vFace.y) > 0.7 ? vGrao.xz : vec2(atan(vGrao.x, vGrao.z) * length(vGrao.xz), vGrao.y)"
    : `abs(vFace.y) > 0.7 ? vGrao.xz : abs(vFace.x) > 0.7 ? vGrao.zy : vGrao.xy`;

  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vFace;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFace = normal;");

  shader.fragmentShader = shader.fragmentShader
    // Depois das funções de ruído, que entram junto do <common>.
    .replace(
      "void main() {",
      `varying vec3 vFace;
      float alturaDoRelevo(vec2 p) {${ALTURA[relevo]}
      }
      void main() {`,
    )
    .replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      vec2 folha = ${folha};
      vec2 folhaX = dFdx(folha);
      vec2 folhaY = dFdy(folha);
      // De longe os fios ficam menores que um pixel e cintilariam: some antes.
      float nitidez = 1.0 - smoothstep(${(passo * 0.33).toFixed(4)}, ${(passo * 0.66).toFixed(4)}, max(length(folhaX), length(folhaY)));
      float relevo = alturaDoRelevo(folha);
      diffuseColor.rgb *= 1.0 + ${sombra.toFixed(2)} * (relevo - 0.85) * nitidez;`,
    )
    .replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>
      {
        // O mesmo cálculo do bumpMap do three, com a altura vinda da função.
        vec3 sx = dFdx(-vViewPosition);
        vec3 sy = dFdy(-vViewPosition);
        vec3 r1 = cross(sy, normal);
        vec3 r2 = cross(normal, sx);
        float det = dot(sx, r1) * faceDirection;
        vec2 dh = vec2(alturaDoRelevo(folha + folhaX) - relevo, alturaDoRelevo(folha + folhaY) - relevo)
          * ${fundo.toFixed(4)} * nitidez;
        normal = normalize(abs(det) * normal - sign(det) * (dh.x * r1 + dh.y * r2));
      }`,
    );
}
