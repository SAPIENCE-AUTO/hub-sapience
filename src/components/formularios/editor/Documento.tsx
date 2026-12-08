import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { crearImagenFormulario, traerImagenDeEnlace } from 'zite-endpoints-sdk';
import { ArrowDown, ArrowUp, EyeOff, Flag, GitBranch, Loader2, Lock, MessageSquareText, MoreHorizontal, Plus, Repeat, Smartphone, Trash2, Users } from 'lucide-react';
import { SECCION_INICIO } from '@/lib/formularios/inicio';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ALERTA, TEAL } from '@/lib/toolColors';
import { alertaEnPalabras, frenteEnPalabras, logicaDeSeccion, ubicar } from '@/lib/formularios/palabras';
import {
  GRUPOS_TIPOS, agregarPregunta, agregarSeccion, cambiarFrente, cambiarPregunta, cambiarSeccion, cambiarTextos, moverSeccion, quitarSeccion, usosDeSeccion,
} from '@/lib/formularios/editar';
import { PAISES } from '@/lib/formularios/paises';
import { reglaVigente } from '@/lib/formularios/nse';
import { TIPOS, type Definicion, type Seccion, type TipoPregunta } from '@/lib/formularios/tipos';
import type { Editor } from './useEditorFiltro';
import { BotonIcono, Contexto, Logica, SECCION_PERFILES, claveDestino, useAlCerrarMenu, type ContextoDoc, type Destino, type Quitar } from './comun';
import { EditorCondicion } from './Ajustes';
import { conImagenEnOpcion, tipoConImagen } from './Opciones';
import { MUESTRA_BIENVENIDA, MUESTRA_FINAL, MuestraCelular } from './MuestraCelular';
import { PreguntaDoc } from './PreguntaDoc';
import { TextoEditable } from './TextoEditable';
import { esCampoDeTexto, imagenesDe, subirImagenFiltro, traeArchivos } from './imagenes';
import { PropuestaIA } from '../generador/PropuestaIA';

function MenuTipos({ onElegir, children }: { onElegir: (t: TipoPregunta) => void; children: React.ReactNode }) {
  const { despues, alCerrar } = useAlCerrarMenu();
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-[70vh] w-60 overflow-y-auto" onCloseAutoFocus={alCerrar}>
        {GRUPOS_TIPOS.map((g, i) => (
          <div key={g.nombre}>
            {i > 0 && <DropdownMenuSeparator />}
            <DropdownMenuLabel className="text-[11px] text-muted-foreground">{g.nombre}</DropdownMenuLabel>
            {g.tipos.map((t) => <DropdownMenuItem key={t} onSelect={() => despues(() => onElegir(t))}>{TIPOS[t].nombre}</DropdownMenuItem>)}
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Las secciones del documento con un hueco en el lugar de las que la IA todavía escribe. */
function conHuecos(def: Definicion, pendientes?: { orden: string[]; titulos: Record<string, string>; escribiendo: Set<string> }) {
  const escritas = def.secciones.map((seccion) => ({ seccion, id: seccion.id, titulo: '', escribiendo: false }));
  if (!pendientes) return escritas;
  const huecos = pendientes.orden.filter((id) => !def.secciones.some((s) => s.id === id));
  if (!huecos.length) return escritas;
  const lugar = new Map(pendientes.orden.map((id, i) => [id, i]));
  const todas = [...escritas, ...huecos.map((id) => ({ seccion: undefined, id, titulo: pendientes.titulos[id] ?? '', escribiendo: pendientes.escribiendo.has(id) }))];
  return todas.sort((a, b) => (lugar.get(a.id) ?? Infinity) - (lugar.get(b.id) ?? Infinity));
}

/**
 * Cada parte del documento (portada, cada sección, pantalla final, perfiles) es su propia tarjeta:
 * un encabezado OSCURO que dice qué parte es y se queda fijo arriba mientras se lee, las preguntas
 * separadas por una rayita y un pie que dice dónde termina. `overflow: clip` (no `hidden`) redondea
 * las esquinas sin romper el encabezado fijo.
 */
const tarjeta = 'rounded-xl border border-[#BFCCD3] bg-white shadow-[0_1px_2px_rgba(15,61,77,0.10),0_6px_16px_-6px_rgba(15,61,77,0.18)] [overflow:clip]';
const pastilla = 'inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-white/35 bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-white';
const rayita = 'border-[#E8ECEF]';

/**
 * El encabezado de una tarjeta: un cuadro con el número de la sección (dorado) o un ícono, arriba qué es
 * («Sección 4 de 12») y abajo su título; a la derecha, pastillas y herramientas. Va en teal oscuro (en gris
 * azulado el de «Antes de empezar», que es fijo del Hub) y blanco: es lo que más se distingue al recorrer el documento.
 */
function Banda({ etiqueta, tamano, titulo, numero, icono, fija, children }: {
  etiqueta: string;
  /** Cuánto trae («9 preguntas»), junto a la etiqueta. */
  tamano?: string;
  titulo?: ReactNode;
  /** El número de la sección, en un cuadro dorado. */
  numero?: number;
  /** Para las partes sin número (portada, pantalla final, perfiles): un ícono en el mismo cuadro, sin el dorado. */
  icono?: ReactNode;
  fija?: boolean;
  children?: ReactNode;
}) {
  return (
    <header className={`sticky top-0 z-20 flex items-center gap-3 px-4 py-2.5 text-white shadow-[0_2px_5px_rgba(15,61,77,0.25)] sm:px-6 ${fija ? 'bg-[#4A5668]' : 'bg-[#0F3D4D]'}`}>
      {(numero !== undefined || icono) && (
        <span className={`flex h-8 min-w-[32px] flex-shrink-0 items-center justify-center rounded-lg px-1.5 text-[15px] font-extrabold leading-none ${numero !== undefined && !fija ? 'bg-[#F4C025] text-[#0F3D4D]' : 'bg-white/20 text-white'}`}>
          {numero ?? icono}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-3 text-[10.5px] font-bold uppercase leading-4 tracking-[0.09em] text-white/80">
          {etiqueta}
          {tamano && <span className="text-[11.5px] font-medium normal-case tracking-normal">{tamano}</span>}
        </p>
        {titulo && <h2 className="text-[17px] font-bold leading-snug text-white">{titulo}</h2>}
      </div>
      {children}
    </header>
  );
}

function HuecoSeccion({ titulo, escribiendo, n, de }: { titulo: string; escribiendo: boolean; n: number; de: number }) {
  return (
    <section className="rounded-xl border border-dashed border-[#0F3D4D]/40 bg-white/70 px-4 py-4 sm:px-6">
      <p className="text-[10.5px] font-bold uppercase leading-4 tracking-[0.09em]" style={{ color: `${TEAL}99` }}>Sección {n} de {de}</p>
      <p className="text-[17px] font-bold leading-snug text-[#1F1F23]/50">{titulo.split('{opcion}').join('…')}</p>
      <p className="mt-1 flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
        {escribiendo ? <><Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F3D4D]" />La IA está escribiendo esta sección…</> : 'En fila para escribirse'}
      </p>
    </section>
  );
}

const botonAgregar = 'flex items-center gap-1 rounded-md px-2 py-1 text-[13px] font-medium text-[#0F3D4D]/80 hover:bg-[#0F3D4D]/5 hover:text-[#0F3D4D]';

function SeccionDoc({ s, i, n, de, total, ctx }: { s: Seccion; i: number; /** Su lugar en el documento (con los huecos de lo que la IA aún escribe) y cuántas hay. */ n: number; de: number; total: number; ctx: ContextoDoc }) {
  const { def, aplicar, quitar, nuevo, setNuevo, ia } = ctx;
  const [condicion, setCondicion] = useState(false);
  const [intro, setIntro] = useState(false);
  const [comentar, setComentar] = useState(false);
  const delNse = s.preguntas.some((p) => !!def.nse?.puntos[p.id]);
  // «Antes de empezar» la pone el Hub en todos los filtros: no se mueve, no se quita y no se le agregan preguntas.
  const inicio = s.id === SECCION_INICIO;
  const despuesDelInicio = i === 1 && def.secciones[0]?.id === SECCION_INICIO;
  const { despues, alCerrar } = useAlCerrarMenu();

  const agregar = (tipo: TipoPregunta) => {
    let id = '';
    aplicar((d) => { const r = agregarPregunta(d, s.id, tipo); id = r.id; return r.def; });
    setNuevo(id);
  };
  const pedirQuitar = () => {
    const usos = usosDeSeccion(def, s.id);
    const hacer = () => aplicar((d) => quitarSeccion(d, s.id));
    quitar({ que: `la sección «${s.titulo ?? s.id}» con sus ${s.preguntas.length} preguntas`, usos, hacer, confirmar: true });
  };

  const lineas = logicaDeSeccion(def, s);
  const nPreguntas = s.preguntas.filter((p) => p.tipo !== 'contenido').length;
  const conEncabezado = !!s.intro || intro || lineas.length > 0 || comentar || condicion;

  return (
    <section id={`filtro-s-${s.id}`} data-parte={s.id} className={`group/s scroll-mt-24 ${tarjeta}`}>
      <Banda
        etiqueta={`Sección ${n} de ${de}`}
        tamano={`${nPreguntas} ${nPreguntas === 1 ? 'pregunta' : 'preguntas'}`}
        numero={n}
        fija={inicio}
        titulo={inicio ? s.titulo : (
          <TextoEditable
            enOscuro valor={s.titulo ?? ''} linea etiqueta="Título de la sección" placeholder="Sección sin título"
            abrir={nuevo === s.id} onCerrar={() => nuevo === s.id && setNuevo(null)}
            onGuardar={(v) => aplicar((d) => cambiarSeccion(d, s.id, { titulo: v || undefined }))}
          />
        )}
      >
        <div className="flex flex-shrink-0 items-center gap-1.5">
          {/* En el celular solo el candado: el texto le quitaría el lugar al título. */}
          {inicio && <span className={pastilla} title="La pone el Hub en todos los filtros"><Lock className="h-3 w-3" /><span className="hidden sm:inline">En todos los filtros</span></span>}
          {s.repetirPor && <span className={`${pastilla} hidden sm:inline-flex`} title="Se repite una vez por cada opción marcada (abajo dice en cuál)"><Repeat className="h-3 w-3" />Se repite</span>}
          {s.mostrarSi && <span className={`${pastilla} hidden sm:inline-flex`} title="Solo aparece si se cumple una condición (abajo dice cuál)"><GitBranch className="h-3 w-3" />Solo si…</span>}
          {!inicio && <div className="flex items-center transition-opacity sm:opacity-0 sm:group-hover/s:opacity-100 sm:focus-within:opacity-100">
            {ia && !delNse && <BotonIcono enOscuro titulo="Comentar la lógica de esta sección a la IA" onClick={() => setComentar((x) => !x)}><MessageSquareText className="h-4 w-4" /></BotonIcono>}
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <button type="button" aria-label="Más de esta sección" className="flex h-7 w-7 items-center justify-center rounded-md text-white/80 hover:bg-white/15 hover:text-white">
                  <MoreHorizontal className="h-4 w-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60" onCloseAutoFocus={alCerrar}>
                <DropdownMenuItem disabled={i === 0 || despuesDelInicio} onSelect={() => aplicar((d) => moverSeccion(d, s.id, -1))}><ArrowUp className="mr-2 h-4 w-4" />Subir sección</DropdownMenuItem>
                <DropdownMenuItem disabled={i === total - 1} onSelect={() => aplicar((d) => moverSeccion(d, s.id, 1))}><ArrowDown className="mr-2 h-4 w-4" />Bajar sección</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => despues(() => setCondicion(true))}>{s.mostrarSi ? 'Cambiar cuándo aparece…' : 'Mostrar solo si…'}</DropdownMenuItem>
                {!s.intro && <DropdownMenuItem onSelect={() => despues(() => setIntro(true))}>Agregar texto de entrada</DropdownMenuItem>}
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={total === 1} className="text-[#D32222] focus:text-[#D32222]" onSelect={pedirQuitar}><Trash2 className="mr-2 h-4 w-4" />Quitar sección</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>}
        </div>
      </Banda>
      {conEncabezado && (
        <div className="px-4 pt-3 sm:px-6">
          {(s.intro || intro) && (
            <p className="whitespace-pre-line text-[14px] leading-relaxed text-[#45454D]">
              <TextoEditable formato valor={s.intro ?? ''} etiqueta="Texto de entrada" placeholder="Texto que se lee al entrar a la sección" abrir={intro} onCerrar={() => setIntro(false)} onGuardar={(v) => aplicar((d) => cambiarSeccion(d, s.id, { intro: v || undefined }))} />
            </p>
          )}
          <Logica lineas={lineas} className={s.intro || intro ? 'mt-1.5' : ''} />
          {comentar && <PropuestaIA alcance={{ seccion: s.id }} onCerrar={() => setComentar(false)} />}
          {condicion && (
            <EditorCondicion lugar={{ seccion: s.id }} actual={s.mostrarSi} onCerrar={() => setCondicion(false)} onGuardar={(c) => aplicar((d) => cambiarSeccion(d, s.id, { mostrarSi: c }))} />
          )}
        </div>
      )}
      {/* El espacio de arriba deja ver completa la barra de herramientas de la primera pregunta cuando se elige. */}
      <div className="px-4 pb-2 pt-5 sm:px-6">
        {s.preguntas.map((p) => <div key={p.id} className={`border-t first:border-t-0 ${rayita}`}><PreguntaDoc s={s} p={p} /></div>)}
      </div>
      <footer className={`flex items-center gap-3 border-t bg-[#F1F5F7] px-4 py-1.5 sm:px-6 ${rayita}`}>
        {!inicio && (
          <MenuTipos onElegir={agregar}>
            <button type="button" className={botonAgregar}><Plus className="h-3.5 w-3.5" />Agregar pregunta</button>
          </MenuTipos>
        )}
        <span className="ml-auto flex-shrink-0 py-1 text-[11.5px] font-semibold text-[#5B687B]">Fin de la sección {n}</span>
      </footer>
    </section>
  );
}

function Frentes({ ctx }: { ctx: ContextoDoc }) {
  const { def, aplicar, ia } = ctx;
  const [comentar, setComentar] = useState(false);
  const frentes = def.frentes ?? [];
  const pais = PAISES[def.pais];
  const vigente = reglaVigente(def.pais);
  return (
    <section id={`filtro-s-${SECCION_PERFILES}`} className={`scroll-mt-24 ${tarjeta}`}>
      <Banda etiqueta="Solo para el equipo" titulo="Perfiles y cuotas" icono={<Users className="h-4 w-4" />}>
        <div className="flex flex-shrink-0 items-center gap-1.5">
          <span className={`${pastilla} hidden sm:inline-flex`}><EyeOff className="h-3 w-3" />El participante no lo ve</span>
          {ia && <BotonIcono enOscuro titulo="Comentar los perfiles y cuotas a la IA" onClick={() => setComentar((x) => !x)}><MessageSquareText className="h-4 w-4" /></BotonIcono>}
        </div>
      </Banda>
      <div className="px-4 py-4 sm:px-6">
      {comentar && <PropuestaIA alcance={{ frentes: true }} onCerrar={() => setComentar(false)} />}
      {frentes.length === 0 && <p className="text-[13px] text-muted-foreground">Este filtro no tiene perfiles.</p>}
      <ul className={`divide-y ${rayita}`}>
        {frentes.map((f) => (
          <li key={f.id} className="py-3 text-[14px] first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              {/* Los que salen de la Muestra: nombre y cuota se cambian allá (el filtro los toma solo). */}
              <span className="font-semibold text-[#1F1F23]">
                {f.perfilMuestra
                  ? f.nombre
                  : <TextoEditable valor={f.nombre} linea obligatorio etiqueta="Nombre del perfil" onGuardar={(v) => aplicar((d) => cambiarFrente(d, f.id, { nombre: v }))} />}
              </span>
              <label className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
                Cuota
                {f.perfilMuestra
                  ? <span className="font-medium text-[#1F1F23]" title="Se cambia en Reclutamiento → Muestra">{f.meta} · de la Muestra</span>
                  : <CuotaFrente valor={f.meta} onGuardar={(meta) => aplicar((d) => cambiarFrente(d, f.id, { meta }))} />}
              </label>
            </div>
            <p className="mt-0.5 text-[12.5px] leading-snug text-[#257E55]">↳ {frenteEnPalabras(def, f)}</p>
          </li>
        ))}
      </ul>
      {(def.alertas?.length ?? 0) > 0 && (
        <div className={`mt-4 border-t pt-4 ${rayita}`}>
          <h3 className="text-[14px] font-bold text-[#1F1F23]">Alertas</h3>
          <ul className="mt-1 space-y-0.5">
            {def.alertas!.map((a, i) => <li key={i} className="text-[12.5px]" style={{ color: ALERTA }}>↳ {alertaEnPalabras(def, a)}</li>)}
          </ul>
        </div>
      )}
      <p className={`mt-4 border-t pt-4 text-[12.5px] text-muted-foreground ${rayita}`}>
        {pais?.nombre ?? def.pais}
        {def.nse ? ` · NSE ${def.nse.regla ?? 'propio'}${vigente && def.nse.regla && def.nse.regla !== vigente ? ` (la vigente es ${vigente})` : ''}. El NSE es alerta, nunca descarte.` : ' · sin regla de NSE.'}
      </p>
      </div>
    </section>
  );
}

function CuotaFrente({ valor, onGuardar }: { valor: number; onGuardar: (n: number) => void }) {
  const [texto, setTexto] = useState(String(valor));
  useEffect(() => setTexto(String(valor)), [valor]);
  const guardar = () => {
    const n = Number(texto);
    if (Number.isInteger(n) && n > 0 && n !== valor) onGuardar(n); else setTexto(String(valor));
  };
  return (
    <input
      aria-label="Cuota"
      inputMode="numeric"
      className="w-14 rounded-md border bg-white px-2 py-0.5 text-[13px] text-[#1F1F23]"
      value={texto}
      onChange={(e) => setTexto(e.target.value.replace(/\D/g, ''))}
      onBlur={guardar}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setTexto(String(valor)); e.currentTarget.blur(); } }}
    />
  );
}

/**
 * Vista Documento: el screener de arriba abajo, como lo leerá el cliente, con
 * la lógica en palabras bajo cada pregunta y opción. Todo texto se corrige con un clic; las imágenes
 * se arrastran o se pegan sobre la opción o la pregunta.
 */
export function Documento({ editor, ia, pendientes }: {
  editor: Editor;
  ia?: ContextoDoc['ia'];
  /** Fase 3: secciones de la estructura que la IA todavía está escribiendo, en su orden. Se ven como un hueco en su lugar. */
  pendientes?: { orden: string[]; titulos: Record<string, string>; escribiendo: Set<string> };
}) {
  const { def, aplicar } = editor;
  const [subiendo, setSubiendo] = useState<Set<string>>(new Set());
  const [nuevo, setNuevo] = useState<string | null>(null);
  const [porQuitar, setPorQuitar] = useState<Quitar | null>(null);
  const [elegida, setElegida] = useState<string | null>(null);
  /** Lo que se ve en el celular de al lado: la parte del documento donde se hizo clic. */
  const [enCelular, setEnCelular] = useState<string | null>(null);
  const apuntado = useRef<Destino | null>(null);
  const defRef = useRef<Definicion>(def);
  defRef.current = def;

  const ponerImagen = async (destino: Destino, archivo: File) => {
    const p = ubicar(defRef.current, destino.pregunta)?.pregunta;
    if (!p) return;
    if (destino.tipo === 'opcion' && !tipoConImagen(p)) {
      toast.error('Las opciones de este tipo de pregunta no llevan imagen. Suéltala sobre la pregunta para ponerla arriba.');
      return;
    }
    const clave = claveDestino(destino);
    setSubiendo((s) => new Set(s).add(clave));
    try {
      const url = await subirImagenFiltro(archivo);
      // Se busca otra vez: mientras subía pudo cambiar el tipo o el texto.
      const actual = ubicar(defRef.current, destino.pregunta)?.pregunta;
      if (!actual) return;
      if (destino.tipo === 'pregunta') aplicar((d) => cambiarPregunta(d, actual.id, { imagen: url }));
      else {
        const tipo = tipoConImagen(actual);
        aplicar(conImagenEnOpcion(actual, destino.opcion, url));
        if (tipo && tipo !== actual.tipo) toast.success(`La pregunta pasó a «${TIPOS[tipo].nombre}» para que se vean las imágenes.`);
      }
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo subir la imagen.');
    } finally {
      setSubiendo((s) => { const n = new Set(s); n.delete(clave); return n; });
    }
  };

  const ponerImagenDeEnlace = async (destino: Destino, url: string) => {
    const clave = claveDestino(destino);
    setSubiendo((s) => new Set(s).add(clave));
    try {
      const r = await traerImagenDeEnlace({ url }) as { base64: string; tipo: string; nombre: string };
      const bytes = Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0));
      await ponerImagen(destino, new File([bytes], r.nombre, { type: r.tipo }));
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo traer la imagen de ese enlace.');
      setSubiendo((s) => { const n = new Set(s); n.delete(clave); return n; });
    }
  };

  /** Una imagen hecha con IA a partir de una descripción breve; se sube como cualquier otra. */
  const crearImagenConIA = async (destino: Destino, pedido: string) => {
    const clave = claveDestino(destino);
    setSubiendo((s) => new Set(s).add(clave));
    try {
      const r = await crearImagenFormulario({ pedido, formularioId: ia?.formularioId }) as { base64: string; tipo: string; nombre: string };
      ia?.contarUso();
      const bytes = Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0));
      await ponerImagen(destino, new File([bytes], r.nombre, { type: r.tipo }));
    } catch (err) {
      toast.error((err as Error).message || 'No se pudo crear la imagen.');
      setSubiendo((s) => { const n = new Set(s); n.delete(clave); return n; });
    }
  };

  // Pegar una imagen (⌘V), o el enlace de una, la pone donde está el cursor.
  useEffect(() => {
    const pegar = (e: ClipboardEvent) => {
      if (esCampoDeTexto(e.target)) return;
      const [archivo] = imagenesDe(e.clipboardData);
      const enlace = archivo ? '' : (e.clipboardData?.getData('text/plain') ?? '').trim();
      if (!archivo && !/^https?:\/\/\S+$/i.test(enlace)) return;
      e.preventDefault();
      if (!apuntado.current) { toast('Pon el cursor sobre la opción o la pregunta y vuelve a pegar la imagen.'); return; }
      if (archivo) void ponerImagen(apuntado.current, archivo);
      else void ponerImagenDeEnlace(apuntado.current, enlace);
    };
    window.addEventListener('paste', pegar);
    return () => window.removeEventListener('paste', pegar);
  }); // se vuelve a enganchar en cada render: ponerImagen usa el editor del momento

  // Esc suelta la pregunta elegida (si no se está escribiendo).
  useEffect(() => {
    const soltar = (e: KeyboardEvent) => { if (e.key === 'Escape' && !esCampoDeTexto(e.target)) setElegida(null); };
    window.addEventListener('keydown', soltar);
    return () => window.removeEventListener('keydown', soltar);
  }, []);

  // Número de cada pregunta, de corrido (las de contenido no cuentan), como en el Word.
  const numeros = useMemo(() => {
    const out: Record<string, number> = {};
    let n = 0;
    for (const s of def.secciones) for (const p of s.preguntas) if (p.tipo !== 'contenido') out[p.id] = ++n;
    return out;
  }, [def]);

  // El celular de al lado sigue la parte que se está leyendo (la que cruza el 35 % de arriba de la pantalla).
  useEffect(() => {
    let cuadro = 0;
    const seguir = () => {
      cancelAnimationFrame(cuadro);
      cuadro = requestAnimationFrame(() => {
        const linea = window.innerHeight * 0.35;
        let actual: string | null = null;
        for (const el of document.querySelectorAll<HTMLElement>('article [data-parte]')) {
          if (el.getBoundingClientRect().top <= linea) actual = el.dataset.parte ?? null; else break;
        }
        if (actual) setEnCelular(actual);
      });
    };
    window.addEventListener('scroll', seguir, { passive: true, capture: true });
    return () => { cancelAnimationFrame(cuadro); window.removeEventListener('scroll', seguir, { capture: true }); };
  }, []);

  const ctx: ContextoDoc = useMemo(() => ({
    def, aplicar, subiendo, nuevo, setNuevo,
    ponerImagen: (d, a) => { void ponerImagen(d, a); },
    ponerImagenDeEnlace: (d, u) => { void ponerImagenDeEnlace(d, u); },
    crearImagenConIA: (d, p) => { void crearImagenConIA(d, p); },
    apuntar: (d) => { apuntado.current = d; },
    quitar: (q) => (q.usos.length || q.confirmar ? setPorQuitar(q) : q.hacer()),
    ia,
    elegida,
    elegir: setElegida,
    numeros,
  }), [def, aplicar, subiendo, nuevo, ia, elegida, numeros]); // eslint-disable-line react-hooks/exhaustive-deps

  const muestra = enCelular && (enCelular === MUESTRA_BIENVENIDA || enCelular === MUESTRA_FINAL || def.secciones.some((x) => x.id === enCelular))
    ? enCelular
    : def.secciones[0]?.id ?? MUESTRA_BIENVENIDA;

  const agregarSeccionAl = (indice: number) => {
    let id = '';
    aplicar((d) => { const r = agregarSeccion(d, indice); id = r.id; return r.def; });
    setNuevo(id);
  };

  // El título se lee tal cual; la bienvenida y las despedidas llevan negritas y color.
  const textos = (campo: 'tituloPublico' | 'bienvenida' | 'despedida' | 'noCalifica', etiqueta: string, clase: string) => (
    <TextoEditable valor={def[campo]} etiqueta={etiqueta} obligatorio formato={campo !== 'tituloPublico'} className={clase} onGuardar={(v) => aplicar((d) => cambiarTextos(d, { [campo]: v }))} />
  );

  return (
    <Contexto.Provider value={ctx}>
      <div
        className="flex items-start gap-6"
        // Una imagen soltada fuera de una opción o pregunta no debe abrirse en la pestaña.
        onDragOver={(e) => { if (traeArchivos(e.dataTransfer)) e.preventDefault(); }}
        onDrop={(e) => { if (traeArchivos(e.dataTransfer)) { e.preventDefault(); toast('Suelta la imagen sobre una opción o una pregunta.'); } }}
      >
        <article
          // Un fondo gris suave y una tarjeta blanca por parte: se ve dónde empieza y dónde termina cada una.
          className="mx-auto w-full min-w-0 max-w-[820px] flex-1 space-y-6 rounded-2xl border border-[#C9D4DA] bg-[#E3EAEE] p-3 sm:p-5"
          // Un clic fuera de toda pregunta la suelta. Lo que abre una pregunta en otra capa (menús, avisos) no cuenta.
          onPointerDown={(e) => {
            const t = e.target as HTMLElement;
            if (!e.currentTarget.contains(t)) return;
            if (!t.closest('[data-pregunta]')) setElegida(null);
            const parte = t.closest('[data-parte]')?.getAttribute('data-parte');
            if (parte) setEnCelular(parte);
          }}
        >
          <section data-parte={MUESTRA_BIENVENIDA} className={tarjeta}>
            <Banda etiqueta="Portada" titulo="Lo que ve el participante al entrar" icono={<Smartphone className="h-4 w-4" />} />
            <div className="px-4 py-5 sm:px-6">
              <h1 className="text-[26px] font-bold leading-tight text-[#1F1F23]">{textos('tituloPublico', 'Título', '')}</h1>
              <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-[#45454D]">{textos('bienvenida', 'Bienvenida', '')}</p>
            </div>
          </section>

          {(() => {
            const partes = conHuecos(def, pendientes);
            return partes.map((x, i) => (x.seccion
              ? <div key={x.seccion.id}><SeccionDoc s={x.seccion} i={def.secciones.indexOf(x.seccion)} n={i + 1} de={partes.length} total={def.secciones.length} ctx={ctx} /></div>
              : <HuecoSeccion key={`hueco-${x.id}-${i}`} titulo={x.titulo} escribiendo={x.escribiendo} n={i + 1} de={partes.length} />));
          })()}
          <button
            type="button"
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#0F3D4D]/35 bg-white/50 py-3 text-[13px] font-medium text-[#0F3D4D]/80 transition-colors hover:border-[#0F3D4D]/60 hover:bg-white hover:text-[#0F3D4D]"
            onClick={() => agregarSeccionAl(def.secciones.length)}
          ><Plus className="h-4 w-4" />Agregar sección</button>

          <section data-parte={MUESTRA_FINAL} className={tarjeta}>
            <Banda etiqueta="Pantalla final" titulo="Al terminar" icono={<Flag className="h-4 w-4" />} />
            <div className={`divide-y px-4 sm:px-6 ${rayita}`}>
              <div className="py-4">
                <p className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">Si llega al final</p>
                <p className="mt-0.5 whitespace-pre-line text-[14px] text-[#45454D]">{textos('despedida', 'Despedida', '')}</p>
              </div>
              <div className="py-4">
                <p className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">Si queda fuera antes (no se le dice por qué)</p>
                <p className="mt-0.5 whitespace-pre-line text-[14px] text-[#45454D]">{textos('noCalifica', 'Mensaje de no califica', '')}</p>
              </div>
            </div>
          </section>

          <Frentes ctx={ctx} />
        </article>

        {/* El celular al lado, solo donde cabe; en pantallas angostas está la pestaña Celular. */}
        {def.secciones.length > 0 && (
          <aside className="sticky top-4 hidden w-[340px] flex-shrink-0 xl:block">
            <MuestraCelular def={def} seccion={muestra} pregunta={elegida} onSeccion={setEnCelular} />
          </aside>
        )}
      </div>

      <AlertDialog open={!!porQuitar} onOpenChange={(o) => !o && setPorQuitar(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Quitar {porQuitar?.que}?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                {porQuitar?.usos.length ? (
                  <>
                    <p>Se usa en:</p>
                    <ul className="list-disc space-y-0.5 pl-5">{porQuitar.usos.map((u) => <li key={u}>{u}</li>)}</ul>
                    <p>Si la quitas, esa lógica deja de funcionar como ahora.</p>
                  </>
                ) : null}
                <p>Se puede deshacer.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => { porQuitar?.hacer(); setPorQuitar(null); }}>Quitar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Contexto.Provider>
  );
}
