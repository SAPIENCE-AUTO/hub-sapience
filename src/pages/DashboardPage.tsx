import { useState, useEffect } from 'react';
import { useAuth } from 'zite-auth-sdk';
import {
  getRecruitmentDashboard, GetRecruitmentDashboardOutputType,
  getInvoiceWidgetData, GetInvoiceWidgetDataOutputType,
} from 'zite-endpoints-sdk';
import { useProject } from '../context/ProjectContext';
import RecruitmentDashboard from '../components/dashboard/RecruitmentDashboard';
import InicioProyectos, { PestanasDelInicio, useVistaDelInicio } from '../components/inicio/InicioProyectos';
import MiAgenda from '../components/inicio/MiAgenda';

type RecruitData = GetRecruitmentDashboardOutputType;
type InvoiceData = GetInvoiceWidgetDataOutputType;

// /dashboard es el home del Hub. Desde el 23 dic 2026 (docs/inicio.md) son las tarjetas de los proyectos en curso de cada
// persona (InicioProyectos); el tablero de cajas que había antes (tareas, eventos, facturas, «Personalizar») se quitó porque
// casi nadie se quedaba en él. Reclutamiento conserva su Dashboard propio, igual que antes.

function DashboardDeReclutamiento() {
  const { user } = useAuth();
  const [recruitData, setRecruitData] = useState<RecruitData | null>(null);
  const [invoiceData, setInvoiceData] = useState<InvoiceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [invoiceLoading, setInvoiceLoading] = useState(false);

  useEffect(() => {
    if (!user?.id) return;
    setLoading(true);
    getRecruitmentDashboard({}).then(setRecruitData).catch(console.error).finally(() => setLoading(false));
  }, [user?.id]);

  // Facturas recibidas, solo si la persona tiene esa caja (o todas). Con un pequeño margen para no arrancar a la vez.
  useEffect(() => {
    if (!user?.id) return;
    const widgets = user.dashboardWidgets ?? [];
    if (widgets.length > 0 && !widgets.includes('Facturas recibidas')) return;
    setInvoiceLoading(true);
    const timer = setTimeout(() => {
      getInvoiceWidgetData({}).then(setInvoiceData).catch(console.error).finally(() => setInvoiceLoading(false));
    }, 800);
    return () => clearTimeout(timer);
  }, [user?.id]);

  // Reclutamiento también tiene «Mi agenda» (sus juntas de Outlook con lo del Notetaker y sus sesiones del Hub), en una pestaña junto a su Dashboard.
  const [vista, cambiarVista] = useVistaDelInicio();
  const pestanas = <PestanasDelInicio vista={vista} alCambiar={cambiarVista} primera="Dashboard" />;
  if (vista === 'agenda') {
    return (
      <div className="mx-auto w-full max-w-6xl space-y-5 p-4 sm:p-6">
        {pestanas}
        <MiAgenda />
      </div>
    );
  }

  return (
    <>
    <div className="px-6 pt-6">{pestanas}</div>
    <RecruitmentDashboard
      user={{
        email: user?.email,
        firstName: user?.firstName,
        role: user?.role,
        departamento: user?.departamento,
        dashboardWidgets: user?.dashboardWidgets,
        widgetLayout: (user as any)?.widgetLayout,
      }}
      data={recruitData}
      loading={loading}
      invoiceData={invoiceData}
      invoiceLoading={invoiceLoading}
    />
    </>
  );
}

export default function DashboardPage() {
  const { user, isLoading } = useAuth();
  const { setSelectedProject } = useProject();

  useEffect(() => { setSelectedProject(null); }, []);

  if (isLoading || !user) return null;
  if (user.departamento === 'Reclutamiento') return <DashboardDeReclutamiento />;
  return <InicioProyectos />;
}
