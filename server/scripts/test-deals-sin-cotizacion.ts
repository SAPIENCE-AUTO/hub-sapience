// Pruebas del filtro «Cotización» del CRM (src/lib/comercial/cotizacionDelDeal.ts). Datos inventados, sin base.
import assert from 'node:assert/strict';
import { pasaFiltroCotizacion, OPCIONES_FILTRO_COTIZACION } from '../../src/lib/comercial/cotizacionDelDeal';

let ok = 0;
const prueba = (nombre: string, f: () => void) => { f(); ok++; console.log('✓', nombre); };

prueba('sin filtro entra todo', () => {
  assert.equal(pasaFiltroCotizacion({ cotizaciones: 0 }, ''), true);
  assert.equal(pasaFiltroCotizacion({ cotizaciones: 3, cotizacionesIncluidas: 1 }, ''), true);
});
prueba('«Sin cotización» solo deja los que tienen cero', () => {
  assert.equal(pasaFiltroCotizacion({ cotizaciones: 0, cotizacionesIncluidas: 0 }, 'sin'), true);
  assert.equal(pasaFiltroCotizacion({ cotizaciones: 1, cotizacionesIncluidas: 0 }, 'sin'), false);
});
prueba('«Ninguna incluida» deja los que tienen cotización pero ninguna incluida', () => {
  assert.equal(pasaFiltroCotizacion({ cotizaciones: 2, cotizacionesIncluidas: 0 }, 'ninguna_incluida'), true);
  assert.equal(pasaFiltroCotizacion({ cotizaciones: 2, cotizacionesIncluidas: 1 }, 'ninguna_incluida'), false);
  assert.equal(pasaFiltroCotizacion({ cotizaciones: 0, cotizacionesIncluidas: 0 }, 'ninguna_incluida'), false, 'sin ninguna cotización es el otro filtro');
});
prueba('si el servidor no mandó los conteos, el filtro no excluye nada', () => {
  assert.equal(pasaFiltroCotizacion({}, 'sin'), true);
  assert.equal(pasaFiltroCotizacion({}, 'ninguna_incluida'), true);
});
prueba('las opciones del filtro dicen lo que hacen', () => {
  assert.deepEqual(OPCIONES_FILTRO_COTIZACION.map(o => o.texto), ['Sin cotización', 'Ninguna incluida']);
});
console.log(`${ok}/5 pruebas pasan`);
