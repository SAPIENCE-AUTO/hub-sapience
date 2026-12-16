// Tipos de word.mjs (el módulo de la skill es JavaScript puro para que sirva igual desde Claude Code).
export function armarCuerpo(guia: unknown): string;
export function construirWord(opciones: { guia: unknown; plantilla: Uint8Array | ArrayBuffer; JSZip: { loadAsync(datos: unknown): Promise<any> } }): Promise<Uint8Array>;
/** El .docx a partir de un cuerpo (XML de word/document.xml) ya armado con los helpers de abajo. */
export function construirWordDesdeCuerpo(opciones: { cuerpo: string; plantilla: Uint8Array | ArrayBuffer; JSZip: { loadAsync(datos: unknown): Promise<any> } }): Promise<Uint8Array>;
export function nombreWord(proyecto?: string): string;

// Los helpers del cuerpo: un run, un párrafo, **negritas**, una celda y las propiedades de una tabla; W es el ancho útil (twips).
export interface OpcionesRun { b?: boolean; i?: boolean; semi?: boolean; sz?: number; color?: string; u?: boolean }
export interface OpcionesParrafo { list?: 0 | 1; keepNext?: boolean; pageBreakBefore?: boolean; before?: number; after?: number; center?: boolean }
export function r(text: unknown, o?: OpcionesRun): string;
export function p(runs: string | string[], o?: OpcionesParrafo): string;
export function rich(text: unknown, base?: OpcionesRun): string;
export function tc(content: string, w: number, o?: { fill?: string; v?: 'top' | 'center' | 'bottom' }): string;
export function tblPr(w: number): string;
export function empty(): string;
export const W: number;
