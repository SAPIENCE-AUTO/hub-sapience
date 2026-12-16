import { Badge } from '@/components/ui/badge';
import { resumenDeEntrega, textoDeHace, type Entrega } from '@/lib/prework/panel';
import { ICONO_PASO } from './iconos';

/**
 * Un renglón de la lista de entregas (Material → Todo y la lista por persona): quién, qué misión, cuándo, lo que dijo en una
 * línea, los tipos de paso y sus tags. Ya no lleva la pastilla de estado (el estado manual Pendiente/Entregada/Revisada se
 * quitó del panel); en su lugar dice en qué día del estudio cayó, si se sabe.
 */
export function FilaEntrega({ r, mostrarMision = true, mostrarPersona = true, onAbrir }: {
  r: Entrega & { dia?: number };
  mostrarMision?: boolean;
  mostrarPersona?: boolean;
  onAbrir: () => void;
}) {
  const iconos = [...new Set((r.pasos ?? []).map((p) => p.tipo))].slice(0, 4);
  return (
    <button type="button" onClick={onAbrir} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/50">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">
          {mostrarMision && r.misionTitulo}
          {mostrarMision && mostrarPersona && <span className="font-normal text-muted-foreground"> · </span>}
          {mostrarPersona && <span className={mostrarMision ? 'font-normal text-muted-foreground' : ''}>{r.participanteNombre}</span>}
          <span className="font-normal text-muted-foreground"> · {textoDeHace(r.entregadaAt)}</span>
        </p>
        <p className="truncate text-xs text-muted-foreground">{resumenDeEntrega(r)}</p>
      </div>
      <span className="hidden items-center gap-0.5 sm:flex">
        {iconos.map((t) => { const I = ICONO_PASO[t]; return <I key={t} className="h-3.5 w-3.5 text-muted-foreground" />; })}
      </span>
      <div className="hidden items-center gap-1 md:flex">
        {r.tags.slice(0, 3).map((t) => <Badge key={t.id} variant="secondary" className="text-[10px]">{t.nombre}</Badge>)}
      </div>
      {r.dia !== undefined && <span className="whitespace-nowrap text-[11px] text-muted-foreground">Día {r.dia}</span>}
    </button>
  );
}
