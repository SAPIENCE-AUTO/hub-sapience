// Cerrar el management de un proyecto (dic 2026): al cerrarlo, la parte de cada persona del equipo que recibe management cuenta en su «Mis
// pagos» con el monto de ese momento. «Ya se pagó antes» lo saca de la lista sin sumarle a nadie. Reabrir lo quita de las cuentas.
// Solo Ricardo, Luis o Sergio. Ver docs/mis-pagos.md.
import { useState } from 'react';
import { CheckCircle2, Loader2, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { closeManagementCuenta } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { dinero, EXITO, Pastilla, ALERTA } from './EstadoDeCuenta';
import type { ManagementCerrado, ManagementPorCerrar, PersonaDelCierre } from './tipos';

function Personas({ personas, moneda }: { personas: PersonaDelCierre[]; moneda?: string }) {
  return (
    <ul className="divide-y divide-border">
      {personas.map((p, i) => (
        <li key={`${p.userId ?? p.nombre}-${i}`} className="flex items-start justify-between gap-3 py-1.5">
          <span className="min-w-0">
            <span className={`block text-sm ${p.cuenta ? 'font-semibold' : 'text-muted-foreground'}`}>{p.nombre} <span className="font-normal text-muted-foreground">{p.porcentaje} %</span></span>
            {!p.cuenta && p.motivo && <span className="block text-[11px] text-muted-foreground">{p.motivo}</span>}
          </span>
          <span className={`text-sm tabular-nums shrink-0 ${p.cuenta ? 'font-bold' : 'text-muted-foreground line-through decoration-muted-foreground/40'}`}>{dinero(p.monto, moneda)}</span>
        </li>
      ))}
    </ul>
  );
}

export function CierresManagement({ porCerrar, cerrados, onHecho }: { porCerrar: ManagementPorCerrar[]; cerrados: ManagementCerrado[]; onHecho: () => void }) {
  const [confirmando, setConfirmando] = useState<{ id: string; accion: 'cerrar' | 'yaPagado' } | null>(null);
  const [trabajando, setTrabajando] = useState<string | null>(null);

  const hacer = async (repartoId: string, accion: 'cerrar' | 'yaPagado' | 'reabrir') => {
    setTrabajando(repartoId);
    try {
      const r = await closeManagementCuenta({ repartoId, accion });
      const n = (r.personas as PersonaDelCierre[]).filter((p) => p.cuenta).length;
      toast.success(accion === 'cerrar' ? `Cerrado: cuenta para ${n === 1 ? '1 persona' : `${n} personas`}` : accion === 'yaPagado' ? 'Marcado como ya pagado' : 'Reabierto');
      setConfirmando(null);
      onHecho();
    } catch (e) {
      toast.error((e as Error).message || 'No se pudo.');
    } finally {
      setTrabajando(null);
    }
  };

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Cierra el management de un proyecto cuando el reparto ya esté bien. Desde ese momento le cuenta a cada persona que lo recibe. Lo de personas externas sigue con orden de compra.
        </p>
        {porCerrar.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No hay management por cerrar.</div>
        ) : porCerrar.map((g) => {
          const cuentan = g.personas.filter((p) => p.cuenta);
          const suma = cuentan.reduce((s, p) => s + p.monto, 0);
          const conf = confirmando?.id === g.repartoId ? confirmando.accion : null;
          return (
            <div key={g.repartoId} className="rounded-2xl border border-border bg-card p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-bold leading-tight">{g.codigo}</p>
                  {g.nombre && <p className="text-xs text-muted-foreground truncate">{g.nombre}</p>}
                </div>
                {g.estado && <Pastilla color={g.estado === 'Finalizado' ? EXITO : ALERTA}>{g.estado}</Pastilla>}
              </div>
              <Personas personas={g.personas} moneda={g.moneda} />
              {conf ? (
                <div className="rounded-xl bg-muted/50 p-3 space-y-2">
                  <p className="text-sm">
                    {conf === 'cerrar'
                      ? (cuentan.length ? <>Le suma <b>{dinero(suma, g.moneda)}</b> a {cuentan.map((p) => p.nombre).join(', ')}.</> : 'No le suma a nadie: ninguna persona del reparto recibe management.')
                      : 'Sale de la lista sin sumarle a nadie, porque ya se pagó por otro lado.'}
                  </p>
                  <div className="flex gap-2">
                    <Button variant="outline" className="flex-1" onClick={() => setConfirmando(null)}>Cancelar</Button>
                    <Button className="flex-1 gap-1.5 bg-[#0F3D4D] hover:bg-[#0F3D4D]/90 text-white" disabled={trabajando === g.repartoId} onClick={() => hacer(g.repartoId, conf)}>
                      {trabajando === g.repartoId && <Loader2 className="w-4 h-4 animate-spin" />} Sí, {conf === 'cerrar' ? 'cerrar' : 'sacarlo'}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button className="gap-1.5 bg-[#257E55] hover:bg-[#257E55]/90 text-white" onClick={() => setConfirmando({ id: g.repartoId, accion: 'cerrar' })}>
                    <CheckCircle2 className="w-4 h-4" /> Cerrar{suma > 0 ? `, ${dinero(suma, g.moneda)}` : ''}
                  </Button>
                  <Button variant="outline" onClick={() => setConfirmando({ id: g.repartoId, accion: 'yaPagado' })}>Ya se pagó antes</Button>
                </div>
              )}
            </div>
          );
        })}
      </section>

      {cerrados.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Cerrados</h2>
          <div className="rounded-2xl border border-border bg-card divide-y divide-border">
            {cerrados.map((g) => (
              <details key={g.repartoId} className="group px-4 py-2.5">
                <summary className="flex items-center justify-between gap-3 cursor-pointer list-none">
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{g.codigo}{g.nombre ? <span className="font-normal text-muted-foreground"> {g.nombre}</span> : null}</span>
                    <span className="block text-[11px] text-muted-foreground">
                      {g.cuenta ? 'Cerrado' : 'Ya se había pagado'} el {new Date(g.cerradoAt).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' })}{g.cerradoPor ? ` por ${g.cerradoPor}` : ''}
                    </span>
                  </span>
                  <span className="text-sm font-bold tabular-nums shrink-0">{dinero(g.personas.filter((p) => p.cuenta).reduce((s, p) => s + p.monto, 0), g.moneda)}</span>
                </summary>
                <div className="pt-2 space-y-2">
                  <Personas personas={g.personas} moneda={g.moneda} />
                  <Button variant="outline" size="sm" className="gap-1.5" disabled={trabajando === g.repartoId}
                    onClick={() => { if (window.confirm(`¿Reabrir ${g.codigo}? Lo que sumó a cada persona sale de su cuenta hasta que se vuelva a cerrar.`)) void hacer(g.repartoId, 'reabrir'); }}>
                    <RotateCcw className="w-3.5 h-3.5" /> Reabrir
                  </Button>
                </div>
              </details>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
