// Lo que la pantalla recibe de los endpoints de nómina (ver src/serverUtils/nomina/esquemas.ts).
import type { ConceptoNomina } from '@/lib/nomina/cfdi';

export interface ReciboNomina {
  id: string;
  fechaPago: string;
  periodoInicio: string;
  periodoFin: string;
  diasPagados: number | null;
  tipoNomina: string;
  empresa: string;
  totalPercepciones: number;
  totalDeducciones: number;
  totalOtrosPagos: number;
  neto: number;
  moneda: string;
  percepciones: ConceptoNomina[];
  deducciones: ConceptoNomina[];
  otrosPagos: ConceptoNomina[];
  tienePdf: boolean;
  tieneXml: boolean;
}
export interface ReciboDelEquipo extends ReciboNomina { rfc: string; personaId: string | null; persona: string | null; nombreRecibo: string }
export interface NominaEquipo {
  sinTablas: boolean;
  anio: number;
  anios: number[];
  porConfirmar: { rfc: string; nombre: string; recibos: number; sugeridoId: string | null }[];
  recibos: ReciboDelEquipo[];
  usuarios: { id: string; nombre: string }[];
}
export interface ResultadoSubida { nombre: string; estado: 'nuevo' | 'ya estaba' | 'pdf agregado' | 'problema'; mensaje?: string; persona?: string | null }
