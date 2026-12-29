/** O material com a cor que ele tem no 3D, para as listas de escolha. */
export function AmostraDeCor({ material }: { material: { name: string; color_hex: string } }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span
        className="size-3 shrink-0 rounded-sm border"
        style={{ backgroundColor: material.color_hex }}
        aria-hidden
      />
      <span className="truncate">{material.name}</span>
    </span>
  );
}
