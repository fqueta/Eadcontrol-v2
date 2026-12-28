import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import { AuthProvider } from "@/contexts/AuthContext";
import { UserPrefsProvider } from "@/contexts/UserPrefsContext";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { ProtectedRoute } from "./components/auth/ProtectedRoute";
import { AdminProtectedRoute } from "./components/auth/AdminProtectedRoute";
import { SaasPermissionGuard } from "./components/auth/SaasPermissionGuard";
import { AuthRedirect } from "./components/auth/AuthRedirect";
import { AppLayout } from "./components/layout/AppLayout";
import FaviconUpdater from "@/components/branding/FaviconUpdater";
import { CookieConsent } from "@/components/common/CookieConsent";
import { VersionChecker } from "@/components/common/VersionChecker";
import { FloatingWhatsAppButton } from "@/components/common/FloatingWhatsAppButton";
import { hydrateBrandingFromPublicApi, applyBrandingFromPersistedSources } from "@/lib/branding";
import React, { useEffect, lazy, Suspense } from "react";
// import Dashboard from "./pages/Dashboard";
const Clients = lazy(() => import("./pages/Clients"));
const ClientView = lazy(() => import("./pages/ClientView"));
const ClientCreate = lazy(() => import("./pages/ClientCreate"));
const ClientEdit = lazy(() => import("./pages/ClientEdit"));
const Partners = lazy(() => import("./pages/Partners"));
const PartnerView = lazy(() => import("./pages/PartnerView"));
const ServiceObjects = lazy(() => import("./pages/ServiceObjects"));
const Aircraft = lazy(() => import("./pages/Aircraft"));
const AircraftView = lazy(() => import("./pages/AircraftView"));
const Products = lazy(() => import("./pages/Products"));
const ProductView = lazy(() => import("./pages/ProductView"));
const ProductCreate = lazy(() => import("./pages/ProductCreate"));
const ProductEdit = lazy(() => import("./pages/ProductEdit"));
const ProductsPublicList = lazy(() => import("./pages/ProductsPublicList"));
const ProductPublicDetails = lazy(() => import("./pages/ProductPublicDetails"));
const Services = lazy(() => import("./pages/Services"));
const EmailSend = lazy(() => import("./pages/EmailSend"));
const CommentsModeration = lazy(() => import("./pages/school/CommentsModeration"));
const ActivityCommentsModeration = lazy(() => import("./pages/school/ActivityCommentsModeration"));
// Escola / Módulos e Atividades
const Modules = lazy(() => import("./pages/school/Modules"));
const ModuleCreate = lazy(() => import("./pages/school/ModuleCreate"));
const ModuleEdit = lazy(() => import("./pages/school/ModuleEdit"));
const Activities = lazy(() => import("./pages/school/Activities"));
const ActivityCreate = lazy(() => import("./pages/school/ActivityCreate"));
const ActivityEdit = lazy(() => import("./pages/school/ActivityEdit"));
const ActivityView = lazy(() => import("./pages/school/ActivityView"));
const ServiceView = lazy(() => import("./pages/ServiceView"));
const Categories = lazy(() => import("./pages/Categories"));
const Permissions = lazy(() => import("./pages/settings/Permissions"));
const Users = lazy(() => import("./pages/settings/Users"));
const UserCreate = lazy(() => import("./pages/settings/UserCreate"));
const UserProfiles = lazy(() => import("./pages/settings/UserProfiles"));
const SystemSettings = lazy(() => import("./pages/settings/SystemSettings"));
const IntegrationsList = lazy(() => import("./pages/settings/IntegrationsList"));
const ApiKeys = lazy(() => import("./pages/settings/ApiKeys"));
const ApiDocs = lazy(() => import("./pages/settings/ApiDocs"));
const Stages = lazy(() => import("./pages/settings/Stages"));
const FunnelCreate = lazy(() => import("./pages/settings/FunnelCreate"));
const FunnelEdit = lazy(() => import("./pages/settings/FunnelEdit"));
const TableInstallment = lazy(() => import("./pages/settings/TableInstallment"));
const CupomDesconto = lazy(() => import("./pages/settings/CupomDesconto"));
const CupomDescontoCreate = lazy(() => import("./pages/settings/CupomDescontoCreate"));
const CupomDescontoEdit = lazy(() => import("./pages/settings/CupomDescontoEdit"));
const CupomDescontoView = lazy(() => import("./pages/settings/CupomDescontoView"));
import Login from "./pages/auth/Login";
const Metrics = lazy(() => import("./pages/settings/Metrics"));
const AircraftsSettings = lazy(() => import("./pages/settings/AircraftsSettings"));
const Register = lazy(() => import("./pages/auth/Register"));
const ForgotPassword = lazy(() => import("./pages/auth/ForgotPassword"));
const ResetPassword = lazy(() => import("./pages/auth/ResetPassword"));
import NotFound from "./pages/NotFound";
import { PermissionGuard } from "./components/auth/PermissionGuard";
const Dashboard = lazy(() => import("@/pages/Dashboard"));
const MetricsDashboard = lazy(() => import("@/pages/MetricsDashboard"));
const ServiceOrders = lazy(() => import("./pages/ServiceOrders"));
const CreateServiceOrder = lazy(() => import("./pages/CreateServiceOrder"));
const UpdateServiceOrder = lazy(() => import("./pages/UpdateServiceOrder"));
const ShowServiceOrder = lazy(() => import("./pages/ShowServiceOrder"));
const QuickCreateServiceOrder = lazy(() => import("./pages/QuickCreateServiceOrder"));
const SalonAppointments = lazy(() => import("./pages/salon/Appointments"));
const WhatsappConnections = lazy(() => import("./pages/whatsapp/WhatsappConnections"));
const WhatsappChatInbox = lazy(() => import("./pages/whatsapp/ChatInbox"));
const AiAgentsPage = lazy(() => import("./pages/whatsapp/AiAgents"));
const Inventory = lazy(() => import("./pages/estoque/Inventory"));
const StockEntryCreate = lazy(() => import("./pages/estoque/StockEntryCreate"));
const StockMovementsPage = lazy(() => import("./pages/estoque/StockMovements"));
const PublicBooking = lazy(() => import("./pages/salon/PublicBooking"));
const Financial = lazy(() => import("./pages/financial/Financial"));
const FinancialCategories = lazy(() => import("./pages/FinancialCategories"));
const PublicClientForm = lazy(() => import("@/pages/PublicClientForm"));
const PointsStore = lazy(() => import("@/pages/loja/PointsStore"));
const ProductDetails = lazy(() => import("./pages/loja/ProductDetails"));
const MyRedemptions = lazy(() => import("./pages/loja/MyRedemptions"));
const RedemptionDetails = lazy(() => import("./pages/loja/RedemptionDetails"));
const ClientArea = lazy(() => import("./pages/loja/ClientArea"));
import LandingPage from "./pages/LandingPage";
/**
 * Removed Admin points pages imports
 * pt-BR: Removidos imports das páginas de administração de pontos para evitar
 *        requisições GET de módulos inexistentes durante o carregamento.
 * en-US: Removed imports of admin points pages to prevent GET requests for
 *        missing modules at app load time.
 */
const CustomersLeads = lazy(() => import("./pages/CustomersLeads"));
const SupportLeads = lazy(() => import("./pages/SupportLeads"));
const Sales = lazy(() => import("./pages/Sales"));
const ProposalsCreate = lazy(() => import("./pages/ProposalsCreate"));
const ProposalsEdit = lazy(() => import("./pages/ProposalsEdit"));
const ProposalsView = lazy(() => import("./pages/ProposalsView"));
const Courses = lazy(() => import("./pages/school/Courses"));
const CourseCreate = lazy(() => import("./pages/school/CourseCreate"));
const CourseEdit = lazy(() => import("./pages/school/CourseEdit"));
const CourseLanding = lazy(() => import("./pages/school/CourseLanding"));
const CourseDetails = lazy(() => import("./pages/school/CourseDetails"));
const InviteEnroll = lazy(() => import("./pages/school/InviteEnroll"));
const InvitesAdminPage = lazy(() => import("./pages/school/Invites"));
const StudentCourse = lazy(() => import("./pages/school/StudentCourse"));
const StudentCourseProgress = lazy(() => import("./pages/school/StudentCourseProgress"));
const AdminCourseProgress = lazy(() => import("./pages/school/AdminCourseProgress"));
const AdminEnrollmentProgress = lazy(() => import("./pages/school/AdminEnrollmentProgress"));
const StudentCourses = lazy(() => import("./pages/school/StudentCourses"));
const StudentArea = lazy(() => import("./pages/school/StudentArea"));
const StudentInvoices = lazy(() => import("./pages/school/StudentInvoices"));
const StudentOrders = lazy(() => import("./pages/school/StudentOrders"));
const StudentGrades = lazy(() => import("./pages/school/StudentGrades"));
const StudentProfile = lazy(() => import("./pages/school/StudentProfile"));
const CourseAdminPreview = lazy(() => import("./pages/school/CourseAdminPreview"));
const CoursesPublicList = lazy(() => import("./pages/school/CoursesPublicList"));
const Classes = lazy(() => import("./pages/school/Classes"));
const ClassCreate = lazy(() => import("./pages/school/ClassCreate"));
const ClassEdit = lazy(() => import("./pages/school/ClassEdit"));
const ClassDetails = lazy(() => import("./pages/school/ClassDetails"));
const Enroll = lazy(() => import("./pages/school/Enroll"));
const EnrollmentView = lazy(() => import("./pages/school/EnrollmentView"));
const EnrollmentSituationPage = lazy(() => import("./pages/school/EnrollmentSituation"));
const Interested = lazy(() => import("./pages/school/Interested"));
const MediaLibraryDemo = lazy(() => import("./pages/media/MediaLibraryDemo"));
const CertificateTemplate = lazy(() => import("./pages/school/CertificateTemplate"));
const CertificateGenerate = lazy(() => import("./pages/school/CertificateGenerate"));
const CertificateView = lazy(() => import("./pages/school/CertificateView"));
const CertificateValidate = lazy(() => import("./pages/school/CertificateValidate"));
const AdminCourseGrades = lazy(() => import("./pages/school/AdminCourseGrades"));
const ContentAccessReport = lazy(() => import("./pages/reports/ContentAccessReport"));
const LiveAttendanceReport = lazy(() => import("./pages/reports/LiveAttendanceReport"));
const CertificateDownloadsReport = lazy(() => import("./pages/reports/CertificateDownloadsReport"));
const MenusSite = lazy(() => import("./pages/site/MenusSite"));
const PageCreate = lazy(() => import("./pages/site/PageCreate"));
const PageEdit = lazy(() => import("./pages/site/PageEdit"));
const PublicPage = lazy(() => import("./pages/site/PublicPage"));
const SiteComponents = lazy(() => import("./pages/site/Components"));
const FastCheckout = lazy(() => import("./pages/school/FastCheckout"));
const VideoTips = lazy(() => import("./pages/school/VideoTips"));
const VideoTipForm = lazy(() => import("./pages/school/VideoTipForm"));
const CursoCategorias = lazy(() => import("./pages/school/CursoCategorias"));
const LiveSessionsCalendar = lazy(() => import("./pages/school/LiveSessionsCalendar"));
const StudentLiveCalendar = lazy(() => import("./pages/school/StudentLiveCalendar"));
const MediaLibrary = lazy(() => import("./pages/school/MediaLibrary"));
const PublicVideoTip = lazy(() => import("./pages/public/PublicVideoTip"));
const UserManual = lazy(() => import("./pages/help/UserManual"));

const SaasDashboard = lazy(() => import("./pages/saas/SaasDashboard"));
const SaasPlans = lazy(() => import("./pages/saas/SaasPlans"));
const SaasSubscriptions = lazy(() => import("./pages/saas/SaasSubscriptions"));
const SaasInvoices = lazy(() => import("./pages/saas/SaasInvoices"));
const SaasGatewayConfig = lazy(() => import("./pages/saas/SaasGatewayConfig"));
const SaasTenants = lazy(() => import("./pages/saas/SaasTenants"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Configurações para consultas
      retry: (failureCount, error: any) => {
        if (
          error?.status === 400 ||
          error?.status === 401 ||
          error?.status === 403 ||
          error?.status === 404
        ) {
          return false;
        }
        return failureCount < 1;
      },
      // 5 minutos
      staleTime: 5 * 60 * 1000,
      // 30 minutos (anteriormente cacheTime)
      gcTime: 30 * 60 * 1000,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      refetchInterval: false,
      refetchOnMount: true,
    },
    mutations: {
      // Configurações para mutações (create, update, delete)
      retry: 1,
    },
  },
});

/**
 * App — Provider stack and routes
 * pt-BR: Envolve a aplicação com QueryClientProvider, ThemeProvider, AuthProvider
 * e UserPrefsProvider, garantindo o contexto em todas as rotas e layouts.
 * en-US: Wraps the app with QueryClientProvider, ThemeProvider, AuthProvider,
 * and UserPrefsProvider, ensuring context availability across routes/layouts.
 */
const App = () => {
  useEffect(() => {
    // Initial branding application from local sources (fast)
    applyBrandingFromPersistedSources();
    
    // Asynchronous hydration from API (up-to-date)
    hydrateBrandingFromPublicApi({ persist: true })
      .then(() => {
        applyBrandingFromPersistedSources();
      })
      .catch(() => {});
  }, []);

  const link_loja = "/loja";
  return (
    <HelmetProvider>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <AuthProvider>
            <UserPrefsProvider>
              <TooltipProvider>
            {/*
             * FaviconUpdater
             * pt-BR: Mantém o favicon sincronizado com valores persistidos/global.
             * en-US: Keeps favicon in sync with persisted/global values.
             */}
            <FaviconUpdater />
            <VersionChecker />
            <Toaster />
            <Sonner />
          <BrowserRouter>
            <CookieConsent />
            <FloatingWhatsAppButton />
            <Suspense fallback={<div className="p-4 text-sm text-muted-foreground">Carregando…</div>}>
            <Routes>
              {/* Rotas públicas */}
              <Route path="/"  element={<LandingPage linkLoja={link_loja} />} />
              <Route path="/login" element={
                <AuthRedirect>
                  <Login />
                </AuthRedirect>
              } />
              <Route path="/register" element={
                <AuthRedirect>
                  <Register />
                </AuthRedirect>
              } />
              <Route path="/forgot-password" element={
                <AuthRedirect>
                  <ForgotPassword />
                </AuthRedirect>
              } />
              <Route path="/reset-password" element={
                <AuthRedirect>
                  <ResetPassword />
                </AuthRedirect>
              } />
              {/* Rota alternativa: suporta token como segmento de caminho */}
              <Route path="/reset-password/:token" element={
                <AuthRedirect>
                  <ResetPassword />
                </AuthRedirect>
              } />
              <Route path="/form-client-active/:cpf" element={<PublicClientForm />} />
              <Route path="/public-client-form" element={<PublicClientForm />} />
              <Route path="/dica/:token" element={<PublicVideoTip />} />
              
              {/* Rotas da loja - protegidas */}
              <Route path={link_loja} element={
                <ProtectedRoute>
                  <PointsStore linkLoja={link_loja} />
                </ProtectedRoute>
              } />
              <Route path={link_loja + "/produto/:productId"} element={
                <ProtectedRoute>
                  <ProductDetails linkLoja={link_loja} />
                </ProtectedRoute>
              } />
              <Route path={link_loja + "/meus-resgates"} element={
                <ProtectedRoute>
                  <MyRedemptions linkLoja={link_loja} />
                </ProtectedRoute>
              } />
              <Route path={link_loja + "/resgate/:id"} element={
                <ProtectedRoute>
                  <RedemptionDetails linkLoja={link_loja} />
                </ProtectedRoute>
              } />
              <Route path={link_loja + "/area-cliente"} element={ 
                <ProtectedRoute>
                  <ClientArea linkLoja={link_loja} />
                </ProtectedRoute>
              } />
              <Route path={link_loja + "/configuracoes"} element={ 
                <ProtectedRoute>
                  <Navigate to={`${link_loja}/area-cliente?tab=settings`} replace />
                </ProtectedRoute>
              } />
              
              {/* Rotas protegidas */}
              <Route path="/admin" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    {/* <Dashboard2 /> */}
                    <Dashboard />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/ajuda" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <UserManual />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              
              {/* <Route path="/painel2" element={
                <ProtectedRoute>
                  <AppLayout>
                    <Dashboard2 />
                  </AppLayout>
                </ProtectedRoute>
              } /> */}
              <Route path="/admin/clients" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <Clients />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              {/* Escola / Cursos */}
              <Route path="/admin/school/courses" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <Courses />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              {/* Tools / Email Send */}
              <Route path="/admin/tools/email-send" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <EmailSend />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              {/* Escola / Comentários (Moderação) */}
              <Route path="/admin/school/comments" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <CommentsModeration />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/comments" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <CommentsModeration />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              {/* Escola / Convites de matrícula */}
              <Route path="/admin/school/invites" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <InvitesAdminPage />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/school/courses/create" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <CourseCreate />
                  </AppLayout>
                </AdminProtectedRoute>
              } />

              {/* Escola / Módulos */}
              <Route path="/admin/school/modules" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <Modules />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/school/modules/create" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <ModuleCreate />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/school/modules/:id/edit" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <ModuleEdit />
                  </AppLayout>
                </AdminProtectedRoute>
              } />

              {/* Escola / Atividades */}
              <Route path="/admin/school/activities" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <Activities />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              {/* Escola / Atividade — Visualização de conteúdo (admin) */}
              <Route path="/admin/school/activities/:id/view" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <ActivityView />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              {/* Escola / Atividade • Conteúdo + Comentários (Moderação) */}
              <Route path="/admin/school/activities/:id/comments" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <ActivityCommentsModeration />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/school/activities/create" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <ActivityCreate />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/school/activities/:id/edit" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <ActivityEdit />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/school/courses/:id/edit" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <CourseEdit />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              {/* Escola / Cursos — Pré-visualização do aluno (admin) */}
              <Route path="/admin/school/courses/:id/preview" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <CourseAdminPreview />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              {/* Escola / Cursos — Progresso dos alunos (admin) */}
              <Route path="/admin/school/courses/:id/progress" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <AdminCourseProgress />
                  </AppLayout>
                </AdminProtectedRoute>
              } />

              {/* Escola / Cursos — Notas dos alunos (admin) */}
              <Route path="/admin/school/courses/:id/grades" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <AdminCourseGrades />
                  </AppLayout>
                </AdminProtectedRoute>
              } />


              {/* Escola / Matrículas — Detalhe de progresso (admin) */}
              <Route path="/admin/school/enrollments/:id/progress" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <AdminEnrollmentProgress />
                  </AppLayout>
                </AdminProtectedRoute>
              } />

              {/* Escola / Turmas */}
              <Route path="/admin/school/classes" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <Classes />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              {/* Escola / Matrículas */}
              <Route path="/admin/school/enroll" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <Enroll />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/school/enrollments/view/:id" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <EnrollmentView />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              {/* Escola / Interessados */}
              <Route path="/admin/school/interested" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <Interested />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              {/* Escola / Categorias de Curso */}
              <Route path="/admin/school/course-categories" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <CursoCategorias />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              {/* Escola / Situações de Matrícula */}
              <Route path="/admin/school/enrollment-situation" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <EnrollmentSituationPage />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              {/* Biblioteca de Mídia — Demo */}
              <Route path="/admin/settings/media-library-demo" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <MediaLibraryDemo />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              
              <Route path="/admin/school/classes/create" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <ClassCreate />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/school/classes/:id/edit" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <ClassEdit />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/school/classes/:id" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <ClassDetails />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              {/* Admin / Certificados (modelo e vinculação) */}
              <Route path="/admin/school/certificados/modelo" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <CertificateTemplate />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/school/certificados/gerar" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <CertificateGenerate />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              {/* Escola / Mediateca — Biblioteca de Vídeos */}
              <Route path="/admin/school/media-library" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <MediaLibrary />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              {/* Escola / Vídeos e Dicas — gerenciamento */}
              <Route path="/admin/school/video-tips" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <VideoTips />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/school/video-tips/create" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <VideoTipForm mode="create" />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/school/video-tips/:id/edit" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <VideoTipForm mode="edit" />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              {/* Escola / Agenda de Aulas ao Vivo — admin */}
              <Route path="/admin/school/live-sessions" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <LiveSessionsCalendar />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              {/* Área do Aluno / Agenda ao Vivo */}
              <Route path="/aluno/agenda-ao-vivo" element={
                <ProtectedRoute>
                  <StudentLiveCalendar />
                </ProtectedRoute>
              } />
              <Route path="/aluno/agenda-ao-vivo/:courseId/:turmaId" element={
                <ProtectedRoute>
                  <StudentLiveCalendar />
                </ProtectedRoute>
              } />
              {/* Público / Lista de Cursos e Landing */}
              <Route path="/cursos" element={<CoursesPublicList />} />
              <Route path="/cursos/:id" element={<CourseLanding />} />
              <Route path="/cursos/:id/detalhes" element={<CourseDetails />} />
              {/* Público / Catálogo de Produtos */}
              <Route path="/produtos" element={<ProductsPublicList />} />
              <Route path="/produtos/:slug" element={<ProductPublicDetails />} />
              {/* Página pública publicada por slug */}
              <Route path="/pagina/:slug" element={<PublicPage />} />
              <Route path="/checkout/:courseSlug" element={<FastCheckout />} />
              <Route path="/checkout/:courseSlug/obrigado-pela-compra" element={<FastCheckout />} />
              {/**
               * pt-BR: Página pública de convite de matrícula via link do curso.
               * en-US: Public invitation enrollment page via course link.
               */}
              {/* <Route path="/cursos/:id/inscricao" element={<InviteEnroll />} /> */}
              {/* Suporte a token de convite como segmento de caminho */}
              <Route path="/cursos/:id/inscricao/:token" element={<InviteEnroll />} />
              {/* Área do Aluno / Consumo de Conteúdo (protegida, sem layout de admin) */}
              <Route path="/aluno/cursos/:slug" element={
                <ProtectedRoute>
                  <StudentCourse />
                </ProtectedRoute>
              } />
              {/* Área do Aluno / Certificado imprimível (protegida) */}
              <Route path="/aluno/certificado/:enrollmentId" element={
                <ProtectedRoute>
                  <CertificateView />
                </ProtectedRoute>
              } />
              {/* Público / Validação de certificado por matrícula */}
              <Route path="/certificado/validar/:enrollmentId/:hash" element={<CertificateValidate />} />
              {/* Área do Aluno / Progresso do Curso (protegida) */}
              <Route path="/aluno/cursos/:slug/progresso" element={
                <ProtectedRoute>
                  <StudentCourseProgress />
                </ProtectedRoute>
              } />
              {/* Área do Aluno / Meus cursos (protegida) */}
              <Route path="/aluno/cursos" element={
                <ProtectedRoute>
                  <StudentCourses />
                </ProtectedRoute>
              } />
              {/* Área do Aluno / Painel (protegida) */}
              {/**
               * pt-BR: Painel do aluno EAD com lista de matrículas e acesso rápido.
               * en-US: EAD student dashboard listing enrollments and quick access.
               */}
              <Route path="/aluno" element={
                <ProtectedRoute>
                  <StudentArea />
                </ProtectedRoute>
              } />
              {/* Área do Aluno / Navegação adicional (protegida) */}
              {/**
               * pt-BR: Rotas placeholders de navegação: faturas, pedidos, notas e perfil.
               * en-US: Placeholder navigation routes: invoices, orders, grades and profile.
               */}
              <Route path="/aluno/faturas" element={
                <ProtectedRoute>
                  <StudentInvoices />
                </ProtectedRoute>
              } />
              <Route path="/aluno/pedidos" element={
                <ProtectedRoute>
                  <StudentOrders />
                </ProtectedRoute>
              } />
              <Route path="/aluno/notas" element={
                <ProtectedRoute>
                  <StudentGrades />
                </ProtectedRoute>
              } />
              <Route path="/aluno/perfil" element={
                <ProtectedRoute>
                  <StudentProfile />
                </ProtectedRoute>
              } />
              <Route path="/admin/clients/create" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <ClientCreate />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/clients/:id/view" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <ClientView />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/clients/:id/edit" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <ClientEdit />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              {/* Rotas de parceiros */}
              <Route path="/admin/partners" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <Partners />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              {/* Aeronaves (listagem com painel de filtros) */}
              <Route path="/admin/aircrafts" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <Aircraft />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/partners/:id" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <PartnerView />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/partners/:id/edit" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <Partners />
                  </AppLayout>
                </AdminProtectedRoute>
              } />

              {/* Rotas de produtos */}
              <Route path="/admin/products" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <Products />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/products/create" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <ProductCreate />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/products/:id/edit" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <ProductEdit />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/products/:id" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <ProductView />
                  </AppLayout>
                </AdminProtectedRoute>
              } />

              {/* Atendimento de Alunos (Kanban de matrículas ativas) */}
              <Route path="/admin/support" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <SupportLeads />
                  </AppLayout>
                </AdminProtectedRoute>
              } />

              {/* Leads de Atendimento */}
              <Route path="/admin/customers/leads" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <CustomersLeads />
                  </AppLayout>
                </AdminProtectedRoute>
              } />

              {/* Vendas / Funis de Vendas */}
              <Route path="/admin/sales" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <Sales />
                  </AppLayout>
                </AdminProtectedRoute>
              } />

              {/* Vendas / Cadastro de Propostas */}
              <Route path="/admin/sales/proposals/create" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <ProposalsCreate />
                  </AppLayout>
                </AdminProtectedRoute>
              } />

              {/* Vendas / Editar Proposta */}
              <Route path="/admin/sales/proposals/edit/:id" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <ProposalsEdit />
                  </AppLayout>
                </AdminProtectedRoute>
              } />

              {/* Vendas / Visualizar Proposta */}
              <Route path="/admin/sales/proposals/view/:id" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <ProposalsView />
                  </AppLayout>
                </AdminProtectedRoute>
              } />

              {/* Alias sem prefixo admin (redireciona) */}
              <Route path="/sales/proposals/create" element={<Navigate to="/admin/sales/proposals/create" replace />} />
              <Route path="/sales/proposals/edit/:id" element={<Navigate to="/admin/sales/proposals/edit/:id" replace />} />
              <Route path="/sales/proposals/view/:id" element={<Navigate to="/admin/sales/proposals/view/:id" replace />} />

              {/* Rotas de serviços */}
              <Route path="/admin/services" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <Services />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/services/:id" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <ServiceView />
                  </AppLayout>
                </AdminProtectedRoute>
              } />

              {/* Categorias */}
              <Route path="/admin/categories" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <Categories />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/site/menus-site" element={<Navigate to="/admin/site/menus-site" replace />} />
              <Route path="/admin/site/menus-site" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <MenusSite />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/site/components" element={<Navigate to="/admin/site/components" replace />} />
              <Route path="/admin/site/components" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <SiteComponents />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/site/pages/create" element={<Navigate to="/admin/site/pages/create" replace />} />
              <Route path="/site/pages/:id/edit" element={<Navigate to="/admin/site/pages/:id/edit" replace />} />
              <Route path="/admin/site/pages/create" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <PageCreate />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/site/pages/:id/edit" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <PageEdit />
                  </AppLayout>
                </AdminProtectedRoute>
              } />

              {/* Relatórios — Acesso de Conteúdo */}
              <Route path="/admin/reports/content-access" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <ContentAccessReport />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/reports/live-attendance" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <LiveAttendanceReport />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/reports/certificate-downloads" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <CertificateDownloadsReport />
                  </AppLayout>
                </AdminProtectedRoute>
              } />

              {/* Settings */}
              <Route path="/admin/settings/permissions" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <PermissionGuard 
                      required="settings.permissions.view" 
                      menuPath="/admin/settings/permissions"
                      requireRemote={false}
                    >
                      <Permissions />
                    </PermissionGuard>
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/settings/integrations" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <IntegrationsList />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/settings/api-keys" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <ApiKeys />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/settings/api-docs" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <ApiDocs />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/settings/table-installment" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    {/* pt-BR/en-US: Installment tables management */}
                    <TableInstallment />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              {/* TableInstallment dedicated pages: create and edit */}
              <Route path="/admin/settings/table-installment/create" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <TableInstallment />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/settings/table-installment/:id/edit" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <TableInstallment />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/settings/aircrafts" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <AircraftsSettings />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/settings/stages" element={
                <AdminProtectedRoute>
                  <AppLayout>
                  {/* Sem PermissionGuard por enquanto para acesso rápido */}
                    <Stages />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/settings/stages/create" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <FunnelCreate />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/settings/stages/edit/:id" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <FunnelEdit />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/settings/users" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <PermissionGuard 
                      menuPath="/admin/settings/users"
                      requireRemote={false}
                    >
                      <Users />
                    </PermissionGuard>
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              {/* Página dedicada para criação de usuário */}
              <Route path="/admin/settings/users/create" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <PermissionGuard 
                      menuPath="/admin/settings/users"
                      requireRemote={false}
                    >
                      {/* pt-BR/en-US: Dedicated user creation page */}
                      <UserCreate />
                    </PermissionGuard>
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/settings/metrics" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <PermissionGuard required="settings.metrics.view">
                      <Metrics />
                    </PermissionGuard>
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/metrics-dashboard" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <PermissionGuard required="settings.metrics.view">
                      <MetricsDashboard />
                    </PermissionGuard>
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/settings/user-profiles" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <UserProfiles />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/settings/cupom-desconto" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <CupomDesconto />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/settings/cupom-desconto/create" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <CupomDescontoCreate />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/settings/cupom-desconto/:id" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <CupomDescontoView />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/settings/cupom-desconto/:id/edit" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <CupomDescontoEdit />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/settings/system" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <PermissionGuard 
                      required="settings.system.view" 
                      menuPath="/admin/settings/system"
                      requireRemote={false}
                    >
                      <SystemSettings />
                    </PermissionGuard>
                  </AppLayout>
                </AdminProtectedRoute>
              } />

              {/* Financeiro */}
              <Route path="/admin/financial" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <PermissionGuard 
                      required="financial.view" 
                      menuPath="/admin/financial"
                      requireRemote={false}
                    >
                      <Financial />
                    </PermissionGuard>
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/financial/categories" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <PermissionGuard 
                      required="financial.categories.view" 
                      menuPath="/admin/financial/categories"
                      requireRemote={false}
                    >
                      <FinancialCategories />
                    </PermissionGuard>
                  </AppLayout>
                </AdminProtectedRoute>
              } />

              {/**
               * Points Admin routes removed
               * pt-BR: Rotas de administração de pontos desativadas temporariamente para
               *        impedir a tentativa de carregar módulos ausentes.
               * en-US: Points admin routes temporarily disabled to prevent loading
               *        missing modules.
               */}

              {/* Ordens de Serviço */}
              <Route path="/admin/service-orders" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <ServiceOrders />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/service-orders/quick-create" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <QuickCreateServiceOrder />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/service-orders/create" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <CreateServiceOrder />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/service-orders/update/:id" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <UpdateServiceOrder />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/service-orders/show/:id" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <ShowServiceOrder />
                  </AppLayout>
                </AdminProtectedRoute>
              } />

              {/* Salão / Agendamentos */}
              <Route path="/admin/salon/appointments" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <PermissionGuard
                      required="salon.appointments.view"
                      menuPath="/admin/salon/appointments"
                      requireRemote={false}
                    >
                      <SalonAppointments />
                    </PermissionGuard>
                  </AppLayout>
                </AdminProtectedRoute>
              } />

              {/* WhatsApp / Atendimento */}
              <Route path="/admin/whatsapp" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <WhatsappConnections />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/whatsapp/atendimento" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <WhatsappChatInbox />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/whatsapp/atendimento/:code" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <WhatsappChatInbox />
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/whatsapp/agentes" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <AiAgentsPage />
                  </AppLayout>
                </AdminProtectedRoute>
              } />

              {/* Estoque */}
              <Route path="/admin/estoque" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <PermissionGuard
                      required="salon.stock.view"
                      menuPath="/admin/estoque"
                      requireRemote={false}
                    >
                      <Inventory />
                    </PermissionGuard>
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/estoque/create" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <PermissionGuard
                      required="salon.stock.create"
                      menuPath="/admin/estoque/create"
                      requireRemote={false}
                    >
                      <StockEntryCreate />
                    </PermissionGuard>
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/estoque/movements" element={
                <AdminProtectedRoute>
                  <AppLayout>
                    <PermissionGuard
                      required="salon.stock.view"
                      menuPath="/admin/estoque/movements"
                      requireRemote={false}
                    >
                      <StockMovementsPage />
                    </PermissionGuard>
                  </AppLayout>
                </AdminProtectedRoute>
              } />
              <Route path="/agendar" element={<PublicBooking />} />

              {/* SaaS Management */}
              <Route path="/admin/saas" element={
                <AdminProtectedRoute>
                  <SaasPermissionGuard>
                    <AppLayout>
                      <SaasDashboard />
                    </AppLayout>
                  </SaasPermissionGuard>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/saas/plans" element={
                <AdminProtectedRoute>
                  <SaasPermissionGuard>
                    <AppLayout>
                      <SaasPlans />
                    </AppLayout>
                  </SaasPermissionGuard>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/saas/subscriptions" element={
                <AdminProtectedRoute>
                  <SaasPermissionGuard>
                    <AppLayout>
                      <SaasSubscriptions />
                    </AppLayout>
                  </SaasPermissionGuard>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/saas/invoices" element={
                <AdminProtectedRoute>
                  <SaasPermissionGuard>
                    <AppLayout>
                      <SaasInvoices />
                    </AppLayout>
                  </SaasPermissionGuard>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/saas/gateway" element={
                <AdminProtectedRoute>
                  <SaasPermissionGuard>
                    <AppLayout>
                      <SaasGatewayConfig />
                    </AppLayout>
                  </SaasPermissionGuard>
                </AdminProtectedRoute>
              } />
              <Route path="/admin/saas/tenants" element={
                <AdminProtectedRoute>
                  <SaasPermissionGuard>
                    <AppLayout>
                      <SaasTenants />
                    </AppLayout>
                  </SaasPermissionGuard>
                </AdminProtectedRoute>
              } />

              {/* Catch-all */}
              <Route path="*" element={<NotFound />} />
            </Routes>
            </Suspense>
          </BrowserRouter>
          </TooltipProvider>
          </UserPrefsProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
    </HelmetProvider>
  );
};

export default App;
