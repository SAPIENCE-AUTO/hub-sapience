// Lee el Alegra de AGC y pone al día Cobranza, igual que «Traer de Alegra» (docs/cobranza.md, «Alegra»). Con --simular solo dice qué haría: no escribe nada
// en la base (ni siquiera la lectura) y en Alegra, como siempre, solo lee. Las llaves ALEGRA_EMAIL y ALEGRA_TOKEN salen del .env y nunca se imprimen.
// uso: cd server && npx tsx --env-file=../.env scripts/sincronizar-cobranza-alegra.ts --simular
import { pool } from '../compat';
import { fechaCorta, monto } from '../../src/lib/cobranza/alegra';
import { QUIEN_SCRIPT, sincronizarConAlegra } from '../../src/serverUtils/cobranza/alegra/sincronizar';

const simular = process.argv.includes('--simular');

async function main() {
  const r = await sincronizarConAlegra({ origen: 'script', quien: QUIEN_SCRIPT, simular });
  if (r.ocupado) { console.log(r.texto); return; }
  console.log(`${simular ? 'SIMULACRO (no se escribió nada)' : 'Lectura hecha'}: ${r.texto}.`);
  const p = r.plan;
  if (!p) {
    for (const f of r.fallas) console.log(`  no se pudo guardar ${f.folio}: ${f.error}`);
    return;
  }
  const linea = (f: { folio: string; clienteNombre: string; subtotal: number; moneda: string; fecha: string }) =>
    `${f.folio} · ${f.clienteNombre} · ${monto(f.subtotal, f.moneda)} sin IVA · ${fechaCorta(f.fecha)}`;
  if (p.nuevas.length) console.log('\nEntrarían solas:');
  for (const x of p.nuevas) console.log(`  ${linea(x.factura)} → ${x.dealNombre} (${x.por}${x.reemplazaA ? `, reemplaza a ${x.reemplazaA.folio}` : ''})`);
  if (p.cobradas.length) console.log('\nSe marcarían cobradas:');
  for (const x of p.cobradas) console.log(`  ${linea(x.factura)}`);
  if (p.anuladas.length) console.log('\nSe cancelarían (anuladas en Alegra):');
  for (const x of p.anuladas) console.log(`  ${linea(x.factura)}${x.reemplazo ? ` → la reemplaza ${x.reemplazo.folio}` : ''}`);
  if (p.completar.length) console.log('\nSe completarían datos:');
  for (const x of p.completar) console.log(`  ${x.factura.folio}: ${Object.entries(x.campos).map(([k, v]) => `${k} = ${v}`).join(', ')}`);
  if (p.revisar.length) console.log('\nPara revisar:');
  for (const x of p.revisar) {
    console.log(`  ${linea(x.factura)} [${x.motivo}] ${x.detalle}`);
    for (const c of x.candidatos.slice(0, 3)) console.log(`      ¿${c.nombre}? ${c.pistas.join(', ') || 'sin pistas'}; le faltan ${monto(c.falta, x.factura.moneda)}${c.sinPrecio ? ' (sin precio)' : ''}`);
  }
  if (p.delGrupo.length) console.log(`\nNo cuentan (a empresas del grupo): ${p.delGrupo.map(f => f.folio).join(', ')}`);
}

main()
  .catch((e) => { console.error('❌', (e as Error).message); process.exitCode = 1; })
  .finally(() => pool.end().catch(() => {}));
