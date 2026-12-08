// Carga única del histórico de pagos de management (2024 y 2025, Excel de Monday) al módulo «Pagos de management». Lee un archivo JSON con, por proyecto del Hub, el
// presupuesto y lo que se le pagó a cada persona (ver ArchivoHistorico en src/serverUtils/pagosManagement/historico.ts; el archivo trae nombres y montos reales y NO se
// guarda en el repositorio). SIN `--aplicar` solo lee la base y cuenta qué se cargaría: no escribe nada. Con `--aplicar` guarda un reparto por proyecto (nunca pisa uno que
// ya exista) y al terminar vuelve a leer la base para comprobar que quedó igual que el plan. No se ejecuta solo.
//
// Uso (desde server/; el .env local es la base de producción):
//   npx tsx --env-file=../.env scripts/cargar-historico-management.ts <archivo.json> [--salida plan.json] [--aplicar]
//
// El archivo JSON sale del Excel que se armó con Sergio (hojas «Asignar proyectos» y «Detalle»): `historico-management-desde-excel.py <excel.xlsx> <archivo.json>`.
//
// Para DESHACER una carga (borra solo lo que dejó este script; los rubros y las personas se van en cascada y los repartos que se hayan guardado desde la pantalla
// no se tocan; probado en test-historico-management.ts):
//   delete from pagos_management_proyectos where actualizado_por = 'Carga del histórico 2024 y 2025 (Excel de Monday)';
import fs from 'node:fs';
import { pool } from '../compat/db';
import { aplicarCarga, planearCarga, verificarCarga, type ArchivoHistorico } from '../../src/serverUtils/pagosManagement/historico';

const dinero = (n: number) => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });

async function main() {
  const args = process.argv.slice(2);
  const aplicar = args.includes('--aplicar');
  const iSalida = args.indexOf('--salida');
  const salida = iSalida >= 0 ? args[iSalida + 1] : undefined;
  const archivo = args.find((a, i) => !a.startsWith('--') && (iSalida < 0 || i !== iSalida + 1));
  if (!archivo) throw new Error('Falta el archivo JSON: scripts/cargar-historico-management.ts <archivo.json> [--salida plan.json] [--aplicar]');

  const datos = JSON.parse(fs.readFileSync(archivo, 'utf8')) as ArchivoHistorico;
  if (!Array.isArray(datos.repartos)) throw new Error('El archivo no trae «repartos».');

  const plan = await planearCarga(datos);
  if (salida) fs.writeFileSync(salida, JSON.stringify(plan, null, 2));

  const por = (accion: string) => plan.filter((p) => p.accion === accion);
  const cargar = por('cargar');
  const personas = cargar.reduce((s, p) => s + p.personas.length, 0);
  const montoExcel = cargar.reduce((s, p) => s + p.personas.reduce((t, x) => t + x.montoExcel, 0), 0);
  const montoHub = cargar.reduce((s, p) => s + p.personas.reduce((t, x) => t + x.montoHub, 0), 0);
  const presupuesto = cargar.reduce((s, p) => s + p.presupuesto, 0);
  console.log(`Proyectos en el archivo: ${plan.length}`);
  console.log(`  se cargarían: ${cargar.length} (${personas} renglones de persona, presupuesto ${dinero(presupuesto)}, pagado ${dinero(montoExcel)}; el Hub mostraría ${dinero(montoHub)})`);
  console.log(`  se saltan: ${por('saltar').length}`);
  console.log(`  con problemas: ${por('error').length}`);
  for (const p of [...por('saltar'), ...por('error')].slice(0, 40)) console.log(`    - ${p.proyectoHub}: ${p.motivo}`);
  const estados = new Map<string, number>();
  for (const p of cargar) estados.set(p.estado, (estados.get(p.estado) ?? 0) + 1);
  console.log(`  por estado de reparto: ${[...estados].map(([e, n]) => `${e} ${n}`).join(', ') || '—'}`);
  if (salida) console.log(`Plan guardado en ${salida}`);

  if (!aplicar) {
    console.log('\nNo se escribió nada en la base (falta --aplicar).');
    return;
  }
  if (por('error').length) throw new Error('Hay proyectos con problemas: no se carga nada.');
  const r = await aplicarCarga(plan);
  console.log(`\nCargados: ${r.cargados}. Saltados: ${r.saltados}.`);
  const diferencias = await verificarCarga(plan);
  if (diferencias.length) {
    console.log(`La verificación encontró ${diferencias.length} diferencia(s):`);
    for (const d of diferencias.slice(0, 40)) console.log(`  - ${d}`);
    process.exitCode = 1;
  } else {
    console.log('Verificación: todo lo cargado quedó igual que el plan (presupuesto, personas, porcentajes y montos al centavo).');
  }
}

main()
  .catch((err) => { console.error(err instanceof Error ? err.message : err); process.exitCode = 1; })
  .finally(() => pool.end());
