// Un icono por tipo de paso, compartido por el editor, las tarjetas del plan y las entregas.
import { AlignLeft, ArrowDownUp, Camera, Gauge, ListChecks, Mic, Video, type LucideIcon } from 'lucide-react';
import type { TipoPaso } from '@/lib/prework/tipos';

export const ICONO_PASO: Record<TipoPaso, LucideIcon> = {
  foto: Camera,
  voz: Mic,
  video: Video,
  texto: AlignLeft,
  escala: Gauge,
  opciones: ListChecks,
  ordenar: ArrowDownUp,
};

/** Colores del Hub (src/lib/toolColors.tsx) para los estados de una misión: borrador gris, publicada verde, archivada neutro. */
export const COLOR_ESTADO_MISION: Record<string, string> = { borrador: '#8b93a1', publicada: '#257E55', archivada: '#5B687B' };
export const COLOR_ESTADO_ENTREGA: Record<string, string> = { pendiente: '#8b93a1', entregada: '#1795D3', revisada: '#257E55' };
