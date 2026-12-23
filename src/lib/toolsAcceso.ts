// Quién tiene todo Tools en un proyecto (Ejes y Prework incluidos). Vivía dentro de ProjectHubPage.tsx; salió aquí para que la
// columna «Prework» de Reclutamiento (22-dic-2026) muestre «Abrir en Prework» solo a quien de verdad puede abrirlo.
// Acceso limitado mientras Tools solo tenía el módulo Swipe recién lanzado, «de momento» (Sergio, 2026-08-20): se espera abrir
// a más gente conforme se sumen más herramientas.
export const TOOLS_ALLOWED_EMAILS = ['sergio@sapience.com.mx', 'luis@sapience.com.mx'];

export const tieneTodoTools = (email?: string | null): boolean => !!email && TOOLS_ALLOWED_EMAILS.includes(email);
