// Lo que la pantalla de órdenes por pasos recibe de getOdcPasos (src/serverUtils/compras/lista.ts, odcSchema).
import type { ClavePaso, MontoMoneda, ResumenPaso, TeToca } from '../../lib/compras/pasos';

export interface OdcFila {
  id: string;
  poNumber: string;
  projectCode?: string;
  supplierName?: string;
  issueDate?: string;
  totalAmount?: number;
  status?: string;
  enrichedStatus?: string;
  invoiceStatus?: string;
  paymentStatus?: string;
  notes?: string;
  category?: string;
  paymentTerms?: string;
  currency?: string;
  createdBy?: string;
  createdByName?: string;
  approvedBy?: string;
  serviceDescription?: string;
  billingEntity?: string;
  pdfUrl?: string;
  hasPdf?: boolean;
  supplierInDb?: boolean;
  emailSentAt?: string;
  emailSentTo?: string;
  orderType?: string;
  readOnly?: boolean;
  rejectionReason?: string;
  origen?: string;
  paraEquipo?: string;
  aprobacion?: { puedo: boolean; motivo?: string; aprueban: string[] };
  paso: ClavePaso;
  createdAt?: string;
  enviadaAprobacionAt?: string;
  aprobadaAt?: string;
  facturaAt?: string;
  pagoProgramadoPara?: string;
  pagadaAt?: string;
}

export interface ResumenOdc {
  pasos: ResumenPaso[];
  teToca: TeToca;
  /** Cuántas hay en la papelera para esta persona (E8). */
  papelera?: number;
}

/** Una ODC en la papelera (getOdcPapelera). */
export interface OdcEnPapelera {
  id: string;
  poId: string;
  poNumber: string;
  supplierName?: string;
  projectCode?: string;
  category?: string;
  serviceDescription?: string;
  totalAmount?: number;
  currency?: string;
  status?: string;
  borradaPor: string;
  borradaPorNombre?: string;
  borradaEn: string;
}

export interface ListaOdc {
  pos: OdcFila[];
  total: number;
  montos: MontoMoneda[];
  hayMas: boolean;
  grupos?: { proyecto: string; cantidad: number; montos: MontoMoneda[] }[];
}

export interface OpcionesFiltros {
  proyectos: string[];
  proveedores: string[];
  rubros: string[];
}

/** El color de cada rubro: los mismos de la lista de antes. */
export const COLOR_RUBRO: Record<string, string> = {
  'Reclutamiento e Incentivos': 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950 dark:text-blue-300 dark:border-blue-900',
  'Logística': 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950 dark:text-orange-300 dark:border-orange-900',
  'Moderaciones': 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950 dark:text-purple-300 dark:border-purple-900',
  'Management': 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-900',
  'Otros': 'bg-muted text-muted-foreground border-border',
};

/** «Reclutamiento e Incentivos» se ve largo en una tarjeta: «Reclutamiento». */
export const rubroCorto = (r?: string) => (r === 'Reclutamiento e Incentivos' ? 'Reclutamiento' : r ?? '');
