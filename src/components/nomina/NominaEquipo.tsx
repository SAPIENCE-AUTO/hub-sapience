// «Pagos del equipo», apartado Nómina (dic 2026): subir los XML y PDF de la quincena arrastrándolos, confirmar una sola vez de quién es cada
// RFC, y ver los recibos de todos por fecha de pago. Solo Ricardo, Luis, Administración y Sergio (el candado de verdad está en el servidor).
// Ver docs/mis-pagos.md, «Nómina».
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, ChevronDown, Loader2, Search, Trash2, UploadCloud, UserCheck, X } from 'lucide-react';
import { confirmNominaPersona, deleteNominaRecibo, getNominaEquipo, uploadNominaRecibos } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useAtrasCierra } from '@/hooks/useAtrasCierra';
import { ALERTA, EXITO, INFO, ORO, PELIGRO, TEAL, dinero } from '@/components/cuentas/EstadoDeCuenta';
import { textoPeriodo } from '@/lib/nomina/cfdi';
import { armarTandas } from '@/lib/nomina/subida';
import { ReciboDetalle } from './ReciboDetalle';
import type { NominaEquipo as Datos, ReciboDelEquipo, ResultadoSubida } from './tipos';

const sinAcentos = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const fechaCorta = (f: string) => new Date(`${f}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' });
const aBase64 = (f: File) => new Promise<string>((ok, mal) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(',')[1] ?? '');
  r.onerror = () => mal(r.error);
  r.readAsDataURL(f);
});

export function NominaEquipo({ compacta }: { compacta: boolean }) {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [anio, setAnio] = useState<number | null>(null);
  const [subiendo, setSubiendo] = useState<{ hechos: number; total: number } | null>(null);
  const [resultados, setResultados] = useState<ResultadoSubida[] | null>(null);
  const [encima, setEncima] = useState(false);
  const [elegidos, setElegidos] = useState<Record<string, string>>({});
  const [confirmando, setConfirmando] = useState<string | null>(null);
  const [buscar, setBuscar] = useState('');
  const [abiertas, setAbiertas] = useState<Set<string> | null>(null);
  const [abierto, setAbierto] = useState<ReciboDelEquipo | null>(null);
  const [quitando, setQuitando] = useState<'preguntar' | 'haciendo' | null>(null);
  const entrada = useRef<HTMLInputElement>(null);

  const cargar = useCallback(async (a: number | null = anio) => {
    try {
      const r: Datos = await getNominaEquipo(a ? { anio: a } : {});
      setDatos(r);
      setError(null);
    } catch (e) {
      setError((e as Error).message || 'No se pudo cargar.');
    }
  }, [anio]);
  useEffect(() => { void cargar(); }, [cargar]);
  useAtrasCierra(!!abierto, () => { setAbierto(null); setQuitando(null); });

  const subir = async (lista: File[]) => {
    if (!lista.length || subiendo) return;
    const { tandas, ignorados } = armarTandas(lista.map((f) => ({ nombre: f.name, tamano: f.size, f })));
    const total = tandas.reduce((s, t) => s + t.length, 0);
    const salida: ResultadoSubida[] = ignorados.map((x) => ({ nombre: x.nombre, estado: 'problema', mensaje: 'Solo se suben XML y PDF.' }));
    setResultados(null);
    setSubiendo({ hechos: 0, total });
    let hechos = 0;
    for (const t of tandas) {
      try {
        const archivos = await Promise.all(t.map(async (x) => ({ nombre: x.nombre, base64: await aBase64(x.f) })));
        const r = await uploadNominaRecibos({ archivos });
        salida.push(...(r.resultados as ResultadoSubida[]));
      } catch (e) {
        salida.push(...t.map((x) => ({ nombre: x.nombre, estado: 'problema' as const, mensaje: (e as Error).message || 'No se pudo subir.' })));
      }
      hechos += t.length;
      setSubiendo({ hechos, total });
    }
    setSubiendo(null);
    setResultados(salida);
    void cargar();
  };

  const confirmar = async (rfc: string, nombre: string) => {
    const userId = elegidos[rfc] ?? datos?.porConfirmar.find((p) => p.rfc === rfc)?.sugeridoId;
    if (!userId) { toast.error('Elige a la persona.'); return; }
    setConfirmando(rfc);
    try {
      const r = await confirmNominaPersona({ rfc, userId });
      const quien = datos?.usuarios.find((u) => u.id === userId)?.nombre ?? nombre;
      toast.success(`Listo: ${quien} ya ve ${r.recibos === 1 ? 'su recibo' : `sus ${r.recibos} recibos`}.`);
      await cargar();
    } catch (e) {
      toast.error((e as Error).message || 'No se pudo confirmar.');
    } finally {
      setConfirmando(null);
    }
  };

  const quitar = async () => {
    if (!abierto) return;
    setQuitando('haciendo');
    try {
      await deleteNominaRecibo({ id: abierto.id });
      toast.success('Recibo quitado.');
      setAbierto(null);
      await cargar();
    } catch (e) {
      toast.error((e as Error).message || 'No se pudo quitar.');
    } finally {
      setQuitando(null);
    }
  };

  const porFecha = useMemo(() => {
    const q = sinAcentos(buscar.trim());
    const m = new Map<string, ReciboDelEquipo[]>();
    for (const r of datos?.recibos ?? []) {
      if (q && !sinAcentos(`${r.persona ?? ''} ${r.nombreRecibo}`).includes(q)) continue;
      m.set(r.fechaPago, [...(m.get(r.fechaPago) ?? []), r]);
    }
    return [...m.entries()];
  }, [datos, buscar]);
  const abiertasReal = abiertas ?? new Set(porFecha.slice(0, 1).map(([f]) => f));
  const alternar = (f: string) => {
    const s = new Set(abiertasReal);
    if (s.has(f)) s.delete(f); else s.add(f);
    setAbiertas(s);
  };

  const conteo = useMemo(() => {
    const c = { nuevo: 0, 'ya estaba': 0, 'pdf agregado': 0, problema: 0 } as Record<ResultadoSubida['estado'], number>;
    for (const r of resultados ?? []) c[r.estado]++;
    return c;
  }, [resultados]);

  if (error) {
    return <div className="rounded-2xl border border-border bg-card p-6 text-center space-y-3"><p className="text-sm">{error}</p><Button variant="outline" onClick={() => void cargar()}>Intentar otra vez</Button></div>;
  }
  if (!datos) return <div className="space-y-3"><Skeleton className="h-36 rounded-2xl" /><Skeleton className="h-64 rounded-2xl" /></div>;
  if (datos.sinTablas) {
    return <div className="rounded-2xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">Todavía no se crean las tablas de nómina. Cuando se creen, aquí se suben los recibos de cada quincena.</div>;
  }

  return (
    <div className="space-y-4">
      {/* Subir la quincena */}
      <div
        onDragOver={(e) => { e.preventDefault(); setEncima(true); }}
        onDragLeave={() => setEncima(false)}
        onDrop={(e) => { e.preventDefault(); setEncima(false); void subir([...e.dataTransfer.files]); }}
        className={`rounded-2xl border-2 border-dashed px-4 py-6 text-center transition-colors ${encima ? 'border-[#0F3D4D] bg-[#0F3D4D]/5' : 'border-border bg-card'}`}>
        {subiendo ? (
          <div className="space-y-2.5 max-w-sm mx-auto">
            <Loader2 className="w-7 h-7 mx-auto animate-spin" style={{ color: TEAL }} />
            <p className="text-sm font-semibold">Subiendo {subiendo.hechos} de {subiendo.total}</p>
            <div className="h-2 rounded-full bg-muted overflow-hidden"><span className="block h-full rounded-full transition-all" style={{ width: `${Math.round((subiendo.hechos / Math.max(subiendo.total, 1)) * 100)}%`, background: TEAL }} /></div>
          </div>
        ) : (
          <>
            <UploadCloud className="w-8 h-8 mx-auto" style={{ color: TEAL }} />
            <p className="font-semibold mt-2">{compacta ? 'Sube los recibos de la quincena' : 'Arrastra aquí los XML y PDF de la quincena'}</p>
            <p className="text-xs text-muted-foreground mt-1">Todos juntos. Cada PDF se acomoda con su XML y a cada persona le llega el suyo.</p>
            <Button variant="outline" className="mt-3 gap-1.5" onClick={() => entrada.current?.click()}><UploadCloud className="w-4 h-4" /> Elegir archivos</Button>
            <input ref={entrada} type="file" multiple accept=".xml,.pdf,application/pdf,text/xml,application/xml" className="hidden"
              onChange={(e) => { void subir([...(e.target.files ?? [])]); e.target.value = ''; }} />
          </>
        )}
      </div>

      {resultados && (
        <section className="rounded-2xl border border-border bg-card px-4 py-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold">Lo que se subió</p>
            <button onClick={() => setResultados(null)} className="p-1 text-muted-foreground" aria-label="Cerrar el resumen"><X className="w-4 h-4" /></button>
          </div>
          <div className="flex flex-wrap gap-2">
            {conteo.nuevo > 0 && <Chip color={EXITO}>{conteo.nuevo} {conteo.nuevo === 1 ? 'recibo nuevo' : 'recibos nuevos'}</Chip>}
            {conteo['pdf agregado'] > 0 && <Chip color={INFO}>{conteo['pdf agregado']} PDF {conteo['pdf agregado'] === 1 ? 'acomodado' : 'acomodados'}</Chip>}
            {conteo['ya estaba'] > 0 && <Chip color="#6b7280">{conteo['ya estaba']} ya {conteo['ya estaba'] === 1 ? 'estaba' : 'estaban'}</Chip>}
            {conteo.problema > 0 && <Chip color={PELIGRO}>{conteo.problema} con problema</Chip>}
          </div>
          {conteo.problema > 0 && (
            <ul className="space-y-1.5">
              {resultados.filter((r) => r.estado === 'problema').map((r, i) => (
                <li key={`${r.nombre}-${i}`} className="flex gap-2 text-xs">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" style={{ color: PELIGRO }} />
                  <span><b className="break-all">{r.nombre}</b>: {r.mensaje}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* De quién es cada RFC: una sola vez por persona */}
      {datos.porConfirmar.length > 0 && (
        <section className="rounded-2xl border-2 overflow-hidden" style={{ borderColor: ORO }}>
          <div className="px-4 py-3 bg-[#F4C025]/15">
            <p className="text-sm font-bold flex items-center gap-2"><UserCheck className="w-4 h-4" style={{ color: TEAL }} /> {datos.porConfirmar.length} por confirmar</p>
            <p className="text-xs text-muted-foreground mt-0.5">Estos recibos todavía no los ve nadie. Confirma de quién es cada uno: se hace una sola vez por persona y los siguientes le llegan solos.</p>
          </div>
          <div className="divide-y divide-border bg-card">
            {datos.porConfirmar.map((p) => {
              const valor = elegidos[p.rfc] ?? p.sugeridoId ?? '';
              return (
                <div key={p.rfc} className={`px-4 py-3 ${compacta ? 'space-y-2' : 'flex items-center gap-3'}`}>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold truncate">{p.nombre || 'Sin nombre en el recibo'}</p>
                    <p className="text-xs text-muted-foreground"><span className="font-mono">{p.rfc}</span>, {p.recibos} {p.recibos === 1 ? 'recibo' : 'recibos'}</p>
                  </div>
                  <div className="flex gap-2 items-center">
                    <select value={valor} onChange={(e) => setElegidos({ ...elegidos, [p.rfc]: e.target.value })} aria-label={`De quién es ${p.nombre}`}
                      className={`min-w-0 flex-1 rounded-lg border border-border bg-background px-2 text-sm ${compacta ? 'h-11' : 'h-9 w-56'}`}>
                      <option value="">Elegir persona</option>
                      {datos.usuarios.map((u) => <option key={u.id} value={u.id}>{u.nombre}{u.id === p.sugeridoId ? ' (sugerida)' : ''}</option>)}
                    </select>
                    <Button onClick={() => void confirmar(p.rfc, p.nombre)} disabled={!valor || confirmando === p.rfc}
                      className={`shrink-0 bg-[#0F3D4D] hover:bg-[#0F3D4D]/90 text-white ${compacta ? 'h-11' : 'h-9'}`}>
                      {confirmando === p.rfc ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Confirmar'}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Los recibos, por fecha de pago */}
      <div className="flex flex-wrap items-center gap-2">
        {datos.anios.length > 1 && datos.anios.map((a) => (
          <button key={a} onClick={() => { setAnio(a); setAbiertas(null); }}
            className={`rounded-full px-3.5 py-1.5 text-sm font-medium border tabular-nums ${a === datos.anio ? 'bg-[#0F3D4D] text-white border-[#0F3D4D]' : 'bg-card border-border hover:bg-muted/50'}`}>
            {a}
          </button>
        ))}
        <div className="relative flex-1 min-w-[180px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar persona" aria-label="Buscar persona"
            className={`pl-9 ${compacta ? 'h-11 text-base rounded-xl' : ''}`} />
        </div>
      </div>

      {porFecha.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          {buscar ? 'Nadie con ese nombre tiene recibos este año.' : 'Todavía no hay recibos. Sube los de la primera quincena.'}
        </div>
      ) : porFecha.map(([fecha, lista]) => {
        const abiertaEsta = abiertasReal.has(fecha);
        const total = lista.reduce((s, r) => s + r.neto, 0);
        const sinPdf = lista.filter((r) => !r.tienePdf).length;
        const sinDueno = lista.filter((r) => !r.personaId).length;
        return (
          <section key={fecha} className="rounded-2xl border border-border bg-card overflow-hidden">
            <button onClick={() => alternar(fecha)} aria-expanded={abiertaEsta}
              className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-muted/40">
              <span className="flex-1 min-w-0">
                <span className="block text-[15px] font-semibold">Pagada el {fechaCorta(fecha)}</span>
                <span className="flex flex-wrap gap-1.5 mt-1">
                  <span className="text-xs text-muted-foreground">{lista.length} {lista.length === 1 ? 'recibo' : 'recibos'}</span>
                  {sinPdf > 0 && <Chip color={ALERTA} chico>{sinPdf} sin PDF</Chip>}
                  {sinDueno > 0 && <Chip color={ORO} chico oscuro>{sinDueno} por confirmar</Chip>}
                </span>
              </span>
              <span className="text-right shrink-0">
                <span className="block text-[11px] text-muted-foreground">Neto</span>
                <span className="block text-base font-bold tabular-nums">{dinero(total)}</span>
              </span>
              <ChevronDown className={`w-4 h-4 text-muted-foreground shrink-0 transition-transform ${abiertaEsta ? 'rotate-180' : ''}`} />
            </button>
            {abiertaEsta && (
              <div className="divide-y divide-border border-t border-border">
                {lista.map((r) => (
                  <button key={r.id} onClick={() => setAbierto(r)} className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-muted/40">
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-semibold truncate">{r.persona ?? r.nombreRecibo}</span>
                      <span className="block text-xs text-muted-foreground truncate">
                        {textoPeriodo(r.periodoInicio, r.periodoFin)}{r.tipoNomina === 'Extraordinaria' ? ', extraordinaria' : ''}
                      </span>
                    </span>
                    {!r.personaId && <Chip color={ORO} chico oscuro>Por confirmar</Chip>}
                    {!r.tienePdf && <Chip color={ALERTA} chico>Sin PDF</Chip>}
                    {r.personaId && r.tienePdf && <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: EXITO }} aria-label="Completo" />}
                    <span className="text-sm font-bold tabular-nums shrink-0">{dinero(r.neto, r.moneda)}</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        );
      })}

      <ReciboDetalle recibo={abierto} compacta={compacta} onCerrar={() => { setAbierto(null); setQuitando(null); }}
        titulo={abierto ? (abierto.persona ?? abierto.nombreRecibo) : undefined}
        pie={abierto && (
          quitando ? (
            <div className="rounded-xl border border-[#D32222]/40 bg-[#D32222]/5 px-3 py-3 space-y-2">
              <p className="text-sm">¿Quitar este recibo? Se borran también su PDF y su XML. Sirve para lo que se subió por error.</p>
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" onClick={() => setQuitando(null)} disabled={quitando === 'haciendo'}>Cancelar</Button>
                <Button className="flex-1 bg-[#D32222] hover:bg-[#D32222]/90 text-white" onClick={() => void quitar()} disabled={quitando === 'haciendo'}>
                  {quitando === 'haciendo' ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Quitar'}
                </Button>
              </div>
            </div>
          ) : (
            <button onClick={() => setQuitando('preguntar')} className="w-full inline-flex items-center justify-center gap-1.5 text-sm text-[#D32222] py-2 hover:underline">
              <Trash2 className="w-4 h-4" /> Quitar este recibo
            </button>
          )
        )} />
    </div>
  );
}

function Chip({ color, children, chico, oscuro }: { color: string; children: React.ReactNode; chico?: boolean; oscuro?: boolean }) {
  return (
    <span className={`inline-flex items-center rounded-full font-semibold shrink-0 ${chico ? 'px-1.5 py-px text-[10px]' : 'px-2.5 py-1 text-xs'} ${oscuro ? 'text-[#6b5200] dark:text-[#F4C025]' : ''}`}
      style={{ background: `${color}22`, color: oscuro ? undefined : color }}>
      {children}
    </span>
  );
}
