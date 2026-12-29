"use client";

import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Field, FormError, NumberField, type FieldErrors } from "@/components/form/Field";

import { api, ApiError, type MaterialPayload } from "@/lib/api";
import { mensagemDeErro, useApi } from "@/hooks/useApi";
import { cn } from "@/lib/utils";
import blendpaper from "@/lib/papeis-blendpaper.json";
import cartela from "@/lib/papeis-cartela.json";

interface Papel {
  nome: string;
  linha: string;
  textura: string | null;
  hex: string;
  /** Null = a origem não informa, e qualquer uma serve. */
  gramaturas: number[] | null;
}

const TODAS = "todas";
const CARTELA = "Cartela de cores";
const SEM_GRAMATURA = "sem";

/** As texturas que o 3D desenha. A cartela só dá a cor; quem sabe o papel é a pessoa. */
const LISA = "Lisa";
const TEXTURAS = [
  LISA,
  "Telado",
  "Microcotelê",
  "Ondas",
  "Linhas finas",
  "Diamantes",
  "Gofrado sutil",
  "Gofrado profundo",
  "Dapple",
  "Metalizado",
];

const PAPEIS: Papel[] = [
  ...blendpaper.papeis,
  ...cartela.papeis.map((p) => ({ ...p, linha: CARTELA, textura: null, gramaturas: null })),
];

const LINHAS = [...new Set(blendpaper.papeis.map((p) => p.linha))];
const GRAMATURAS = [...new Set(blendpaper.papeis.flatMap((p) => p.gramaturas))].sort(
  (a, b) => a - b,
);

/** A cor vem primeiro: é por ela que se procura na lista da calculadora. */
const nomeNoCadastro = (papel: Papel, gramatura: number | null, textura: string) =>
  `${papel.nome}${papel.linha === CARTELA && textura !== LISA ? ` ${textura.toLowerCase()}` : ""}${gramatura ? ` ${gramatura}g` : ""} · ${
    papel.linha === CARTELA ? "Cartela" : `Blendpaper ${papel.linha}`
  }`;

/**
 * Cadastra papéis com a cor já preenchida: os da Blendpaper e os da cartela.
 *
 * Nenhum dos dois traz preço nem medida da folha. Eles são digitados uma vez
 * e valem para todas as cores marcadas; sem eles o papel não entra, porque um
 * papel sem custo sairia de graça no orçamento.
 */
export function CatalogoDePapeis({
  open,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (aberto: boolean) => void;
  onSaved: () => void;
}) {
  const [linha, setLinha] = useState(TODAS);
  const [gramatura, setGramatura] = useState<number | null>(180);
  const [textura, setTextura] = useState(LISA);
  const [marcados, setMarcados] = useState<string[]>([]);
  const [preco, setPreco] = useState<number | null>(null);
  const [largura, setLargura] = useState<number | null>(null);
  const [comprimento, setComprimento] = useState<number | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [feitos, setFeitos] = useState<number | null>(null);

  const cadastrados = useApi("materiais:catalogo", () =>
    api.materials.list({ per_page: 1000 }),
  );
  const nomes = new Set(cadastrados.data?.items.map((m) => m.name));

  // A cartela fica fora de "todas": ela não tem gramatura, e entraria com a dos outros.
  const visiveis = PAPEIS.filter((p) =>
    p.gramaturas === null
      ? linha === CARTELA
      : (linha === TODAS || p.linha === linha) &&
        gramatura !== null &&
        p.gramaturas.includes(gramatura),
  );
  const jaTem = (p: Papel) => nomes.has(nomeNoCadastro(p, gramatura, textura));
  const livres = visiveis.filter((p) => !jaTem(p));
  // Só o que está à vista é cadastrado: nada entra escondido por um filtro.
  const escolhidos = livres.filter((p) => marcados.includes(p.nome));
  const tudoMarcado = livres.length > 0 && escolhidos.length === livres.length;

  const salvando = feitos !== null;
  const completo = Boolean(
    cadastrados.data && escolhidos.length && preco && preco > 0 && largura && comprimento,
  );

  /** Muda junto a gramatura: só a cartela aceita ficar sem. */
  const trocaLinha = (nova: string) => {
    setLinha(nova);
    setMarcados([]);
    if (nova === CARTELA) setGramatura(null);
    else if (gramatura === null) setGramatura(180);
  };

  const alterna = (nome: string) =>
    setMarcados((atual) =>
      atual.includes(nome) ? atual.filter((n) => n !== nome) : [...atual, nome],
    );

  async function salvar(evento: React.FormEvent) {
    evento.preventDefault();
    if (!completo || !preco || !largura || !comprimento) return;

    setErrors({});
    setErroGeral(null);

    let prontos = 0;
    setFeitos(0);

    try {
      // Um de cada vez: a cota do plano é conferida a cada cadastro.
      for (const papel of escolhidos) {
        const doPapel = papel.textura ?? (textura === LISA ? null : textura);
        const payload: MaterialPayload = {
          name: nomeNoCadastro(papel, gramatura, textura),
          type: "paper",
          description: `${doPapel ? `Textura: ${doPapel}. ` : ""}Cor aproximada, medida em imagem.`,
          cost_unit: "m2",
          cost_per_unit: Number(((preco * 1_000_000) / (largura * comprimento)).toFixed(4)),
          grammage_kg_per_m2: gramatura && gramatura / 1000,
          // Lote de uma folha: o preço da folha entra exato, sem arredondar o m².
          lot_quantity: 1,
          lot_purchase_cost: preco,
          lot_freight_cost: null,
          sheet_width_mm: largura,
          sheet_length_mm: comprimento,
          grain_direction: "none",
          default_waste_percent: 10,
          thickness_mm: null,
          color_hex: papel.hex,
          texture_url: null,
          is_active: true,
        };

        await api.materials.create(payload);
        setFeitos(++prontos);
      }

      toast.success(prontos === 1 ? "1 papel cadastrado" : `${prontos} papéis cadastrados`);
      onOpenChange(false);
    } catch (erro) {
      if (erro instanceof ApiError && Object.keys(erro.errors).length > 0) {
        setErrors(erro.errors);
      }
      setErroGeral(
        prontos > 0
          ? `${prontos} de ${escolhidos.length} cadastrados. ${mensagemDeErro(erro)}`
          : mensagemDeErro(erro),
      );
      cadastrados.refetch();
    } finally {
      setFeitos(null);
      if (prontos > 0) onSaved();
    }
  }

  return (
    <Sheet open={open} onOpenChange={(aberto) => !salvando && onOpenChange(aberto)}>
      <SheetContent className="sm:max-w-xl">
        <form onSubmit={salvar} className="flex min-h-0 flex-1 flex-col">
          <SheetHeader>
            <SheetTitle>Catálogo de papéis</SheetTitle>
            <SheetDescription>
              Marque as cores que você compra. O preço e a folha valem para todas as marcadas.
            </SheetDescription>
          </SheetHeader>

          <SheetBody className="space-y-5">
            <FormError
              message={erroGeral ?? (cadastrados.error ? "Não foi possível conferir o que já está cadastrado. Feche e abra de novo." : null)}
            />

            <div className="grid grid-cols-2 gap-3">
              <Field label="Linha">
                {(props) => (
                  <Select value={linha} onValueChange={trocaLinha} disabled={salvando}>
                    <SelectTrigger {...props} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={TODAS}>Blendpaper: todas</SelectItem>
                      {LINHAS.map((l) => (
                        <SelectItem key={l} value={l}>
                          {l}
                        </SelectItem>
                      ))}
                      <SelectItem value={CARTELA}>{CARTELA}</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              </Field>

              <Field label="Gramatura">
                {(props) => (
                  <Select
                    value={gramatura === null ? SEM_GRAMATURA : String(gramatura)}
                    onValueChange={(v) => setGramatura(v === SEM_GRAMATURA ? null : Number(v))}
                    disabled={salvando}
                  >
                    <SelectTrigger {...props} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {/* Sempre na lista: opção que nasce junto com o valor zera o seletor. */}
                      <SelectItem value={SEM_GRAMATURA} disabled={linha !== CARTELA}>
                        Não informada
                      </SelectItem>
                      {GRAMATURAS.map((g) => (
                        <SelectItem key={g} value={String(g)}>
                          {g} g/m²
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </Field>
            </div>

            {linha === CARTELA && (
              <Field
                label="Textura"
                hint="A cartela só informa a cor. Escolha a textura e, se souber, a gramatura do papel que você compra."
              >
                {(props) => (
                  <Select value={textura} onValueChange={setTextura} disabled={salvando}>
                    <SelectTrigger {...props} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TEXTURAS.map((t) => (
                        <SelectItem key={t} value={t}>
                          {t}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </Field>
            )}

            <div className="grid grid-cols-3 items-end gap-3">
              <NumberField
                label="Preço da folha (R$)"
                name="lot_purchase_cost"
                required
                value={preco}
                onChange={setPreco}
                errors={errors}
                min={0}
              />
              <NumberField
                label="Largura"
                suffix="mm"
                name="sheet_width_mm"
                required
                value={largura}
                onChange={setLargura}
                errors={errors}
                min={1}
                step={1}
              />
              <NumberField
                label="Comprimento"
                suffix="mm"
                name="sheet_length_mm"
                required
                value={comprimento}
                onChange={setComprimento}
                errors={errors}
                min={1}
                step={1}
              />
            </div>

            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs text-muted-foreground">
                  {escolhidos.length} de {visiveis.length} marcados
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={salvando || livres.length === 0}
                  onClick={() => setMarcados(tudoMarcado ? [] : livres.map((p) => p.nome))}
                >
                  {tudoMarcado ? "Desmarcar todos" : "Marcar todos"}
                </Button>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {visiveis.map((p) => {
                  const cadastrado = jaTem(p);
                  const marcado = !cadastrado && marcados.includes(p.nome);

                  return (
                    <button
                      key={p.nome}
                      type="button"
                      aria-pressed={marcado}
                      disabled={cadastrado || salvando}
                      onClick={() => alterna(p.nome)}
                      className={cn(
                        "flex items-center gap-2 rounded-lg border p-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                        marcado && "border-foreground bg-muted",
                      )}
                    >
                      <span
                        className="size-8 shrink-0 rounded-md border"
                        style={{ backgroundColor: p.hex }}
                        aria-hidden
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-medium">{p.nome}</span>
                        <span className="block text-[11px] text-muted-foreground">
                          {cadastrado ? "Já cadastrado" : p.textura ? `${p.linha} · ${p.textura}` : p.hex}
                        </span>
                      </span>
                      {marcado && <Check className="size-3.5 shrink-0" aria-hidden />}
                    </button>
                  );
                })}
              </div>

              <p className="text-xs text-muted-foreground">
                As cores são aproximadas, medidas em imagens. Confira com a amostra do papel
                antes de prometer o tom ao cliente.
              </p>
            </section>
          </SheetBody>

          <SheetFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={salvando}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={!completo || salvando}>
              {salvando && <Loader2 className="size-4 animate-spin" />}
              {salvando
                ? `Cadastrando ${feitos} de ${escolhidos.length}`
                : escolhidos.length > 0
                  ? `Cadastrar ${escolhidos.length}`
                  : "Cadastrar"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
