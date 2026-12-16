import type { AnalisisEstudio } from '@/lib/prework/panel';

/** Un título chico de sección dentro de la tarjeta del análisis. */
function TituloAnalisis({ children }: { children: React.ReactNode }) {
  return <p className="text-xs font-semibold uppercase tracking-wide text-[#0F3D4D]">{children}</p>;
}

/** Un renglón «**Nombre:** lo que se vio» de las listas del análisis. */
function RenglonAnalisis({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <li className="text-sm leading-snug">
      <span className="font-semibold">{titulo}:</span> {texto}
    </li>
  );
}

/** Lo que contestó analizarPreworkEstudio, en una tarjeta: el resumen, por misión y por persona (dos columnas en pantalla ancha), temas, lo que no se pudo leer y a qué dar seguimiento. */
export function AnalisisDelEstudio({ analisis }: { analisis: AnalisisEstudio }) {
  const porMision = analisis.porMision ?? [];
  const porPersona = analisis.porPersona ?? [];
  const temas = analisis.temas ?? [];
  const sinLeer = analisis.sinLeer ?? [];
  const alertas = analisis.alertas ?? [];
  return (
    <div className="space-y-4 rounded-lg border bg-muted/20 p-4">
      {analisis.resumenGeneral && <p className="text-sm leading-relaxed">{analisis.resumenGeneral}</p>}
      {(porMision.length > 0 || porPersona.length > 0) && (
        <div className="grid gap-4 md:grid-cols-2">
          {porMision.length > 0 && (
            <section className="space-y-1.5">
              <TituloAnalisis>Por misión</TituloAnalisis>
              <ul className="space-y-1.5">{porMision.map((m, i) => <RenglonAnalisis key={i} titulo={m.mision} texto={m.loQueSeVe} />)}</ul>
            </section>
          )}
          {porPersona.length > 0 && (
            <section className="space-y-1.5">
              <TituloAnalisis>Por persona</TituloAnalisis>
              <ul className="space-y-1.5">{porPersona.map((p, i) => <RenglonAnalisis key={i} titulo={p.persona} texto={p.loQueDice} />)}</ul>
            </section>
          )}
        </div>
      )}
      {temas.length > 0 && (
        <section className="space-y-1.5">
          <TituloAnalisis>Temas</TituloAnalisis>
          <ul className="space-y-1.5">{temas.map((t, i) => <RenglonAnalisis key={i} titulo={t.tema} texto={t.detalle} />)}</ul>
        </section>
      )}
      {sinLeer.length > 0 && (
        <section className="space-y-1.5">
          <TituloAnalisis>No se pudo leer</TituloAnalisis>
          <ul className="list-disc space-y-0.5 pl-4 text-sm text-amber-700">{sinLeer.map((s, i) => <li key={i}>{s}</li>)}</ul>
        </section>
      )}
      {alertas.length > 0 && (
        <section className="space-y-1.5">
          <TituloAnalisis>Para dar seguimiento</TituloAnalisis>
          <ul className="list-disc space-y-0.5 pl-4 text-sm">{alertas.map((a, i) => <li key={i}>{a}</li>)}</ul>
        </section>
      )}
    </div>
  );
}
