import { Outlet, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Toaster } from '@/components/ui/sonner';
import { toast } from 'sonner';
import { useState, useEffect, useRef } from 'react';
import { uploadFile } from 'zite-file-upload-sdk';
import {
  LayoutDashboard, Briefcase, ReceiptText,
  FolderKanban, ChevronDown, ChevronRight, Search,
  Plus, X, TrendingUp, Building2, DollarSign, LayoutGrid,
  FileText, ShoppingCart, Truck, FileSpreadsheet,
  CreditCard, BarChart3, PieChart, LogOut, MessageSquare, PanelLeftClose, PanelLeftOpen, Settings, Upload, Menu, ListTodo, Sparkles, Video, Target, HandCoins, Users, Layers,
} from 'lucide-react';
import { SharpliIcon } from './SharpliIcon';
// Íconos de dos tonos (Phosphor, ya viene en react-icons) para el menú: uno distinto para cada página y un color por bloque, para ubicar
// cada bloque sin leer (Sergio, 24-dic-2026: «los íconos de cada bloque del hub algunos se repiten... podrían ser más lindos»).
import {
  PiHouseDuotone, PiChatsCircleDuotone, PiUserCircleDuotone, PiListChecksDuotone, PiGaugeDuotone, PiTargetDuotone,
  PiHandshakeDuotone, PiBriefcaseDuotone, PiChartBarDuotone, PiPresentationChartDuotone, PiCalculatorDuotone, PiAddressBookDuotone,
  PiColumnsDuotone, PiSparkleDuotone, PiCompassDuotone, PiKanbanDuotone, PiUserFocusDuotone, PiMicrophoneDuotone,
  PiBuildingsDuotone, PiShoppingCartDuotone, PiTruckDuotone, PiCreditCardDuotone, PiHandCoinsDuotone, PiBankDuotone,
  PiInvoiceDuotone, PiCoinsDuotone, PiReceiptDuotone, PiWalletDuotone, PiChartPieSliceDuotone, PiChartLineUpDuotone,
  PiSquaresFourDuotone, PiTableDuotone, PiGearSixDuotone, PiCloudArrowUpDuotone, PiPiggyBankDuotone, PiUsersFourDuotone,
} from 'react-icons/pi';
import hubMark from '../assets/hub-mark.svg';
import { useProject } from '../context/ProjectContext';
import { useAuth } from 'zite-auth-sdk';
import { getProjects, getUnreadCounts, getChatConversations, permanentlyDelete, getPoNotifications, getAppSettings, uploadProfilePhoto, GetProjectsOutputType } from 'zite-endpoints-sdk';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { isPageVisible, ROUTE_TO_PAGE_KEY } from '../lib/pageVisibility';
import { TABLERO_EMAILS } from '../lib/tablero/acceso';
import { COBRANZA_TAMBIEN_PARA } from '../lib/cobranza/acceso';
import { VEN_MIS_PAGOS, VEN_PAGOS_EQUIPO } from '@/lib/cuentas/reglas';
import { BUSCADOR_SOLO_PARA } from '../lib/busqueda/acceso';
import { useActivityTracker } from '../hooks/useActivityTracker';
import PendingSavesBar from './PendingSavesBar';
import AvatarCropEditor from './AvatarCropEditor';
import { useRealtimeUserNotifications, ConversationCreatedPayload, ConversationDeletedPayload, ConversationRenamedPayload, ConversationMembersUpdatedPayload } from '../hooks/useRealtimeUserNotifications';
import {
  playChatDing, showChatBrowserNotification, shouldPlayDing, unlockAudio, ventanaALaVista,
  registrarMensajeMientrasFuera, mensajesMientrasFuera, limpiarMensajesMientrasFuera,
} from '../lib/chatNotifications';
import { esCanalDeConversacion, procesarAvisoDeChat } from '../lib/chatAvisos';
import ChatPage from '../pages/ChatPage';
import { useConsulta, CONSULTA_DE_LADO } from '../hooks/usePantallaCompacta';

// ── Avatar gradient helpers ───────────────────────────────────────────────────
const LAYOUT_AVATAR_GRADIENTS: [string, string][] = [
  ['hsl(220,85%,55%)', 'hsl(250,80%,65%)'],
  ['hsl(260,75%,60%)', 'hsl(290,70%,65%)'],
  ['hsl(340,80%,55%)', 'hsl(10,85%,60%)'],
  ['hsl(15,90%,55%)',  'hsl(35,90%,55%)'],
  ['hsl(160,70%,38%)', 'hsl(190,75%,45%)'],
  ['hsl(185,80%,40%)', 'hsl(215,80%,55%)'],
  ['hsl(40,90%,48%)',  'hsl(20,90%,55%)'],
  ['hsl(280,75%,58%)', 'hsl(320,75%,60%)'],
  ['hsl(320,75%,55%)', 'hsl(350,80%,60%)'],
  ['hsl(100,60%,38%)', 'hsl(145,65%,42%)'],
  ['hsl(195,85%,42%)', 'hsl(225,80%,58%)'],
  ['hsl(25,85%,50%)',  'hsl(50,90%,48%)'],
  ['hsl(350,80%,52%)', 'hsl(280,75%,60%)'],
  ['hsl(150,65%,36%)', 'hsl(175,75%,42%)'],
];

function layoutHashStr(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function layoutAvatarGradient(email?: string): React.CSSProperties {
  const key = email ?? '?';
  const [from, to] = LAYOUT_AVATAR_GRADIENTS[layoutHashStr(key) % LAYOUT_AVATAR_GRADIENTS.length];
  return { background: `linear-gradient(135deg, ${from}, ${to})` };
}

type Project = GetProjectsOutputType['projects'][0];
type LucideIcon = React.ComponentType<{ className?: string; style?: React.CSSProperties }>;

/** Oro del Hub para Inicio y Chat, arriba del menú. */
export const COLOR_INICIO = '#E3B23C';

export interface NavItem {
  to: string;
  icon: LucideIcon;
  label: string;
  roles?: string[];
  // Aparte de roles: para permisos que viven en purchaseLevel en vez de role
  // (p.ej. 'Finanzas' — ver canSeeItem, mismo criterio que ya usa
  // approveExpense.ts). Se evalúa en OR contra roles, no en vez de.
  purchaseLevels?: string[];
  // Para algo que es de una persona específica, no de un rol/nivel (p.ej.
  // Mis Pendientes, restringido a Sergio a petición suya — sep 2026). Se
  // evalúa en OR contra roles/purchaseLevels, mismo criterio.
  emails?: string[];
}

export interface NavSection {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Color del bloque (íconos y título): `color` sobre el menú oscuro; `colorEnClaro`, más fuerte, sobre fondo blanco (menú del celular). */
  color: string;
  colorEnClaro: string;
  roles: string[];
  items: NavItem[];
}

const ALL_ROLES = ['Owner', 'Socio', 'Head', 'Líder', 'Coordinador', 'Analista'];

export const NAV_SECTIONS: NavSection[] = [
  {
    id: 'personal',
    label: 'Personal',
    icon: PiUserCircleDuotone,
    color: '#B9C6D8',
    colorEnClaro: '#5B6B80',
    roles: ALL_ROLES,
    items: [
      { to: '/mis-pendientes', icon: PiListChecksDuotone, label: 'Mis Pendientes', emails: ['sergio@sapience.com.mx'] },
      { to: '/mis-pagos', icon: PiPiggyBankDuotone, label: 'Mis pagos', emails: VEN_MIS_PAGOS },
    ],
  },
  {
    id: 'indicadores',
    label: 'Indicadores',
    icon: PiGaugeDuotone,
    color: '#F2A65A',
    colorEnClaro: '#C2620E',
    roles: ALL_ROLES,
    items: [
      // Solo Sergio (oct 2026): metas e indicadores de cada área; hoy solo Reclutamiento. El candado real está en el servidor.
      { to: '/indicadores', icon: PiTargetDuotone, label: 'Metas por área', emails: ['sergio@sapience.com.mx'] },
    ],
  },
  {
    id: 'comercial',
    label: 'Comercial',
    icon: PiHandshakeDuotone,
    color: '#E3B23C',
    colorEnClaro: '#A67A06',
    roles: ALL_ROLES,
    items: [
      { to: '/comercial/crm',          icon: PiBriefcaseDuotone, label: 'CRM / Deals' },
      { to: '/comercial/dashboard',    icon: PiChartBarDuotone, label: 'Dashboard comercial' },
      { to: '/comercial/tablero',      icon: PiPresentationChartDuotone, label: 'Tablero comercial', emails: TABLERO_EMAILS },
      { to: '/comercial/cotizaciones', icon: PiCalculatorDuotone, label: 'Cotizaciones' },
      // Razones sociales, condiciones de cobro y contactos de cada cliente; Cobranza lee de aquí. Mismo criterio de acceso que Cobranza (el candado real está en el servidor).
      { to: '/comercial/clientes',     icon: PiAddressBookDuotone, label: 'Clientes', roles: ['Owner'], purchaseLevels: ['Finanzas'], emails: [...COBRANZA_TAMBIEN_PARA] },
      // Pilares (unidades de negocio): cada deal repartido entre Cualitativo, Cuantitativo, Digital… para ver la rentabilidad de cada uno. Solo Owner o Socio (el candado real está en el servidor).
      { to: '/comercial/pilares',      icon: PiColumnsDuotone, label: 'Pilares', roles: ['Owner', 'Socio'] },
      { to: '/comercial/analisis-ia',  icon: PiSparkleDuotone, label: 'Análisis IA', roles: ['Owner'] },
    ],
  },
  {
    id: 'operacion',
    label: 'Operación',
    icon: PiCompassDuotone,
    color: '#5CC8BA',
    colorEnClaro: '#11867A',
    roles: ALL_ROLES,
    items: [
      { to: '/operacion/proyectos', icon: PiKanbanDuotone, label: 'Proyectos' },
      // Reservorio del equipo de reclutamiento: dónde se ha preguntado por una marca o tema y qué contestó la gente. Por ahora solo Sergio; se abre a todos con BUSCADOR_SOLO_PARA = null (lib/busqueda/acceso.ts).
      { to: '/operacion/buscar-gente', icon: PiUserFocusDuotone, label: 'Buscar gente', ...(BUSCADOR_SOLO_PARA ? { emails: BUSCADOR_SOLO_PARA } : {}) },
      { to: '/notetaker', icon: PiMicrophoneDuotone, label: 'Notetaker' },
      { to: '/sharpli', icon: SharpliIcon, label: 'Sharpli' },
    ],
  },
  {
    id: 'admin',
    label: 'Administración',
    icon: PiBuildingsDuotone,
    color: '#9DB2F5',
    colorEnClaro: '#3D5BC9',
    roles: ALL_ROLES,
    items: [
      { to: '/admin/ordenes',     icon: PiShoppingCartDuotone, label: 'Órdenes de compra' },
      { to: '/admin/proveedores', icon: PiTruckDuotone, label: 'Proveedores' },
      { to: '/admin/pagos',       icon: PiCreditCardDuotone, label: 'Pagos a proveedores' },
      { to: '/admin/pagos-management', icon: PiHandCoinsDuotone, label: 'Pagos de management', emails: ['sergio@sapience.com.mx'] },
      { to: '/admin/pagos-equipo', icon: PiUsersFourDuotone, label: 'Pagos del equipo', emails: VEN_PAGOS_EQUIPO },
      { to: '/admin/facturas-proveedores', icon: PiInvoiceDuotone, label: 'Facturas de proveedores' },
      { to: '/admin/cobranza',    icon: PiCoinsDuotone, label: 'Cobranza', roles: ['Owner'], purchaseLevels: ['Finanzas'], emails: [...COBRANZA_TAMBIEN_PARA] },
      { to: '/admin/gastos',      icon: PiReceiptDuotone, label: 'Comprobación de gastos' },
    ],
  },
  {
    id: 'finanzas',
    label: 'Finanzas',
    icon: PiWalletDuotone,
    color: '#6FD39A',
    colorEnClaro: '#1E8E55',
    roles: ALL_ROLES,
    items: [
      { to: '/finanzas/costos',    icon: PiChartPieSliceDuotone, label: 'Costos por proyecto' },
      { to: '/finanzas/dashboard', icon: PiChartLineUpDuotone, label: 'Dashboard financiero' },
    ],
  },
  {
    id: 'otros',
    label: 'Otros',
    icon: PiSquaresFourDuotone,
    color: '#B9C6D8',
    colorEnClaro: '#5B6B80',
    roles: ALL_ROLES,
    items: [
      { to: '/tableros', icon: PiTableDuotone, label: 'Tableros flexibles' },
    ],
  },
];

/** El bloque de cada página del menú (para pintar su ícono en el menú cerrado, donde no se ven los bloques). */
const COLOR_DE_RUTA = new Map(NAV_SECTIONS.flatMap(s => s.items.map(i => [i.to, s] as const)));

// ── Chat badge helpers ────────────────────────────────────────────────────────
// DM conversations have UUID-format IDs (not project codes like "BRIDGE")
const isDmChannel = esCanalDeConversacion;

// Returns true if any channel with unread messages is a mention or DM
const computeHasMentionOrDM = (): boolean => {
  try {
    const counts: Record<string, number> = JSON.parse(localStorage.getItem('chat-unread-counts') ?? '{}');
    const mentions = new Set<string>(JSON.parse(localStorage.getItem('chat-mention-channels') ?? '[]'));
    return Object.entries(counts).some(([ch, n]) => n > 0 && (mentions.has(ch) || isDmChannel(ch)));
  } catch { return false; }
};

const statusDot: Record<string, string> = {
  'En curso':   'bg-emerald-400',
  'Prospecto':  'bg-amber-400',
  'Finalizado': 'bg-slate-400',
  'Cancelado':  'bg-rose-400',
};

export type UserWithAccess = {
  role?: string;
  accessComercial?: string;
  accessOperacion?: string;
  accessAdmin?: string;
  accessFinanzas?: string;
  accessOtros?: string;
  visiblePages?: string[];
  [key: string]: unknown;
};

export function isAdmin(user?: UserWithAccess) {
  if (!user) return false;
  return user.role === 'Owner' || user.role === 'Socio' ||
    user.accessComercial === 'Administrar' ||
    user.accessOperacion === 'Administrar' ||
    user.accessAdmin === 'Administrar' ||
    user.accessFinanzas === 'Administrar' ||
    user.accessOtros === 'Administrar';
}

const SECTION_ACCESS_FIELD: Record<string, keyof UserWithAccess> = {
  comercial: 'accessComercial',
  operacion: 'accessOperacion',
  admin:     'accessAdmin',
  finanzas:  'accessFinanzas',
  otros:     'accessOtros',
};

export function canSeeSection(section: NavSection, user?: UserWithAccess) {
  if (!user) return true;
  if (user.role === 'Owner' || user.role === 'Socio') return true;
  const field = SECTION_ACCESS_FIELD[section.id];
  if (!field) return true;
  const val = user[field] as string | undefined;
  return !!val && val !== 'Sin acceso';
}

export function canSeeItem(item: NavItem, user?: UserWithAccess) {
  if (!item.roles && !item.purchaseLevels && !item.emails) return true;
  if (item.roles?.includes('__admin__')) return isAdmin(user);
  if (item.roles?.includes('__settings__')) {
    if (!user) return false;
    return user.role === 'Owner' || user.role === 'Socio' ||
      (user as { purchaseLevel?: string }).purchaseLevel === 'Socios' ||
      (user as { purchaseLevel?: string }).purchaseLevel === 'Finanzas';
  }
  if (!user) return false;
  // Lista de roles real (no un símbolo mágico) — ítem restringido a esos
  // roles exactos, ej. roles: ['Owner'] para algo de un solo dueño.
  const roleOk = item.roles ? item.roles.includes(user.role ?? '') : false;
  // purchaseLevels: para permisos que no viven en role (p.ej. 'Finanzas' —
  // Cobranza es Owner O Finanzas, no algo expresable solo con roles).
  const levelOk = item.purchaseLevels
    ? item.purchaseLevels.includes((user as { purchaseLevel?: string }).purchaseLevel ?? '')
    : false;
  // emails: restringido a personas específicas, no a un rol/nivel.
  const emailOk = item.emails
    ? item.emails.includes((user as { email?: string }).email ?? '')
    : false;
  return roleOk || levelOk || emailOk;
}

function getSectionForPath(path: string): string | null {
  if (path.startsWith('/operacion/')) return 'operacion';
  if (path.startsWith('/configuracion')) return null;
  for (const section of NAV_SECTIONS) {
    if (section.items.some(item => path.startsWith(item.to))) return section.id;
  }
  return null;
}

// ── Sidebar nav section component ────────────────────────────────────────────
function SidebarSection({
  section, isOpen, onToggle, user, badges, userPages, defaultPages,
}: {
  section: NavSection;
  isOpen: boolean;
  onToggle: () => void;
  user?: UserWithAccess;
  badges?: Record<string, number>;
  userPages: string[];
  defaultPages: string[];
}) {
  const visibleItems = section.items.filter(
    item => canSeeItem(item, user) && isPageVisible(item.to, userPages, defaultPages)
  );
  if (visibleItems.length === 0) return null;
  const Icon = section.icon;

  const sectionBadgeCount = badges
    ? visibleItems.reduce((sum, item) => sum + (badges[item.to] ?? 0), 0)
    : 0;

  return (
    <div className="mb-0.5">
      <button
        onClick={onToggle}
        className="w-full flex items-center gap-2 px-3 py-1.5 rounded-md text-sidebar-foreground/50 hover:text-sidebar-foreground/80 transition-colors group"
      >
        <Icon className="w-4 h-4 flex-shrink-0" style={{ color: section.color }} />
        <span className="text-[10px] font-bold uppercase tracking-widest flex-1 text-left" style={{ color: section.color }}>
          {section.label}
        </span>
        {!isOpen && sectionBadgeCount > 0 && (
          <span className="min-w-[16px] h-[16px] rounded-full bg-destructive text-destructive-foreground text-[9px] font-bold flex items-center justify-center px-1">
            {sectionBadgeCount > 9 ? '9+' : sectionBadgeCount}
          </span>
        )}
        {isOpen
          ? <ChevronDown className="w-3 h-3 opacity-60" />
          : <ChevronRight className="w-3 h-3 opacity-60" />
        }
      </button>

      {isOpen && (
        <div className="mt-0.5 space-y-0.5">
          {visibleItems.map(item => {
            const ItemIcon = item.icon;
            const badgeCount = badges?.[item.to] ?? 0;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 pl-7 pr-3 py-1.5 rounded-lg text-sm transition-all duration-100 ${
                    isActive
                      ? 'bg-sidebar-primary text-sidebar-primary-foreground font-medium'
                      : 'text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    {/* El ícono lleva el color de su bloque; el de la página abierta queda blanco, como su texto. */}
                    <ItemIcon className="w-4 h-4 flex-shrink-0" style={isActive ? undefined : { color: section.color }} />
                    <span className="truncate flex-1">{item.label}</span>
                    {badgeCount > 0 && (
                      <span className="ml-auto min-w-[18px] h-[18px] rounded-full bg-destructive text-destructive-foreground text-[9px] font-bold flex items-center justify-center px-1">
                        {badgeCount > 9 ? '9+' : badgeCount}
                      </span>
                    )}
                  </>
                )}
              </NavLink>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Main Layout ───────────────────────────────────────────────────────────────
export default function Layout() {
  const { user, isLoading, loginWithRedirect, logout } = useAuth();
  const { selectedProject, setSelectedProject, projects, setProjects, projectsLoading: loadingProjects, setProjectsLoading } = useProject();
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [userPopoverOpen, setUserPopoverOpen] = useState(false);
  const [profilePopoverOpen, setProfilePopoverOpen] = useState(false);
  const [localPhotoUrl, setLocalPhotoUrl] = useState<string | undefined>(undefined);
  const [unreadTotal, setUnreadTotal] = useState(() => {
    try {
      const counts: Record<string, number> = JSON.parse(localStorage.getItem('chat-unread-counts') ?? '{}');
      return Object.values(counts).reduce((s, c) => s + c, 0);
    } catch { return 0; }
  });
  const [hasMentionOrDM, setHasMentionOrDM] = useState(() => computeHasMentionOrDM());
  const [poNotifIds, setPoNotifIds] = useState<string[]>([]);
  const [globalDefaultPages, setGlobalDefaultPages] = useState<string[]>([]);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [sidebarImgError, setSidebarImgError] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() =>
    window.matchMedia('(min-width: 768px)').matches
  );
  // Tracks whether we've already unlocked the Audio singleton with a user gesture
  const audioUnlockedRef = useRef(false);
  // Sync isDesktop with the viewport
  useEffect(() => {
    const mql = window.matchMedia('(min-width: 768px)');
    const handler = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mql.addEventListener('change', handler);
    return () => mql.removeEventListener('change', handler);
  }, []);

  // Reset img error when photo URL changes (must be before early return to obey Rules of Hooks)
  useEffect(() => { setSidebarImgError(false); }, [localPhotoUrl]);

  const handleAvatarSave = async (file: File) => {
    try {
      const { fileUrl } = await uploadFile({ data: file, filename: 'avatar.jpg', folder: 'avatars' });
      await uploadProfilePhoto({ photoUrl: fileUrl });
      setLocalPhotoUrl(fileUrl);
      setSidebarImgError(false);
      toast.success('Foto de perfil actualizada');
    } catch {
      toast.error('Error al subir la foto');
    }
  };

  const computePoCount = (ids: string[]) => {
    try {
      const seen: string[] = JSON.parse(localStorage.getItem('po-seen-ids') ?? '[]');
      const seenSet = new Set(seen);
      return ids.filter(id => !seenSet.has(id)).length;
    } catch { return 0; }
  };
  const poNotifCount = computePoCount(poNotifIds);
  const [collapsedGuardado, setCollapsed] = useState<boolean>(() => {
    try { return localStorage.getItem('sidebar-collapsed') === 'true'; } catch { return false; }
  });
  // Un celular de lado es ancho (sale el menú de la computadora) pero muy bajito: ahí el menú arranca cerrado para dejarle
  // la pantalla a la tabla. Se puede abrir con el mismo botón y no cambia lo que la persona dejó guardado en su computadora.
  const deLado = useConsulta(CONSULTA_DE_LADO);
  const [abiertoDeLado, setAbiertoDeLado] = useState(false);
  const collapsed = deLado ? !abiertoDeLado : collapsedGuardado;
  const location = useLocation();
  useActivityTracker(!!user);
  const navigate = useNavigate();

  const toggleCollapsed = () => {
    if (deLado) { setAbiertoDeLado(v => !v); return; }
    setCollapsed(prev => {
      const next = !prev;
      try { localStorage.setItem('sidebar-collapsed', String(next)); } catch {}
      return next;
    });
  };

  const initialOpen = getSectionForPath(location.pathname);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(
    initialOpen ? { [initialOpen]: true } : { operacion: true }
  );

  const toggleSection = (id: string) =>
    setOpenSections(prev => ({ ...prev, [id]: !prev[id] }));

  useEffect(() => {
    const active = getSectionForPath(location.pathname);
    if (active) setOpenSections(prev => ({ ...prev, [active]: true }));
  }, [location.pathname]);

  useEffect(() => {
    if (!user?.email) return;
    getAppSettings({})
      .then(d => { setGlobalDefaultPages(d.defaultVisiblePages); setSettingsLoaded(true); })
      .catch(() => setSettingsLoaded(true));
    // Stagger getProjects 1.5s after mount to avoid rate-limiting alongside page-level fetches
    const projectsTimer = setTimeout(() => {
      getProjects({}).then(data => {
        setProjects(data.projects);
        setProjectsLoading(false);
      }).catch(() => setProjectsLoading(false));
    }, 1500);
    const lastCleanup = localStorage.getItem('last-cleanup');
    const oneDayMs = 24 * 60 * 60 * 1000;
    if (!lastCleanup || Date.now() - Number(lastCleanup) > oneDayMs) {
      localStorage.setItem('last-cleanup', String(Date.now()));
      permanentlyDelete({}).catch(() => {/* silent */});
    }
    return () => clearTimeout(projectsTimer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.email]);

  // Track current path via ref so fetchUnread can read it without being in deps
  const pathnameRef = useRef(location.pathname);
  useEffect(() => { pathnameRef.current = location.pathname; }, [location.pathname]);

  useEffect(() => {
    if (!user?.email) return;
    const fetchUnread = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        // Fetch conversations alongside the existing projects list for a complete channel set.
        // Se incluyen TODOS los proyectos, no solo "En curso" — el chat de un
        // proyecto ya cerrado sigue necesitando badge/preview si alguien
        // vuelve a escribir ahí (ver commit que quitó el archivado por status).
        const convs = await getChatConversations({}).catch(() => ({ dms: [], groups: [] }));
        const channels = [
          'general',
          ...projects.map(p => p.projectCode).filter(Boolean) as string[],
          ...convs.dms.map((d: { id: string }) => d.id),
          ...convs.groups.map((g: { id: string }) => g.id),
        ];
        if (channels.length === 0) return;

        const lastRead: Record<string, string> = JSON.parse(localStorage.getItem('chat-last-read') ?? '{}');
        const mentionName = `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim();
        const result = await getUnreadCounts({ channels, lastReadTimestamps: lastRead, mentionName });

        // Zero out the channel the user is currently viewing
        const activeChannel = localStorage.getItem('chat-active-channel') ?? '';
        const nextCounts = { ...result.counts };
        if (activeChannel) nextCounts[activeChannel] = 0;

        const total = Object.values(nextCounts).reduce((s, c) => s + c, 0);
        setUnreadTotal(total);
        localStorage.setItem('chat-unread-counts', JSON.stringify(nextCounts));
        window.dispatchEvent(new CustomEvent('chat-unread-counts-updated', { detail: nextCounts }));

        // Store preview data so ChatPage can consume it (sidebar message previews)
        try {
          const prevMsgAt = JSON.parse(localStorage.getItem('chat-last-message-at') ?? '{}');
          const prevMsgPreview = JSON.parse(localStorage.getItem('chat-last-message-preview') ?? '{}');
          localStorage.setItem('chat-last-message-at', JSON.stringify({ ...prevMsgAt, ...result.lastMessageAt }));
          localStorage.setItem('chat-last-message-preview', JSON.stringify({ ...prevMsgPreview, ...result.lastMessagePreview }));
          window.dispatchEvent(new CustomEvent('chat-sidebar-data-updated', {
            detail: { lastMessageAt: result.lastMessageAt ?? {}, lastMessagePreview: result.lastMessagePreview ?? {} },
          }));
        } catch { /* silent */ }

        // Replace mention channels with the authoritative server result
        const mentionSet = new Set<string>(result.mentionChannels ?? []);
        if (activeChannel) mentionSet.delete(activeChannel);
        localStorage.setItem('chat-mention-channels', JSON.stringify([...mentionSet]));
        window.dispatchEvent(new CustomEvent('chat-mention-channels-updated', { detail: [...mentionSet] }));
        setHasMentionOrDM(computeHasMentionOrDM());
      } catch { /* silent */ }
    };
    fetchUnread();
    // Poll every 30 min — Ably handles real-time updates, polling is just a safety net
    const iv = setInterval(fetchUnread, 1800000);
    return () => { clearInterval(iv); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.email, projects.length]);

  useEffect(() => {
    if (!user) return;
    const fetchPoNotifs = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const result = await getPoNotifications({});
        setPoNotifIds(result.items.map(i => i.id));
      } catch { /* silent */ }
    };
    fetchPoNotifs();
    const iv = setInterval(fetchPoNotifs, 900000);
    const handleSeen = () => setPoNotifIds(prev => [...prev]);
    window.addEventListener('po-seen-updated', handleSeen);
    return () => {
      clearInterval(iv);
      window.removeEventListener('po-seen-updated', handleSeen);
    };
  }, [user]);

  // ── Page visibility (computed before early return so hooks stay consistent) ─
  const userVisiblePages = (user?.visiblePages as string[] | undefined) ?? [];
  const checkPageVisible = (route: string) => isPageVisible(route, userVisiblePages, globalDefaultPages);

  const allNavItems: NavItem[] = NAV_SECTIONS
    .filter(s => canSeeSection(s, user))
    .flatMap(s => s.items.filter(i => canSeeItem(i, user) && checkPageVisible(i.to)));

  const firstVisibleRoute =
    (user?.homePage && checkPageVisible(user.homePage)) ? user.homePage :
    checkPageVisible('/dashboard') ? '/dashboard' :
    checkPageVisible('/chat')      ? '/chat' :
    allNavItems[0]?.to             ?? '/dashboard';

  // ── Smart redirect — must be before early return (Rules of Hooks) ──────────
  useEffect(() => {
    if (!settingsLoaded || !user) return;

    const path = location.pathname;

    const isExempt =
      path === '/configuracion' ||
      path === '/sharpli' ||
      path === '/notetaker' ||
      path.startsWith('/admin/importar') ||
      path.startsWith('/shared/') ||
      path.startsWith('/portal/') ||
      /^\/operacion\/proyectos\/.+/.test(path);

    if (isExempt) return;

    if (path === '/') {
      navigate(firstVisibleRoute, { replace: true });
      return;
    }

    const pageKey = ROUTE_TO_PAGE_KEY[path];
    if (pageKey && !checkPageVisible(path)) {
      navigate(firstVisibleRoute, { replace: true });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, settingsLoaded, firstVisibleRoute, user]);

  // ── Chat active channel (written by ChatPage, read here for notification filtering) ──
  const [chatActiveChannel, setChatActiveChannel] = useState(() =>
    localStorage.getItem('chat-active-channel') ?? ''
  );
  useEffect(() => {
    // Clear any stale value from a previous session on mount
    localStorage.removeItem('chat-active-channel');
    const handler = () => setChatActiveChannel(localStorage.getItem('chat-active-channel') ?? '');
    window.addEventListener('chat-channel-changed', handler);
    return () => window.removeEventListener('chat-channel-changed', handler);
  }, []);

  const knownConvIdsRef = useRef<Set<string>>(new Set());

  // Clic en una notificación del escritorio: abre esa conversación o ese canal en el chat. ChatPage recoge el pedido de sessionStorage al montarse (si la persona
  // estaba en otra página) o del evento (si ya estaba en el chat).
  const abrirConversacionDelChat = (channel: string) => {
    try { sessionStorage.setItem('chat-open-request', JSON.stringify({ channel, at: Date.now() })); } catch { /* ignore */ }
    navigate('/chat');
    window.dispatchEvent(new CustomEvent('chat-open-request'));
  };

  // ── Global chat notifications: sound + browser notification + sidebar badge ──
  const { status: userNotifyStatus } = useRealtimeUserNotifications({
    userEmail: user?.email ?? '',
    activeChannel: chatActiveChannel,
    enabled: !!user?.email,
    onConversationCreated: (payload: ConversationCreatedPayload) => {
      if (knownConvIdsRef.current.has(payload.conversationId)) return;
      knownConvIdsRef.current.add(payload.conversationId);
      window.dispatchEvent(new CustomEvent('chat-conversation-created', { detail: payload }));
      console.log('[layout][conversation.created]', payload.conversationId, payload.conversationType);
    },
    onConversationDeleted: (payload: ConversationDeletedPayload) => {
      window.dispatchEvent(new CustomEvent('chat-conversation-deleted', { detail: payload }));
      console.log('[layout][conversation.deleted]', payload.conversationId);
    },
    onConversationRenamed: (payload: ConversationRenamedPayload) => {
      window.dispatchEvent(new CustomEvent('chat-conversation-renamed', { detail: payload }));
    },
    onConversationMembersUpdated: (payload: ConversationMembersUpdatedPayload) => {
      window.dispatchEvent(new CustomEvent('chat-conversation-members-updated', { detail: payload }));
    },
    onNewMessage: (payload) => {
      // Qué hacer con el mensaje (sonar, notificar, sumar a no leídos, contar en el título de la pestaña) lo decide lib/chatAvisos.ts; aquí solo se conecta con
      // la pantalla. Un fallo aquí no debe impedir que abajo se actualice el preview del mensaje.
      try {
        procesarAvisoDeChat(payload, {
          // ── Canal silenciado: no badge, no mención, no sonido, no notificación ──
          // (mismo criterio que Slack: el mensaje sigue llegando al abrir el canal,
          // el preview de abajo sí se actualiza — solo no interrumpe)
          silenciados: () => {
            try { return new Set<string>(JSON.parse(localStorage.getItem('chat-muted-channels') ?? '[]')); } catch { return new Set<string>(); }
          },
          sonidoActivo: () => localStorage.getItem('chat-sound-enabled') !== 'false',
          mirando: ventanaALaVista,
          primeraVez: shouldPlayDing,
          // ── Canal abierto: avisar a ChatPage para que traiga el mensaje ya (sin esperar al sondeo) ──
          avisarAChatPage: (p) => {
            window.dispatchEvent(new CustomEvent('chat-new-message-signal', {
              detail: { channel: p.channel, sentAt: p.sentAt },
            }));
          },
          // ── Canal que no está abierto: contador de no leídos, globito y menciones ──
          sumarNoLeido: (p) => {
            // Update unread counts in localStorage
            const stored: Record<string, number> = JSON.parse(localStorage.getItem('chat-unread-counts') ?? '{}');
            stored[p.channel] = (stored[p.channel] ?? 0) + 1;
            localStorage.setItem('chat-unread-counts', JSON.stringify(stored));
            // Update sidebar Chat badge immediately
            setUnreadTotal(Object.values(stored).reduce((s, c) => s + c, 0));
            // Update mention channels
            if (p.hasMention) {
              const mentions = new Set<string>(JSON.parse(localStorage.getItem('chat-mention-channels') ?? '[]'));
              mentions.add(p.channel);
              localStorage.setItem('chat-mention-channels', JSON.stringify([...mentions]));
            }
            // Urgent if mention or DM
            if (p.hasMention || isDmChannel(p.channel)) {
              setHasMentionOrDM(true);
            }
            // Notify ChatPage (if mounted) to update its internal sidebar badges
            window.dispatchEvent(new CustomEvent('chat-unread-updated', {
              detail: { channel: p.channel, hasMention: p.hasMention },
            }));
          },
          // Llegó en el canal abierto mientras la persona no miraba: cuenta solo para el título de la pestaña
          contarMientrasFuera: registrarMensajeMientrasFuera,
          // Sonido: para menciones y conversaciones, respetando la campana del chat
          sonar: playChatDing,
          // Notificación del escritorio: para menciones y conversaciones, aunque la campana esté apagada (entonces sale sin sonido); el clic abre esa conversación
          notificar: (p, opciones) => showChatBrowserNotification(p, {
            sonidoActivo: opciones.sonidoActivo,
            alAbrir: () => abrirConversacionDelChat(p.channel),
          }),
        });
      } catch (err) {
        console.warn('[layout][chat-aviso] no se pudo avisar del mensaje', (err as Error)?.message);
      }

      // Always update last message preview + timestamp (both cases need sidebar ordering)
      if (payload.contentPreview !== undefined || payload.sentAt) {
        try {
          if (payload.contentPreview !== undefined) {
            const prevPreview = JSON.parse(localStorage.getItem('chat-last-message-preview') ?? '{}');
            prevPreview[payload.channel] = {
              content: payload.contentPreview,
              senderName: payload.senderName ?? '',
            };
            localStorage.setItem('chat-last-message-preview', JSON.stringify(prevPreview));
          }
          if (payload.sentAt) {
            const prevAt = JSON.parse(localStorage.getItem('chat-last-message-at') ?? '{}');
            prevAt[payload.channel] = payload.sentAt;
            localStorage.setItem('chat-last-message-at', JSON.stringify(prevAt));
          }
          window.dispatchEvent(new CustomEvent('chat-sidebar-data-updated', {
            detail: {
              lastMessagePreview: payload.contentPreview !== undefined
                ? { [payload.channel]: { content: payload.contentPreview, senderName: payload.senderName ?? '' } }
                : {},
              lastMessageAt: payload.sentAt
                ? { [payload.channel]: payload.sentAt }
                : {},
            },
          }));
        } catch { /* silent */ }
      }
    },
  });

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('chat-user-notify-status-changed', { detail: { status: userNotifyStatus } }));
  }, [userNotifyStatus]);

  // Unlock audio on the first real user gesture (click/keydown/pointer/touch).
  // Must happen via an actual interaction — notification callbacks don't count for Chrome's autoplay policy.
  useEffect(() => {
    if (audioUnlockedRef.current) return;
    const unlock = () => {
      if (audioUnlockedRef.current) return;
      unlockAudio();
      audioUnlockedRef.current = true;
    };
    document.addEventListener('click',       unlock, { once: true, capture: true });
    document.addEventListener('keydown',     unlock, { once: true, capture: true });
    document.addEventListener('pointerdown', unlock, { once: true, capture: true });
    document.addEventListener('touchstart',  unlock, { once: true, capture: true, passive: true });
    return () => {
      document.removeEventListener('click',       unlock, { capture: true });
      document.removeEventListener('keydown',     unlock, { capture: true });
      document.removeEventListener('pointerdown', unlock, { capture: true });
      document.removeEventListener('touchstart',  unlock, { capture: true });
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // El permiso de notificaciones ya NO se pide aquí automáticamente al cargar
  // la app — Chrome/Firefox penalizan pedirlo sin gesto de usuario: si se
  // ignora un par de veces, el navegador lo auto-bloquea para siempre, en
  // silencio. Ahora se pide desde un botón real dentro de ChatPage.tsx
  // (banner "Activar notificaciones"), como debe ser.

  // ── Listen for immediate badge updates dispatched by ChatPage ─────────────
  useEffect(() => {
    const handleCountsUpdated = (e: Event) => {
      const counts = (e as CustomEvent<Record<string, number>>).detail ?? {};
      setUnreadTotal(Object.values(counts).reduce((s, c) => s + c, 0));
      // Recompute urgency after counts change (e.g. ChatPage cleared a channel)
      setHasMentionOrDM(computeHasMentionOrDM());
    };
    const handleMentionsUpdated = () => {
      setHasMentionOrDM(computeHasMentionOrDM());
    };
    window.addEventListener('chat-unread-counts-updated', handleCountsUpdated);
    window.addEventListener('chat-mention-channels-updated', handleMentionsUpdated);
    return () => {
      window.removeEventListener('chat-unread-counts-updated', handleCountsUpdated);
      window.removeEventListener('chat-mention-channels-updated', handleMentionsUpdated);
    };
  }, []);

  // ── Browser tab title indicator ────────────────────────────────────────────
  useEffect(() => {
    const BASE_TITLE = 'Sapience';
    const updateTitle = () => {
      try {
        const counts: Record<string, number> = JSON.parse(localStorage.getItem('chat-unread-counts') ?? '{}');
        const fuera = mensajesMientrasFuera(); // llegaron en el canal abierto mientras la ventana no estaba a la vista
        const total = Object.values(counts).reduce((s, c) => s + c, 0) + fuera.total;
        const mentions: string[] = JSON.parse(localStorage.getItem('chat-mention-channels') ?? '[]');
        const hasMentions = (Array.isArray(mentions) && mentions.length > 0) || fuera.conMencion;
        if (total > 0 && hasMentions) {
          document.title = `💬 (${total}) ${BASE_TITLE}`;
        } else if (total > 0) {
          document.title = `(${total}) ${BASE_TITLE}`;
        } else {
          document.title = BASE_TITLE;
        }
      } catch {
        document.title = BASE_TITLE;
      }
    };

    updateTitle();

    const handleCounts = () => updateTitle();
    const handleMentions = () => updateTitle();
    window.addEventListener('chat-unread-counts-updated', handleCounts);
    window.addEventListener('chat-mention-channels-updated', handleMentions);
    // Lo que llegó mientras la persona no miraba se borra del título en cuanto regresa a la ventana
    const handleAway = () => updateTitle();
    const alVolver = () => { if (ventanaALaVista()) limpiarMensajesMientrasFuera(); };
    window.addEventListener('chat-away-updated', handleAway);
    window.addEventListener('focus', alVolver);
    document.addEventListener('visibilitychange', alVolver);

    return () => {
      window.removeEventListener('chat-unread-counts-updated', handleCounts);
      window.removeEventListener('chat-mention-channels-updated', handleMentions);
      window.removeEventListener('chat-away-updated', handleAway);
      window.removeEventListener('focus', alVolver);
      document.removeEventListener('visibilitychange', alVolver);
      document.title = BASE_TITLE;
    };
  }, []);

  // ── Auth redirect ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!isLoading && !user) {
      loginWithRedirect({ redirectUrl: window.location.href });
    }
  }, [isLoading, user, loginWithRedirect]);

  if (isLoading || !user) {
    return (
      <div className="flex h-screen items-center justify-center bg-sidebar">
        <div className="flex flex-col items-center gap-4">
          <img
            src="https://images.fillout.com/orgid-631922/flowpublicid-qcnywdt1sa/widgetid-default/mFJtyswrdg3jzGEgbmrpR9/pasted-image-1774464420367.png"
            alt="Logo" className="h-7 w-auto opacity-80"
          />
          <p className="text-sidebar-foreground/60 text-xs">
            {isLoading ? 'Cargando...' : 'Redirigiendo al login...'}
          </p>
        </div>
      </div>
    );
  }

  const profilePhoto = localPhotoUrl ?? user?.profilePhoto ?? undefined;

  const filtered = projects
    .filter(p =>
      !search ||
      p.projectCode?.toLowerCase().includes(search.toLowerCase()) ||
      p.fullName?.toLowerCase().includes(search.toLowerCase())
    )
    .sort((a, b) => (a.projectCode ?? '').localeCompare(b.projectCode ?? ''));
  const currentProject = projects.find(p => p.projectCode === selectedProject);

  const getPageTitle = () => {
    const hubMatch = location.pathname.match(/^\/operacion\/proyectos\/(.+)$/);
    if (hubMatch) return `Hub del proyecto`;
    for (const section of NAV_SECTIONS) {
      const item = section.items.find(i => location.pathname.startsWith(i.to));
      if (item) return item.label;
    }
    if (location.pathname === '/dashboard') return 'Inicio';
    if (location.pathname === '/configuracion') return 'Configuración';
    return 'OpsHub';
  };

  return (
    <TooltipProvider delayDuration={0}>
      <div className="flex h-screen overflow-hidden">
        <Toaster richColors position="top-right" />

        {/* ── Sidebar ─────────────────────────────────────────── */}
        <aside
          className={`hidden md:flex flex-shrink-0 flex-col bg-sidebar text-sidebar-foreground border-r border-sidebar-border transition-all duration-200 overflow-hidden ${
            collapsed ? 'w-14' : 'w-64'
          }`}
        >
          {/* Logo / Toggle row */}
          <div className={`border-b border-sidebar-border flex items-center flex-shrink-0 ${collapsed ? 'justify-center px-0 py-4' : 'px-4 py-4 justify-between'}`}>
            {!collapsed && (
              <div className="flex items-start gap-2 min-w-0">
                <div className="flex flex-col items-center flex-shrink-0">
                  <img src={hubMark} alt="" className="h-6 w-6" />
                  <span className="text-[8px] font-bold text-sidebar-foreground/40 uppercase tracking-widest mt-0.5">Hub</span>
                </div>
                <div className="w-px h-7 bg-sidebar-border flex-shrink-0" />
                <img
                  src="https://images.fillout.com/orgid-631922/flowpublicid-qcnywdt1sa/widgetid-default/mFJtyswrdg3jzGEgbmrpR9/pasted-image-1774464420367.png"
                  alt="Logo" className="h-7 w-auto"
                />
              </div>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={toggleCollapsed}
                  className={`flex-shrink-0 rounded-md p-1 text-secondary hover:text-secondary/80 hover:bg-sidebar-accent transition-colors ${collapsed ? '' : 'ml-auto'}`}
                >
                  {collapsed
                    ? <PanelLeftOpen className="w-4 h-4" />
                    : <PanelLeftClose className="w-4 h-4" />
                  }
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">{collapsed ? 'Expandir menú' : 'Colapsar menú'}</TooltipContent>
            </Tooltip>
          </div>

          {/* Project Selector */}
          {!collapsed ? (
            <div className="px-3 py-3 border-b border-sidebar-border flex-shrink-0">
              <div className="text-[9px] font-bold text-sidebar-foreground/40 uppercase tracking-widest mb-1.5 px-1">
                Proyecto activo
              </div>
              <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger asChild>
                  <Button
                    variant="ghost"
                    className="w-full justify-between text-left h-auto py-2 px-2.5 bg-sidebar-accent hover:bg-sidebar-accent/80 text-sidebar-foreground border border-sidebar-border rounded-lg"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {currentProject ? (
                        <>
                          <div className={`w-2 h-2 rounded-full flex-shrink-0 ${statusDot[currentProject.status ?? ''] ?? 'bg-slate-400'}`} />
                          <div className="min-w-0">
                            <div className="font-semibold text-[11px] text-sidebar-primary-foreground truncate">
                              {currentProject.projectCode}
                            </div>
                            <div className="text-[10px] text-sidebar-foreground/50 truncate">
                              {currentProject.fullName}
                            </div>
                          </div>
                        </>
                      ) : (
                        <span className="text-sidebar-foreground/40 text-xs">Seleccionar proyecto...</span>
                      )}
                    </div>
                    <ChevronDown className="w-3 h-3 flex-shrink-0 text-sidebar-foreground/40" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-64 p-2" align="start">
                  <ProjectPopoverContent
                    search={search} setSearch={setSearch}
                    filtered={filtered} loadingProjects={loadingProjects}
                    selectedProject={selectedProject} setSelectedProject={setSelectedProject}
                    setOpen={setOpen} navigate={navigate} statusDot={statusDot}
                  />
                </PopoverContent>
              </Popover>
            </div>
          ) : (
            <div className="flex justify-center py-3 border-b border-sidebar-border flex-shrink-0">
              <Popover open={open} onOpenChange={setOpen}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <PopoverTrigger asChild>
                      <button className="w-8 h-8 rounded-lg bg-sidebar-accent border border-sidebar-border flex items-center justify-center hover:bg-sidebar-accent/80 transition-colors">
                        {currentProject ? (
                          <div className={`w-2.5 h-2.5 rounded-full ${statusDot[currentProject.status ?? ''] ?? 'bg-slate-400'}`} />
                        ) : (
                          <FolderKanban className="w-3.5 h-3.5 text-sidebar-foreground/50" />
                        )}
                      </button>
                    </PopoverTrigger>
                  </TooltipTrigger>
                  <TooltipContent side="right">
                    {currentProject ? `Proyecto: ${currentProject.projectCode}` : 'Seleccionar proyecto'}
                  </TooltipContent>
                </Tooltip>
                <PopoverContent className="w-64 p-2" side="right" align="start">
                  <ProjectPopoverContent
                    search={search} setSearch={setSearch}
                    filtered={filtered} loadingProjects={loadingProjects}
                    selectedProject={selectedProject} setSelectedProject={setSelectedProject}
                    setOpen={setOpen} navigate={navigate} statusDot={statusDot}
                  />
                </PopoverContent>
              </Popover>
            </div>
          )}

          {/* ── Expanded Nav ─────────────────────────────────── */}
          {!collapsed ? (
            <ScrollArea className="flex-1">
              <nav className="px-2 py-3 space-y-0.5">
                {checkPageVisible('/dashboard') && (
                  <NavLink
                    to="/dashboard"
                    className={({ isActive }) =>
                      `flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-all duration-100 ${
                        isActive
                          ? 'bg-sidebar-primary text-sidebar-primary-foreground font-medium'
                          : 'text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
                      }`
                    }
                  >
                    <PiHouseDuotone className="w-[18px] h-[18px] flex-shrink-0" style={{ color: COLOR_INICIO }} />
                    <span>Inicio</span>
                  </NavLink>
                )}

                {checkPageVisible('/chat') && (
                  <button
                    onClick={() => setChatOpen(true)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-all duration-100 ${
                      chatOpen
                        ? 'bg-sidebar-primary text-sidebar-primary-foreground font-medium'
                        : 'text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
                    }`}
                  >
                    <PiChatsCircleDuotone className="w-[18px] h-[18px] flex-shrink-0" style={{ color: COLOR_INICIO }} />
                    <span>Chat</span>
                    {unreadTotal > 0 && (
                      <span className={`ml-auto min-w-[18px] h-[18px] rounded-full text-[9px] font-bold flex items-center justify-center px-1 ${hasMentionOrDM ? 'bg-destructive text-destructive-foreground' : 'bg-muted-foreground/50 text-background'}`}>
                        {unreadTotal > 9 ? '9+' : unreadTotal}
                      </span>
                    )}
                  </button>
                )}

                <div className="border-t border-sidebar-border my-2" />

                {NAV_SECTIONS.filter(s => canSeeSection(s, user)).map(section => (
                  <SidebarSection
                    key={section.id}
                    section={section}
                    user={user}
                    isOpen={!!openSections[section.id]}
                    onToggle={() => toggleSection(section.id)}
                    badges={{ '/admin/ordenes': poNotifCount }}
                    userPages={userVisiblePages}
                    defaultPages={globalDefaultPages}
                  />
                ))}

                {canSeeItem({ to: '/configuracion', icon: Settings, label: 'Configuración', roles: ['__settings__'] }, user) && (
                  <>
                    <div className="border-t border-sidebar-border my-2" />
                    <NavLink
                      to="/configuracion"
                      className={({ isActive }) =>
                        `flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-all duration-100 ${
                          isActive
                            ? 'bg-sidebar-primary text-sidebar-primary-foreground font-medium'
                            : 'text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
                        }`
                      }
                    >
                      <PiGearSixDuotone className="w-[18px] h-[18px] flex-shrink-0" />
                      <span>Configuración</span>
                    </NavLink>
                  </>
                )}
                {(user.role === 'Owner' || user.role === 'Socio') && (
                  <NavLink
                    to="/admin/importar"
                    className={({ isActive }) =>
                      `flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-all duration-100 ${
                        isActive
                          ? 'bg-sidebar-primary text-sidebar-primary-foreground font-medium'
                          : 'text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
                      }`
                    }
                  >
                    <PiCloudArrowUpDuotone className="w-[18px] h-[18px] flex-shrink-0" />
                    <span>Importar datos</span>
                  </NavLink>
                )}
              </nav>
            </ScrollArea>
          ) : (
            /* ── Collapsed rail ──────────────────────────────── */
            <ScrollArea className="flex-1">
              <nav className="flex flex-col items-center py-3 gap-1">
                {checkPageVisible('/dashboard') && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <NavLink
                        to="/dashboard"
                        className={({ isActive }) =>
                          `w-9 h-9 rounded-lg flex items-center justify-center transition-colors ${
                            isActive
                              ? 'bg-sidebar-primary text-sidebar-primary-foreground'
                              : 'text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
                          }`
                        }
                      >
                        <PiHouseDuotone className="w-[18px] h-[18px]" style={{ color: COLOR_INICIO }} />
                      </NavLink>
                    </TooltipTrigger>
                    <TooltipContent side="right">Inicio</TooltipContent>
                  </Tooltip>
                )}

                {checkPageVisible('/chat') && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        onClick={() => setChatOpen(true)}
                        className={`w-9 h-9 rounded-lg flex items-center justify-center transition-colors relative ${
                          chatOpen
                            ? 'bg-sidebar-primary text-sidebar-primary-foreground'
                            : 'text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
                        }`}
                      >
                        <PiChatsCircleDuotone className="w-[18px] h-[18px]" style={{ color: COLOR_INICIO }} />
                        {unreadTotal > 0 && (
                          <span className={`absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] rounded-full text-[8px] font-bold flex items-center justify-center px-0.5 ${hasMentionOrDM ? 'bg-destructive text-destructive-foreground' : 'bg-muted-foreground/50 text-background'}`}>
                            {unreadTotal > 9 ? '9+' : unreadTotal}
                          </span>
                        )}
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="right">Chat</TooltipContent>
                  </Tooltip>
                )}

                <div className="w-6 border-t border-sidebar-border my-1" />

                {allNavItems.map(item => {
                  const Icon = item.icon;
                  const itemBadge = item.to === '/admin/ordenes' ? poNotifCount : 0;
                  return (
                    <Tooltip key={item.to}>
                      <TooltipTrigger asChild>
                        <NavLink
                          to={item.to}
                          className={({ isActive }) =>
                            `w-9 h-9 rounded-lg flex items-center justify-center transition-colors relative ${
                              isActive
                                ? 'bg-sidebar-primary text-sidebar-primary-foreground'
                                : 'text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
                            }`
                          }
                        >
                          {({ isActive }) => (
                            <>
                              <Icon className="w-[18px] h-[18px]" style={isActive ? undefined : { color: COLOR_DE_RUTA.get(item.to)?.color }} />
                              {itemBadge > 0 && (
                                <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] rounded-full bg-destructive text-destructive-foreground text-[8px] font-bold flex items-center justify-center px-0.5">
                                  {itemBadge > 9 ? '9+' : itemBadge}
                                </span>
                              )}
                            </>
                          )}
                        </NavLink>
                      </TooltipTrigger>
                      <TooltipContent side="right">{item.label}</TooltipContent>
                    </Tooltip>
                  );
                })}

                {canSeeItem({ to: '/configuracion', icon: Settings, label: 'Configuración', roles: ['__settings__'] }, user) && (
                  <>
                    <div className="w-6 border-t border-sidebar-border my-1" />
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <NavLink
                          to="/configuracion"
                          className={({ isActive }) =>
                            `w-9 h-9 rounded-lg flex items-center justify-center transition-colors ${
                              isActive
                                ? 'bg-sidebar-primary text-sidebar-primary-foreground'
                                : 'text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
                            }`
                          }
                        >
                          <PiGearSixDuotone className="w-[18px] h-[18px]" />
                        </NavLink>
                      </TooltipTrigger>
                      <TooltipContent side="right">Configuración</TooltipContent>
                    </Tooltip>
                  </>
                )}
                {(user.role === 'Owner' || user.role === 'Socio') && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <NavLink
                        to="/admin/importar"
                        className={({ isActive }) =>
                          `w-9 h-9 rounded-lg flex items-center justify-center transition-colors ${
                            isActive
                              ? 'bg-sidebar-primary text-sidebar-primary-foreground'
                              : 'text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
                          }`
                        }
                      >
                        <PiCloudArrowUpDuotone className="w-[18px] h-[18px]" />
                      </NavLink>
                    </TooltipTrigger>
                    <TooltipContent side="right">Importar datos</TooltipContent>
                  </Tooltip>
                )}
              </nav>
            </ScrollArea>
          )}

          {/* User section */}
          {!collapsed ? (
            <div className="px-3 py-3 border-t border-sidebar-border flex-shrink-0">
              <div className="flex items-center gap-2 px-1">
                <Popover open={profilePopoverOpen} onOpenChange={setProfilePopoverOpen}>
                  <PopoverTrigger asChild>
                    <button className="flex items-center gap-2 flex-1 min-w-0 text-left hover:opacity-80 transition-opacity">
                      {profilePhoto && !sidebarImgError ? (
                        <img src={profilePhoto} alt="avatar"
                          className="rounded-full object-cover flex-shrink-0 border border-sidebar-border"
                          style={{ width: 24, height: 24 }}
                          onError={() => setSidebarImgError(true)} />
                      ) : (
                        <div
                          className="rounded-full flex items-center justify-center text-[10px] font-bold flex-shrink-0"
                          style={{ width: 24, height: 24, color: '#fff', ...layoutAvatarGradient(user.email) }}
                        >
                          {user.firstName?.[0] ?? user.email?.[0]?.toUpperCase() ?? '?'}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-semibold text-sidebar-primary-foreground truncate">
                          {user.firstName ? `${user.firstName} ${user.lastName ?? ''}`.trim() : user.email}
                        </div>
                        <div className="text-[10px] text-sidebar-foreground/40 truncate">{user.role ?? 'Usuario'}</div>
                      </div>
                    </button>
                  </PopoverTrigger>
                  <PopoverContent side="top" align="start" className="w-64 p-4">
                    <ProfilePopoverContent
                      user={user} profilePhoto={profilePhoto}
                      onSave={handleAvatarSave}
                      onLogout={() => { setProfilePopoverOpen(false); logout({ returnTo: window.location.origin }); }}
                    />
                  </PopoverContent>
                </Popover>
                <button
                  onClick={() => logout({ returnTo: window.location.origin })}
                  title="Cerrar sesión"
                  className="flex-shrink-0 text-sidebar-foreground/30 hover:text-sidebar-foreground/70 transition-colors p-1 rounded"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <div className="flex justify-center py-3 border-t border-sidebar-border flex-shrink-0">
              <Popover open={userPopoverOpen} onOpenChange={setUserPopoverOpen}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <PopoverTrigger asChild>
                      <button
                        className="rounded-full flex items-center justify-center text-[11px] font-bold hover:opacity-80 transition-opacity overflow-hidden"
                        style={{ width: 32, height: 32, color: '#fff', ...(!(profilePhoto && !sidebarImgError) ? layoutAvatarGradient(user.email) : {}) }}
                      >
                        {profilePhoto && !sidebarImgError ? (
                          <img src={profilePhoto} alt="avatar" className="w-full h-full object-cover"
                            onError={() => setSidebarImgError(true)} />
                        ) : (
                          user.firstName?.[0] ?? user.email?.[0]?.toUpperCase() ?? '?'
                        )}
                      </button>
                    </PopoverTrigger>
                  </TooltipTrigger>
                  <TooltipContent side="right">Cuenta</TooltipContent>
                </Tooltip>
                <PopoverContent className="w-64 p-4" side="right" align="end">
                  <ProfilePopoverContent
                    user={user} profilePhoto={profilePhoto}
                    onSave={handleAvatarSave}
                    onLogout={() => { setUserPopoverOpen(false); logout({ returnTo: window.location.origin }); }}
                  />
                </PopoverContent>
              </Popover>
            </div>
          )}
        </aside>



        {/* ── Main content ────────────────────────────────────── */}
        <main className="flex-1 flex flex-col overflow-hidden bg-background min-w-0">
          <header className={`flex-shrink-0 h-12 bg-sidebar md:bg-card border-b border-sidebar-border md:border-border flex items-center px-6 gap-3 shadow-xs ${location.pathname.match(/^\/operacion\/proyectos\/.+/) || deLado ? 'hidden' : ''}`}>
            <button
              onClick={() => setMoreSheetOpen(true)}
              className="md:hidden -ml-2 mr-1 p-1.5 rounded-md text-sidebar-foreground/60 hover:bg-sidebar-accent md:text-muted-foreground md:hover:bg-muted transition-colors flex-shrink-0 flex items-center justify-center"
            >
              <Menu className="w-4 h-4" />
            </button>
            <img
              src="https://images.fillout.com/orgid-631922/flowpublicid-qcnywdt1sa/widgetid-default/mFJtyswrdg3jzGEgbmrpR9/pasted-image-1774464420367.png"
              alt="Sapience"
              className="md:hidden h-6 w-auto"
            />
            <h1 className="hidden md:block font-semibold text-sm text-foreground">{getPageTitle()}</h1>
            {selectedProject && (
              <Badge className="text-[10px] font-semibold tracking-wide bg-sidebar-accent text-sidebar-foreground md:bg-accent md:text-accent-foreground border-0">
                {selectedProject}
              </Badge>
            )}
          </header>
          <div className="flex-1 overflow-auto pb-16 md:pb-0">
            <Outlet />
          </div>
          <PendingSavesBar />
        </main>

        {/* Mobile "Más" Sheet */}
        <Sheet open={moreSheetOpen} onOpenChange={setMoreSheetOpen}>
          <SheetContent side="bottom" className="h-[85vh] flex flex-col p-0 rounded-t-2xl">
            {/* User header */}
            <div className="flex items-center gap-3 px-4 pt-5 pb-3 border-b border-border flex-shrink-0">
              {profilePhoto && !sidebarImgError ? (
                <img src={profilePhoto} alt="avatar"
                  className="rounded-full object-cover flex-shrink-0 border border-border"
                  style={{ width: 36, height: 36 }}
                  onError={() => setSidebarImgError(true)} />
              ) : (
                <div
                  className="rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0"
                  style={{ width: 36, height: 36, color: '#fff', ...layoutAvatarGradient(user.email) }}
                >
                  {user.firstName?.[0] ?? user.email?.[0]?.toUpperCase() ?? '?'}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold truncate">
                  {user.firstName ? `${user.firstName} ${user.lastName ?? ''}`.trim() : user.email}
                </div>
                <div className="text-xs text-muted-foreground">{user.role ?? 'Usuario'}</div>
              </div>
            </div>

            {/* Scrollable nav */}
            <ScrollArea className="flex-1">
              <div className="px-3 py-3 space-y-0.5">
                {/* Project selector */}
                <div className="mb-3 px-1">
                  <div className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest mb-1.5">Proyecto activo</div>
                  <Popover open={open} onOpenChange={setOpen}>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className="w-full justify-between text-left h-auto py-2 px-3 text-sm">
                        <div className="flex items-center gap-2 min-w-0">
                          {currentProject ? (
                            <>
                              <div className={`w-2 h-2 rounded-full flex-shrink-0 ${statusDot[currentProject.status ?? ''] ?? 'bg-slate-400'}`} />
                              <div className="min-w-0">
                                <div className="font-semibold text-xs truncate">{currentProject.projectCode}</div>
                                <div className="text-[10px] text-muted-foreground truncate">{currentProject.fullName}</div>
                              </div>
                            </>
                          ) : (
                            <span className="text-muted-foreground text-xs">Seleccionar proyecto...</span>
                          )}
                        </div>
                        <ChevronDown className="w-3 h-3 text-muted-foreground flex-shrink-0" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-72 p-2" align="start" side="top">
                      <ProjectPopoverContent
                        search={search} setSearch={setSearch}
                        filtered={filtered} loadingProjects={loadingProjects}
                        selectedProject={selectedProject} setSelectedProject={setSelectedProject}
                        setOpen={setOpen} navigate={navigate} statusDot={statusDot}
                      />
                    </PopoverContent>
                  </Popover>
                </div>
                <div className="border-t border-border mb-2" />

                {/* Nav sections */}
                {NAV_SECTIONS.filter(s => canSeeSection(s, user)).map(section => {
                  const visibleItems = section.items.filter(item => canSeeItem(item, user) && checkPageVisible(item.to));
                  if (visibleItems.length === 0) return null;
                  const SIcon = section.icon;
                  return (
                    <div key={section.id} className="mb-0.5">
                      <div className="flex items-center gap-2 px-3 py-1.5 text-[10px] font-bold text-muted-foreground uppercase tracking-widest">
                        <SIcon className="w-4 h-4" style={{ color: section.colorEnClaro }} />
                        <span style={{ color: section.colorEnClaro }}>{section.label}</span>
                      </div>
                      <div className="space-y-0.5">
                        {visibleItems.map(item => {
                          const IIcon = item.icon;
                          const badge = item.to === '/admin/ordenes' ? poNotifCount : 0;
                          return (
                            <NavLink key={item.to} to={item.to} onClick={() => setMoreSheetOpen(false)}
                              className={({ isActive }) => `flex items-center gap-3 pl-8 pr-3 py-2 rounded-lg text-sm transition-colors ${isActive ? 'bg-primary/10 text-primary font-medium' : 'text-foreground/80 hover:bg-muted'}`}>
                              {({ isActive }) => (
                                <>
                                  <IIcon className="w-[18px] h-[18px] flex-shrink-0" style={isActive ? undefined : { color: section.colorEnClaro }} />
                                  <span className="flex-1">{item.label}</span>
                                  {badge > 0 && (
                                    <span className="min-w-[18px] h-[18px] rounded-full bg-destructive text-destructive-foreground text-[9px] font-bold flex items-center justify-center px-1">{badge}</span>
                                  )}
                                </>
                              )}
                            </NavLink>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}

                {canSeeItem({ to: '/configuracion', icon: Settings, label: 'Configuración', roles: ['__settings__'] }, user) && (
                  <>
                    <div className="border-t border-border my-2" />
                    <NavLink to="/configuracion" onClick={() => setMoreSheetOpen(false)}
                      className={({ isActive }) => `flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors ${isActive ? 'bg-primary/10 text-primary font-medium' : 'text-foreground/80 hover:bg-muted'}`}>
                      <PiGearSixDuotone className="w-[18px] h-[18px] flex-shrink-0" />
                      <span>Configuración</span>
                    </NavLink>
                  </>
                )}
                {(user.role === 'Owner' || user.role === 'Socio') && (
                  <NavLink to="/admin/importar" onClick={() => setMoreSheetOpen(false)}
                    className={({ isActive }) => `flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors ${isActive ? 'bg-primary/10 text-primary font-medium' : 'text-foreground/80 hover:bg-muted'}`}>
                    <PiCloudArrowUpDuotone className="w-[18px] h-[18px] flex-shrink-0" />
                    <span>Importar datos</span>
                  </NavLink>
                )}
              </div>
            </ScrollArea>

            {/* Logout */}
            <div className="border-t border-border p-3 flex-shrink-0" style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 12px)' }}>
              <button
                onClick={() => { setMoreSheetOpen(false); logout({ returnTo: window.location.origin }); }}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm text-destructive hover:bg-destructive/10 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                Cerrar sesión
              </button>
            </div>
          </SheetContent>
        </Sheet>

        {/* Mobile Bottom Tab Bar */}
        <nav
          className="md:hidden fixed bottom-0 left-0 right-0 bg-card border-t border-border shadow-lg z-50"
          style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          <div className="flex items-stretch">
            {checkPageVisible('/dashboard') && (
              <NavLink to="/dashboard"
                onClick={() => setChatOpen(false)}
                className={({ isActive }) => `flex flex-col items-center gap-0.5 px-2 py-2.5 flex-1 min-w-0 transition-colors ${isActive ? 'text-primary' : 'text-muted-foreground'}`}
              >
                <PiHouseDuotone className="w-6 h-6" />
                <span className="text-[10px] font-medium">Inicio</span>
              </NavLink>
            )}
            {checkPageVisible('/chat') && (
              <button
                onClick={() => setChatOpen(true)}
                className={`flex flex-col items-center gap-0.5 px-2 py-2.5 flex-1 min-w-0 relative transition-colors ${chatOpen ? 'text-primary' : 'text-muted-foreground'}`}
              >
                <div className="relative">
                  <PiChatsCircleDuotone className="w-6 h-6" />
                  {unreadTotal > 0 && (
                    <span className={`absolute -top-1 -right-2 min-w-[14px] h-[14px] rounded-full text-[8px] font-bold flex items-center justify-center px-0.5 ${hasMentionOrDM ? 'bg-destructive text-destructive-foreground' : 'bg-muted-foreground/60 text-background'}`}>
                      {unreadTotal > 9 ? '9+' : unreadTotal}
                    </span>
                  )}
                </div>
                <span className="text-[10px] font-medium">Chat</span>
              </button>
            )}
            {checkPageVisible('/operacion/proyectos') && (
              <NavLink to="/operacion/proyectos"
                onClick={() => setChatOpen(false)}
                className={({ isActive }) => `flex flex-col items-center gap-0.5 px-2 py-2.5 flex-1 min-w-0 transition-colors ${isActive ? 'text-primary' : 'text-muted-foreground'}`}
              >
                <PiKanbanDuotone className="w-6 h-6" />
                <span className="text-[10px] font-medium">Proyectos</span>
              </NavLink>
            )}
            <button
              onClick={() => { setChatOpen(false); setMoreSheetOpen(true); }}
              className={`flex flex-col items-center gap-0.5 px-2 py-2.5 flex-1 min-w-0 transition-colors ${moreSheetOpen ? 'text-primary' : 'text-muted-foreground'}`}
            >
              <PiSquaresFourDuotone className="w-6 h-6" />
              <span className="text-[10px] font-medium">Más</span>
            </button>
          </div>
        </nav>


      {/* ── Floating Chat Panel ─────────────────────────────── */}
      {/* Only ONE instance of ChatPage is ever mounted — conditional on isDesktop */}
      {chatOpen && isDesktop && (
        <>
          {/* Desktop floating panel — anchored to the right of the sidebar */}
          <div
            className="fixed z-50 flex flex-col bg-card border border-border rounded-2xl shadow-2xl overflow-hidden"
            style={{
              left: collapsed ? 'calc(3.5rem + 8px)' : 'calc(16rem + 8px)',
              top: '12px',
              bottom: '12px',
              width: collapsed
                ? 'min(900px, calc(100vw - 3.5rem - 24px))'
                : 'min(900px, calc(100vw - 16rem - 24px))',
              transition: 'left 200ms, width 200ms',
            }}
          >
            <button
              onClick={() => setChatOpen(false)}
              className="absolute top-3 right-3 z-10 p-1.5 rounded-lg bg-card/80 backdrop-blur border border-border/50 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shadow-sm"
              title="Cerrar chat"
            >
              <X className="w-4 h-4" />
            </button>
            <ChatPage mode="drawer" onClose={() => setChatOpen(false)} />
          </div>
          {/* Backdrop — click outside to close */}
          <div
            className="fixed inset-0 z-40 bg-transparent"
            onClick={() => setChatOpen(false)}
          />
        </>
      )}
      {chatOpen && !isDesktop && (
        /* Mobile fullscreen overlay */
        <div className="fixed top-0 left-0 right-0 z-40 bg-background flex flex-col" style={{ bottom: 'calc(3.5rem + env(safe-area-inset-bottom))' }}>
          <ChatPage mode="drawer" onClose={() => setChatOpen(false)} />
        </div>
      )}

      </div>
    </TooltipProvider>
  );
}

// ── Profile popover content ───────────────────────────────────────────────────
function ProfilePopoverContent({ user, profilePhoto, onSave, onLogout }: {
  user: { firstName?: string; lastName?: string; email?: string; role?: string };
  profilePhoto?: string;
  onSave: (file: File) => Promise<void>;
  onLogout: () => void;
}) {
  const fullName = user.firstName ? `${user.firstName} ${user.lastName ?? ''}`.trim() : user.email ?? '';

  return (
    <div className="flex flex-col gap-3">
      {/* User info */}
      <div className="text-center pb-1 border-b border-border">
        <div className="text-sm font-semibold leading-tight">{fullName}</div>
        <div className="text-xs text-muted-foreground">{user.email}</div>
        <div className="text-[11px] text-muted-foreground/50 mt-0.5">{user.role ?? 'Usuario'}</div>
      </div>

      {/* Avatar crop editor */}
      <AvatarCropEditor currentPhotoUrl={profilePhoto} onSave={onSave} />

      {/* Logout */}
      <div className="border-t border-border pt-2">
        <button
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-2 px-2 py-1.5 rounded-md text-sm text-destructive hover:bg-destructive/10 transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          Cerrar sesión
        </button>
      </div>
    </div>
  );
}

// ── Extracted project popover content ────────────────────────────────────────
function ProjectPopoverContent({
  search, setSearch, filtered, loadingProjects,
  selectedProject, setSelectedProject, setOpen, navigate, statusDot,
}: {
  search: string;
  setSearch: (v: string) => void;
  filtered: Project[];
  loadingProjects: boolean;
  selectedProject: string | null;
  setSelectedProject: (v: string | null) => void;
  setOpen: (v: boolean) => void;
  navigate: (to: string) => void;
  statusDot: Record<string, string>;
}) {
  return (
    <>
      <div className="flex items-center gap-1 mb-2">
        <Search className="w-4 h-4 text-muted-foreground" />
        <Input
          placeholder="Buscar proyecto..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="h-7 text-sm border-0 focus-visible:ring-0 p-0"
          autoFocus
        />
      </div>
      {selectedProject && (
        <button
          className="w-full text-left px-2 py-1.5 text-xs text-muted-foreground hover:bg-muted rounded flex items-center gap-1 mb-1"
          onClick={() => { setSelectedProject(null); setOpen(false); }}
        >
          <X className="w-3 h-3" /> Limpiar selección
        </button>
      )}
      <ScrollArea className="max-h-48">
        {loadingProjects ? (
          <div className="space-y-1 px-1">
            {[1, 2, 3].map(i => <Skeleton key={i} className="h-8 w-full" />)}
          </div>
        ) : filtered.length === 0 ? (
          <div className="text-xs text-muted-foreground text-center py-4">Sin resultados</div>
        ) : (
          filtered.map(p => (
            <button
              key={p.id}
              className={`w-full text-left px-2 py-2 rounded text-sm hover:bg-muted flex items-center gap-2 transition-colors ${
                p.projectCode === selectedProject ? 'bg-accent text-accent-foreground font-semibold' : ''
              }`}
              onClick={() => { setSelectedProject(p.projectCode ?? null); setOpen(false); setSearch(''); navigate(`/operacion/proyectos/${p.projectCode}`); }}
            >
              <div className={`w-2 h-2 rounded-full flex-shrink-0 ${statusDot[p.status ?? ''] ?? 'bg-slate-300'}`} />
              <div>
                <div className="font-semibold text-xs">{p.projectCode}</div>
                <div className="text-xs text-muted-foreground truncate">{p.fullName}</div>
              </div>
            </button>
          ))
        )}
      </ScrollArea>
      <div className="border-t mt-2 pt-2">
        <button
          className="w-full text-left px-2 py-1.5 text-xs text-primary hover:bg-accent rounded flex items-center gap-1 transition-colors"
          onClick={() => { setOpen(false); navigate('/operacion/proyectos'); }}
        >
          <Plus className="w-3 h-3" /> Nuevo proyecto
        </button>
      </div>
    </>
  );
}
