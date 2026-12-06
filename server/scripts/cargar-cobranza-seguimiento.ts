// Carga única de las facturas del seguimiento comercial (Excel del 1 de diciembre de 2026, cruzado con Alegra y con el banco) a Cobranza. Lee un archivo JSON ya armado con las
// respuestas de Sergio aplicadas (ver ArchivoCarga en src/serverUtils/cobranza/carga.ts; trae folios, montos y clientes reales y NO se guarda en el repositorio). SIN `--aplicar`
// solo lee la base y cuenta qué se cargaría: no escribe nada. Con `--aplicar` hace SOLO lo que se pida, en este orden: razones sociales, facturas de los grupos elegidos y borrado de
// los procesos heredados (con respaldo antes), y al terminar vuelve a leer la base para comprobar que quedó igual que el plan. No se ejecuta solo.
//
// Uso (desde server/; el .env local es la base de producción):
//   npx tsx --env-file=../.env scripts/cargar-cobranza-seguimiento.ts <archivo.json> [--salida plan.json] [--resultado resultado.json]
//       [--razones-sociales] [--grupos cobradas,por-cobrar,A1] [--borrar-heredados --respaldo respaldo.json] [--aplicar]
//
// Grupos: cobradas y por-cobrar (confirmados), A1 (cobradas que quedaron esperando un sí), deal-indicado (facturas que no venían en el Excel y que Sergio mandó a un deal) e
// historicas (cobradas anteriores a la lista del Excel que Sergio mandó cargar en el deal que se les encontró).
// El resto (espera, sin-deal, sin-monto, fuera) no se carga.
// Se puede volver a correr: lo que ya está cargado se salta. Para DESHACER, ver el encabezado de src/serverUtils/cobranza/carga.ts.
import fs from 'node:fs';
import { pool } from '../compat/db';
import {
  GRUPOS_CARGABLES, aplicarFacturas, aplicarRazonesSociales, borrarHeredados, planearCarga, respaldarHeredados, resumirPlan, verificarCarga,
  type ArchivoCarga, type GrupoCarga,
} from '../../src/serverUtils/cobranza/carga';

const dinero = (n: number, moneda: string) => `${moneda} ${n.toLocaleString('es-MX', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

function valorDe(args: string[], nombre: string): string | undefined {
  const i = args.indexOf(nombre);
  return i >= 0 ? args[i + 1] : undefined;
}

async function main() {
  const args = process.argv.slice(2);
  const aplicar = args.includes('--aplicar');
  const conRazones = args.includes('--razones-sociales');
  const conHeredados = args.includes('--borrar-heredados');
  const gruposArg = valorDe(args, '--grupos');
  const grupos = (gruposArg ? gruposArg.split(',').map(s => s.trim()).filter(Boolean) : []) as GrupoCarga[];
  const salida = valorDe(args, '--salida');
  const resultado = valorDe(args, '--resultado');
  const respaldo = valorDe(args, '--respaldo');
  const valores = new Set(['--salida', '--resultado', '--grupos', '--respaldo'].map(n => args.indexOf(n) + 1).filter(i => i > 0));
  const archivo = args.find((a, i) => !a.startsWith('--') && !valores.has(i));
  if (!archivo) throw new Error('Falta el archivo JSON: scripts/cargar-cobranza-seguimiento.ts <archivo.json> [--salida plan.json] [--razones-sociales] [--grupos cobradas,por-cobrar] [--borrar-heredados --respaldo respaldo.json] [--aplicar]');
  for (const g of grupos) if (!GRUPOS_CARGABLES.includes(g)) throw new Error(`El grupo «${g}» no se puede cargar. Los que sí: ${GRUPOS_CARGABLES.join(', ')}.`);

  const datos = JSON.parse(fs.readFileSync(archivo, 'utf8')) as ArchivoCarga;
  if (!Array.isArray(datos.facturas) || !Array.isArray(datos.razonesSociales) || !Array.isArray(datos.borrar)) throw new Error('El archivo no trae «razonesSociales», «facturas» y «borrar».');

  const plan = await planearCarga(datos);
  if (salida) fs.writeFileSync(salida, JSON.stringify(plan, null, 2));

  const rs = (a: string) => plan.razonesSociales.filter(r => r.accion === a);
  console.log(`Razones sociales en el archivo: ${plan.razonesSociales.length}`);
  console.log(`  se crearían: ${rs('crear').length}. Ya existen: ${rs('existe').length}. Con problemas: ${rs('error').length}`);
  for (const r of rs('error')) console.log(`    - ${r.legalName}: ${r.motivo}`);

  console.log(`\nFacturas en el archivo: ${plan.facturas.length}`);
  for (const acc of ['cargar', 'saltar', 'error'] as const) {
    const res = resumirPlan(plan, acc);
    const n = res.reduce((s, g) => s + g.facturas, 0);
    console.log(`  ${acc === 'cargar' ? 'se cargarían' : acc === 'saltar' ? 'se saltan' : 'con problemas'}: ${n}`);
    for (const g of res) console.log(`    ${g.grupo.padEnd(11)} ${String(g.facturas).padStart(3)}  ${g.porMoneda.map(m => `${dinero(m.subtotal, m.moneda)} sin IVA / ${dinero(m.total, m.moneda)} con IVA`).join('  |  ')}`);
  }
  const malas = plan.facturas.filter(f => f.accion === 'error');
  for (const f of malas.slice(0, 40)) console.log(`    - ${f.ref} (${f.folio ?? 'sin folio'}): ${f.motivo}`);

  console.log(`\nProcesos heredados que se borrarían: ${plan.heredados.filter(h => h.accion === 'borrar').length} de ${plan.heredados.length} (con problemas: ${plan.heredados.filter(h => h.accion === 'error').length})`);
  for (const h of plan.heredados) console.log(`    ${h.accion.padEnd(6)} ${h.id.slice(0, 8)}  ${(h.cliente ?? '(sin cliente)').padEnd(16)} ${h.monto == null ? '(sin monto)' : dinero(h.monto, h.moneda ?? 'MXN')}  ${h.fase ?? ''}${h.motivo ? `  → ${h.motivo}` : ''}`);
  if (salida) console.log(`Plan guardado en ${salida}`);

  if (!aplicar) {
    console.log('\nNo se escribió nada en la base (falta --aplicar).');
    return;
  }
  if (!conRazones && !grupos.length && !conHeredados) throw new Error('Con --aplicar hay que decir qué: --razones-sociales, --grupos <…> y/o --borrar-heredados.');
  if (conRazones && rs('error').length) throw new Error('Hay razones sociales con problemas: no se carga nada.');
  if (conHeredados && !respaldo) throw new Error('Para borrar los heredados hay que pasar --respaldo <archivo.json>: ahí se guardan sus filas completas antes de borrar.');

  const salidaFinal: Record<string, unknown> = { fecha: new Date().toISOString(), archivo };
  if (conRazones) {
    const creadas = await aplicarRazonesSociales(plan, datos);
    console.log(`\nRazones sociales creadas: ${creadas.length}.`);
    salidaFinal.razonesSocialesCreadas = creadas;
  }
  if (grupos.length) {
    const creadas = await aplicarFacturas(plan, grupos);
    console.log(`Facturas cargadas (${grupos.join(', ')}): ${creadas.length}.`);
    salidaFinal.facturasCreadas = creadas;
  }
  if (conHeredados) {
    const filas = await respaldarHeredados(plan);
    fs.writeFileSync(respaldo!, JSON.stringify(filas, null, 2));
    console.log(`Respaldo de ${filas.length} procesos heredados guardado en ${respaldo}.`);
    const n = await borrarHeredados(plan);
    console.log(`Procesos heredados borrados: ${n}.`);
    salidaFinal.heredadosBorrados = n;
  }
  if (resultado) {
    fs.writeFileSync(resultado, JSON.stringify(salidaFinal, null, 2));
    console.log(`Resultado guardado en ${resultado}.`);
  }
  if (grupos.length) {
    const diferencias = await verificarCarga(plan, grupos);
    if (diferencias.length) {
      console.log(`La verificación encontró ${diferencias.length} diferencia(s):`);
      for (const d of diferencias.slice(0, 40)) console.log(`  - ${d}`);
      process.exitCode = 1;
    } else {
      console.log('Verificación: todo lo cargado quedó igual que el plan (folio, folio fiscal, montos, fechas, deal, cliente, empresa, razón social y observaciones).');
    }
  }
}

main()
  .catch((err) => { console.error(err instanceof Error ? err.message : err); process.exitCode = 1; })
  .finally(() => pool.end());
