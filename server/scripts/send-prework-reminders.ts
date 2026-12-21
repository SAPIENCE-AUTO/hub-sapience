// Los recordatorios del Prework, a mano (docs/prework.md, «Recordatorios automáticos»). El servidor ya los manda solo cada
// mañana (server/preworkAvisosProgramados.ts); este script sirve para ver qué saldría hoy SIN mandar ni guardar nada
// (--simular) o para mandarlos a mano si un día el servidor no corrió. Usa la misma regla (src/lib/prework/avisos.ts) y la misma
// tabla, así que no repite lo que ya salió hoy. En el simulacro los correos salen tapados (a***@dominio).
//
// uso (desde server/):
//   npx tsx --env-file=../.env scripts/send-prework-reminders.ts --simular
//   npx tsx --env-file=../.env scripts/send-prework-reminders.ts            (manda de verdad)
//   --fecha=2026-12-22 cambia el día (solo con --simular)
import { pool } from '../compat';
import { fechaHoyMexico } from '../preworkDate';
import { enviarAvisosDelDia } from '../../src/serverUtils/prework/avisos';

const tapar = (email: string) => email.replace(/^(.)[^@]*@/, '$1***@');
const ETIQUETA = { se_abre: 'Hoy se abre', te_falta: 'Te falta', no_entra: 'Todavía no entras' } as const;

async function main() {
  const simular = process.argv.includes('--simular');
  const fecha = process.argv.find((a) => a.startsWith('--fecha='))?.slice('--fecha='.length);
  if (fecha && !simular) throw new Error('--fecha solo se usa con --simular');
  if (!simular && !process.env.MS_CLIENT_ID) throw new Error('Falta la configuración de Microsoft Graph (MS_CLIENT_ID y demás) para mandar correos.');
  const hoy = fecha ?? fechaHoyMexico();

  const r = await enviarAvisosDelDia({ hoy, simular });
  console.log(`${simular ? 'SIMULACRO (no se manda ni se guarda nada)' : 'ENVÍO'} del ${hoy}: ${r.decisiones.length} personas en estudios prendidos`);
  for (const d of r.decisiones) {
    const que = d.tipo ? `${ETIQUETA[d.tipo]}${d.misiones.length ? `: ${d.misiones.join(' · ')}` : ''}` : `nada (${d.motivo})`;
    console.log(`  ${d.estudio} | ${d.nombre} <${tapar(d.email)}> | ${que}${d.tipo && !simular ? ` → ${d.resultado}` : ''}`);
  }
  if (!simular) console.log(`✅ ${r.enviados} enviados${r.fallidos ? `, ❌ ${r.fallidos} no salieron` : ''}`);
}

main()
  .then(() => pool.end())
  .catch(async (e) => { console.error('❌', (e as Error).message); await pool.end().catch(() => {}); process.exit(1); });
