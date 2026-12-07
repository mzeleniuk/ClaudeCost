export function Legend({ id, items }: { id: string; items: { color: string; label: string }[] }) {
  return (
    <div class="legend" id={id} hidden={items.length < 2}>
      {items.map((it) => (
        <span key={it.label}>
          <i class="dot" style={{ background: it.color }} />
          {it.label}
        </span>
      ))}
    </div>
  );
}
