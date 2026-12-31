import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/contexts/AuthContext';
import { useEnrollmentsList } from '@/hooks/enrollments';
import InclusiveSiteLayout from '@/components/layout/InclusiveSiteLayout';
import { BookOpen, Receipt, ShoppingCart, GraduationCap, UserCircle, Play, Video, Search, Award, Loader2 } from 'lucide-react';
import { coursesService } from '@/services/coursesService';
import { publicCoursesService } from '@/services/publicCoursesService';
import { useToast } from '@/hooks/use-toast';
import { certificatesService } from '@/services/certificatesService';
import { getInstitutionWhatsApp } from '@/lib/branding';
import { getAccessValidityState } from '@/lib/enrollmentAccess';
import { getCertificateEligibility } from '@/lib/certificateEligibility';
import { generateCertificatePdf } from '@/lib/certificates/generateCertificatePdf';
import { videoTipsService, VideoTip } from '@/services/videoTipsService';
import VideoTipModal from '@/components/school/VideoTipModal';
import { Input } from '@/components/ui/input';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useDebounce } from 'use-debounce';
import { useEffect, useRef } from 'react';

/**
 * StudentArea
 * pt-BR: Área do aluno EAD com visão das matrículas, progresso e acesso rápido aos cursos.
 * en-US: EAD student area showing enrollments, progress and quick access to courses.
 */
export default function StudentArea() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();

  /**
   * Local state for quick filters
   * pt-BR: Estado de filtros rápidos: status e turma.
   * en-US: Quick filter state: status and class.
   */
  const [statusFilter, setStatusFilter] = useState<'todos' | 'em_andamento' | 'concluido'>('todos');
  const [turmaFilter, setTurmaFilter] = useState<string | 'todas'>('todas');
  const [selectedTip, setSelectedTip] = useState<VideoTip | null>(null);
  const [searchTip, setSearchTip] = useState('');
  const [activeCategoryFilter, setActiveCategoryFilter] = useState('Todas');
  /**
   * activeCategory
   * pt-BR: Categoria de visualização: matriculado (mat) ou interesse (int).
   * en-US: Viewing category: enrolled (mat) or interested (int).
   */
  const [activeCategory, setActiveCategory] = useState<'mat' | 'int'>('mat');
  /**
   * viewMode
   * pt-BR: Modo de exibição da lista de cursos: grade ou lista.
   * en-US: Courses list view mode: grid or list.
   */
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [downloadingCertId, setDownloadingCertId] = useState<string | null>(null);

  /**
   * handleDownloadCertificate
   * pt-BR: Gera e baixa o certificado em PDF para a matrícula concluída/elegível.
   * en-US: Generates and downloads the PDF certificate for the concluded/eligible enrollment.
   */
  async function handleDownloadCertificate(enroll: any) {
    const enrId = enroll?.id || enroll?.id_matricula || enroll?.matricula_id;
    const certUrl = (enroll?.preferencias || {})?.certificate_url;
    if (!enrId) {
      if (certUrl) {
        window.open(certUrl, '_blank');
        return;
      }
      toast({
        title: 'Matrícula inválida',
        description: 'Não foi possível identificar sua matrícula para gerar o certificado.',
        variant: 'destructive',
      });
      return;
    }

    const key = String(enrId);
    setDownloadingCertId(key);
    try {
      const studentName = String(
        (user as any)?.name || (user as any)?.nome || enroll?.cliente_nome || enroll?.student_name || 'Aluno'
      );
      const studentId = user?.id ? String(user.id) : undefined;
      const courseConfig = enroll?.curso_config || enroll?.curso?.config || {};
      const duracao = courseConfig?.duracao ?? enroll?.curso_duracao;
      const unidade = courseConfig?.unidade_duracao ?? enroll?.curso_unidade_duracao ?? 'hrs';
      await generateCertificatePdf({
        enrollmentId: enrId,
        studentId,
        studentName,
        courseTitle: resolveCourseTitle(enroll),
        workloadLabel: duracao ? `${duracao} ${unidade}` : (enroll?.carga_horaria || '---'),
        source: 'student_portal',
      });
      toast({
        title: 'Certificado baixado',
        description: 'Seu certificado em PDF foi gerado com sucesso.',
      });
    } catch (err: any) {
      if (certUrl) {
        window.open(certUrl, '_blank');
      } else {
        toast({
          title: 'Falha ao gerar certificado',
          description: String(err?.message || 'Tente novamente em instantes.'),
          variant: 'destructive',
        });
      }
    } finally {
      setDownloadingCertId(null);
    }
  }

  /**
   * openCertificateInternal
   * pt-BR: Navega para a visualização interna do certificado por ID de matrícula.
   * en-US: Navigates to internal certificate view by enrollment ID.
   */
  function openCertificateInternal(enroll: any) {
    const id = String(enroll?.id || '').trim();
    if (!id) return;
    navigate(`/aluno/certificado/${encodeURIComponent(id)}`);
  }

  /**
   * openCertificateExternal
   * pt-BR: Abre a URL salva do certificado (se existir) em nova aba.
   * en-US: Opens the saved certificate URL (if exists) in a new tab.
   */
  function openCertificateExternal(enroll: any) {
    const url = (enroll?.preferencias || {})?.certificate_url;
    if (url) window.open(url, '_blank');
  }

  /**
   * getClientIdFromUser
   * pt-BR: Retorna o id do cliente a partir do usuário logado (aceita id_cliente, client_id, cliente_id).
   * en-US: Returns client id from logged user (accepts id_cliente, client_id, cliente_id).
   */
  const clientId = useMemo(() => {
    const candidates = [
      user?.id,
      (user as any)?.id_cliente,
      (user as any)?.client_id,
      (user as any)?.cliente_id,
    ];
    for (const v of candidates) {
      if (v === undefined || v === null) continue;
      const s = String(v).trim();
      if (s !== '' && s !== '0') return s;
    }
    return undefined;
  }, [user]);

  /**
   * useEnrollmentsList
   * pt-BR: Busca matrículas do aluno. O serviço inclui `situacao=mat` por padrão.
   * en-US: Fetches student enrollments. Service includes `situacao=mat` by default.
   */
  const { data: enrollmentsResp, isLoading, error } = useEnrollmentsList(
    { page: 1, per_page: 50, id_cliente: clientId, public: '1', situacao: activeCategory } as any,
    { enabled: !!clientId, staleTime: 5 * 60 * 1000 }
  );

  /**
   * Video tips — published tips from the school with infinite scroll and server-side search
   * pt-BR: Busca dicas em vídeo publicadas pela escola com scroll infinito e busca no servidor.
   * en-US: Fetches published video tips from the school with infinite scroll and server-side search.
   */
  const [debouncedSearchTip] = useDebounce(searchTip, 500);

  const {
    data: infiniteTipsData,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading: isLoadingTips,
  } = useInfiniteQuery({
    queryKey: ['student', 'video-tips', debouncedSearchTip, activeCategoryFilter],
    queryFn: ({ pageParam = 1 }) => 
      videoTipsService.getStudentTips({ 
        page: pageParam as number, 
        per_page: 12, 
        search: debouncedSearchTip,
        category: activeCategoryFilter
      }),
    getNextPageParam: (lastPage) => {
      const current = lastPage.current_page || lastPage.meta?.current_page;
      const last = lastPage.last_page || lastPage.meta?.last_page;
      return current < last ? current + 1 : undefined;
    },
    initialPageParam: 1,
    staleTime: 5 * 60 * 1000,
  });

  const observerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!observerRef.current || !hasNextPage || isFetchingNextPage) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          fetchNextPage();
        }
      },
      { threshold: 0.1 }
    );

    observer.observe(observerRef.current);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const { videoTips, categories } = useMemo(() => {
    const pages = infiniteTipsData?.pages ?? [];
    const list = pages.flatMap(page => page.data ?? page.items ?? []) as VideoTip[];
    
    // Extrai categorias únicas (idealmente viria de um endpoint separado, mas mantendo lógica original)
    // Para garantir que todas as categorias apareçam, poderíamos ter um fetch separado,
    // mas aqui extraímos do que foi carregado até agora.
    const cats = ['Todas', ...Array.from(new Set(
      list.map(t => (t.config as any)?.category).filter(Boolean) as string[]
    ))];

    return { videoTips: list, categories: cats };
  }, [infiniteTipsData]);

  /**
   * normalizeEnrollments
   * pt-BR: Normaliza resposta paginada em um array simples.
   * en-US: Normalizes paginated response into a plain array.
   */
  const enrollments = useMemo(() => {
    // Cast to any to handle cases where items might be used in pagination instead of data
    const resp = enrollmentsResp as any;
    const arr = (resp?.data || resp?.items || []) as any[];
    return Array.isArray(arr) ? arr : [];
  }, [enrollmentsResp]);

  /**
   * resolveTurmaId
   * pt-BR: Resolve id de turma a partir de campos comuns.
   * en-US: Resolves class id from common fields.
   */
  function resolveTurmaId(enroll: any): string | number | undefined {
    const candidates = [enroll?.id_turma, enroll?.turma_id, enroll?.idTurma];
    for (const v of candidates) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) return n;
      if (v && typeof v === 'string' && v.trim() !== '') return v;
    }
    return undefined;
  }

  /**
   * resolveTurmaName
   * pt-BR: Resolve nome da turma, se disponível.
   * en-US: Resolves class name, if available.
   */
  function resolveTurmaName(enroll: any): string | undefined {
    const candidates = [enroll?.turma_nome, enroll?.class_name, enroll?.nome_turma];
    for (const v of candidates) {
      if (typeof v === 'string' && v.trim() !== '') return v.trim();
    }
    return undefined;
  }

  /**
   * uniqueTurmas
   * pt-BR: Lista única de turmas presentes nas matrículas para filtro.
   * en-US: Unique list of classes present in enrollments for filtering.
   */
  const uniqueTurmas = useMemo(() => {
    const map = new Map<string, { id: string; name?: string }>();
    for (const e of enrollments) {
      const tid = resolveTurmaId(e);
      if (tid === undefined || tid === null) continue;
      const idStr = String(tid);
      if (!map.has(idStr)) {
        map.set(idStr, { id: idStr, name: resolveTurmaName(e) });
      }
    }
    return Array.from(map.values());
  }, [enrollments]);

  /**
   * filteredEnrollments
   * pt-BR: Aplica filtros de status e turma ao array de matrículas.
   * en-US: Applies status and class filters to the enrollments array.
   */
  const filteredEnrollments = useMemo(() => {
    const normalize = (s: any) => String(s || '').toLowerCase();
    return enrollments.filter((e) => {
      const statusRaw = normalize(e?.status || e?.situacao);
      const turmaId = resolveTurmaId(e);
      const matchesStatus =
        statusFilter === 'todos' ||
        (statusFilter === 'em_andamento' && (statusRaw.includes('andamento') || statusRaw.includes('in_progress')))
        || (statusFilter === 'concluido' && (statusRaw.includes('conclu') || statusRaw.includes('completed')));
      const matchesTurma = turmaFilter === 'todas' || String(turmaId) === String(turmaFilter);
      return matchesStatus && matchesTurma;
    });
  }, [enrollments, statusFilter, turmaFilter]);

  /**
   * resolveCourseId
   * pt-BR: Resolve o id numérico do curso associado a uma matrícula.
   * en-US: Resolves numeric course id associated to an enrollment.
   */
  function resolveCourseId(enroll: any): number | undefined {
    const candidates = [enroll?.id_curso, enroll?.course_id, enroll?.curso_id];
    for (const v of candidates) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) return n;
    }
    return undefined;
  }

  /**
   * resolveCourseTitle
   * pt-BR: Resolve o título do curso a partir de campos comuns na matrícula.
   * en-US: Resolves course title from common fields on enrollment.
   */
  function resolveCourseTitle(enroll: any): string {
    return (
      String(enroll?.course_name || enroll?.curso_nome || enroll?.name || '').trim() ||
      `Curso ${String(resolveCourseId(enroll) || enroll?.id || '')}`
    );
  }

  /**
   * resolveProgress
   * pt-BR: Resolve progresso (0–100) com base em campos opcionais.
   * en-US: Resolves progress (0–100) based on optional fields.
   */
  function resolveProgress(enroll: any): number {
    const candidates = [
      (enroll?.preferencias || {})?.progress,
      (enroll?.config || {})?.progress,
      enroll?.progress,
    ];
    for (const v of candidates) {
      const n = Number(v);
      if (Number.isFinite(n) && n >= 0 && n <= 100) return n;
    }
    return 0;
  }

  /**
   * handleContinueCourse
   * pt-BR: Navega para a página de consumo do curso do aluno.
   * en-US: Navigates to the student course consumption page.
   */
  function handleContinueCourse(enroll: any) {
    ensureCourseSlug(enroll).then((slug) => {
      if (!slug) return;
      navigate(`/aluno/cursos/${String(slug)}`);
    });
  }

  /**
   * handleViewInterestedCourse
   * pt-BR: Visualiza curso de interesse (não matriculado).
   * en-US: View interested course (not enrolled).
   */
  function handleViewInterestedCourse(enroll: any) {
    ensureCourseSlug(enroll).then((slug) => {
      if (!slug) return;
      navigate(`/aluno/cursos/${String(slug)}`);
    });
  }

  /**
   * renderQuickCards
   * pt-BR: Renderiza cards de acesso rápido e resumo do painel do aluno.
   * en-US: Renders quick access and summary cards on the student dashboard.
   */
  function renderQuickCards() {
    const coursesCount = Array.isArray(enrollments) ? enrollments.length : 0;
    const userName = String(user?.name || 'Aluno');
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {/* Meus cursos */}
        <Card className="hover:shadow-md hover:border-violet-300 dark:hover:border-violet-700 transition-all cursor-pointer" onClick={() => navigate('/aluno/cursos')}>
          <CardHeader className="pb-2">
            <div className="flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-violet-600 dark:text-violet-400" />
              <CardTitle className="text-base">Meus cursos</CardTitle>
            </div>
            <CardDescription>Cursos matriculados</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between">
              <div className="text-2xl font-semibold">{coursesCount}</div>
              <Button size="sm" variant="outline">Abrir</Button>
            </div>
          </CardContent>
        </Card>

        {/* Minhas faturas */}
        <Card className="hover:shadow-md hover:border-violet-300 dark:hover:border-violet-700 transition-all cursor-pointer" onClick={() => navigate('/aluno/faturas')}>
          <CardHeader className="pb-2">
            <div className="flex items-center gap-2">
              <Receipt className="w-5 h-5 text-violet-600 dark:text-violet-400" />
              <CardTitle className="text-base">Minhas faturas</CardTitle>
            </div>
            <CardDescription>Resumo financeiro</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between">
              <div className="text-2xl font-semibold">—</div>
              <Button size="sm" variant="outline">Abrir</Button>
            </div>
          </CardContent>
        </Card>

        {/* Meus pedidos */}
        <Card className="hover:shadow-md hover:border-violet-300 dark:hover:border-violet-700 transition-all cursor-pointer" onClick={() => navigate('/aluno/pedidos')}>
          <CardHeader className="pb-2">
            <div className="flex items-center gap-2">
              <ShoppingCart className="w-5 h-5 text-violet-600 dark:text-violet-400" />
              <CardTitle className="text-base">Meus pedidos</CardTitle>
            </div>
            <CardDescription>Vendas/OS vinculadas</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between">
              <div className="text-2xl font-semibold">—</div>
              <Button size="sm" variant="outline">Abrir</Button>
            </div>
          </CardContent>
        </Card>

        {/* Minhas notas */}
        <Card className="hover:shadow-md hover:border-violet-300 dark:hover:border-violet-700 transition-all cursor-pointer" onClick={() => navigate('/aluno/notas')}>
          <CardHeader className="pb-2">
            <div className="flex items-center gap-2">
              <GraduationCap className="w-5 h-5 text-violet-600 dark:text-violet-400" />
              <CardTitle className="text-base">Minhas notas</CardTitle>
            </div>
            <CardDescription>Média e avaliações</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between">
              <div className="text-2xl font-semibold">—</div>
              <Button size="sm" variant="outline">Abrir</Button>
            </div>
          </CardContent>
        </Card>

        {/* Perfil */}
        <Card className="hover:shadow-md hover:border-violet-300 dark:hover:border-violet-700 transition-all cursor-pointer" onClick={() => navigate('/aluno/perfil')}>
          <CardHeader className="pb-2">
            <div className="flex items-center gap-2">
              <UserCircle className="w-5 h-5 text-violet-600 dark:text-violet-400" />
              <CardTitle className="text-base">Perfil</CardTitle>
            </div>
            <CardDescription>{userName}</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between">
              <div className="text-2xl font-semibold">—</div>
              <Button size="sm" variant="outline">Abrir</Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  /**
   * renderEnrollmentCard
   * pt-BR: Card de curso matriculado com progresso e ação continuar.
   * en-US: Enrolled course card with progress and continue action.
   */
  function renderEnrollmentCard(enroll: any) {
    const title = resolveCourseTitle(enroll);
    const progress = resolveProgress(enroll);
    const status = String(enroll?.status || enroll?.situacao || '').trim();
    const hasCertificate = Boolean((enroll?.preferencias || {})?.certificate_url);
    const coverUrl = resolveCoverUrl(enroll);
    const accessState = activeCategory === 'mat' ? getAccessValidityState(enroll?.validade_acesso) : null;
    const isExpired = accessState?.status === 'expired';
    const isExpiringSoon = accessState?.status === 'expiring_soon' && accessState.daysRemaining !== null && accessState.daysRemaining <= 15;
    const isConcluded = status.toLowerCase().includes('conclu');
    const certEligibility = getCertificateEligibility(
      enroll?.curso_config || enroll?.curso?.config,
      Number(enroll?.progresso ?? progress),
      isConcluded
    );
    const canDownloadCert = (certEligibility.isEligible || hasCertificate) && !isExpired;
    const enrKey = String(enroll?.id || enroll?.id_matricula || enroll?.matricula_id || '');
    const isDownloadingThisCert = Boolean(enrKey && downloadingCertId === enrKey);

    return (
      <Card key={String(enroll?.id || Math.random())} className="hover:shadow-sm transition-shadow">
        {viewMode === 'grid' && (
          <div className="w-full h-36 bg-muted overflow-hidden">
            {coverUrl ? (
              <img src={coverUrl} alt={title} className="w-full h-36 object-cover" />
            ) : (
              <div className="w-full h-36 flex items-center justify-center text-muted-foreground">Sem capa</div>
            )}
          </div>
        )}
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-lg">{title}</CardTitle>
            {status && <Badge variant="outline">{status}</Badge>}
          </div>
          <CardDescription>Matrícula • acesso ao conteúdo do curso</CardDescription>
          {isExpired && accessState?.formattedDate && (
            <Badge className="mt-1 w-fit bg-red-100 text-red-700 border border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-900/60 text-[10px] font-bold">
              Acesso expirado em {accessState.formattedDate}
            </Badge>
          )}
          {!isExpired && isExpiringSoon && accessState?.formattedDate && (
            <Badge className="mt-1 w-fit bg-amber-100 text-amber-800 border border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-900/60 text-[10px] font-bold">
              Acesso até {accessState.formattedDate}
            </Badge>
          )}
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {activeCategory === 'mat' ? (
              <>
                <div className="w-full bg-muted h-2 rounded">
                  <div className="bg-primary h-2 rounded" style={{ width: `${progress}%` }} />
                </div>
                <div className="text-xs text-muted-foreground">Progresso: {progress}%</div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant={isExpired ? 'destructive' : 'default'}
                    onClick={() => handleContinueCourse(enroll)}
                  >
                    {isExpired ? 'Acesso expirado' : 'Continuar curso'}
                  </Button>
                  {canDownloadCert && (
                    <Button
                      size="sm"
                      disabled={isDownloadingThisCert}
                      className="bg-amber-500 hover:bg-amber-600 text-white font-semibold gap-1.5"
                      onClick={() => handleDownloadCertificate(enroll)}
                    >
                      {isDownloadingThisCert ? (
                        <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Gerando...</>
                      ) : (
                        <><Award className="h-3.5 w-3.5" /> Baixar Certificado</>
                      )}
                    </Button>
                  )}
                </div>
              </>
            ) : (
              <div className="flex gap-2">
                <Button size="sm" onClick={() => handleViewInterestedCourse(enroll)}>Ver curso</Button>
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    );
  }

  /**
   * resolveCoverUrl
   * pt-BR: URL da capa do curso, lendo exclusivamente `config.cover.url`.
   * en-US: Course cover URL, reading exclusively `config.cover.url`.
   */
  function resolveCoverUrl(enroll: any): string | null {
    const courseCover = String((enroll?.curso || enroll?.course)?.config?.cover?.url || '').trim();
    if (courseCover) return courseCover;
    const prefsCover = String((enroll?.preferencias || {})?.config?.cover?.url || '').trim();
    if (prefsCover) return prefsCover;
    return null;
  }

  /**
   * resolveCourseSlug
   * pt-BR: Resolve o slug/token do curso a partir da matrícula.
   * en-US: Resolves course slug/token from the enrollment record.
   */
  function resolveCourseSlug(enroll: any): string | undefined {
    const c = enroll?.curso || enroll?.course || {};
    const candidates = [c?.slug, c?.token, enroll?.slug, enroll?.token, enroll?.curso_slug, enroll?.course_slug];
    for (const v of candidates) {
      const s = String(v || '').trim();
      if (s) return s;
    }
    return undefined;
  }

  /**
   * ensureCourseSlug
   * pt-BR: Garante o slug do curso, buscando detalhes por ID quando necessário.
   * en-US: Ensures the course slug, fetching details by ID when needed.
   */
  async function ensureCourseSlug(enroll: any): Promise<string | undefined> {
    const direct = resolveCourseSlug(enroll);
    if (direct) return direct;
    const id = resolveCourseId(enroll);
    if (!id) return undefined;
    try {
      const course = await coursesService.getBySlug(String(id));
      const slug = String((course as any)?.slug || (course as any)?.token || '').trim();
      if (slug) return slug;
    } catch (err) {
      return undefined;
    }
    // Fallback público por ID
    try {
      const coursePublic = await publicCoursesService.getById(String(id));
      const slugPublic = String((coursePublic as any)?.slug || (coursePublic as any)?.token || '').trim();
      if (slugPublic) return slugPublic;
    } catch {}
    return undefined;
  }

  return (
    <>
    <InclusiveSiteLayout>
      <div className="container mx-auto p-6 space-y-8">
        {/* Header Personalizado (Banner) */}
        <div 
          className="relative overflow-hidden rounded-2xl p-8 shadow-lg text-white"
          style={{
            background: 'linear-gradient(to right, hsl(var(--primary)), var(--gradient-to, hsl(var(--primary-hover, var(--primary)))))'
          }}
        >
          <div className="relative z-10 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
            <div>
              <h1 className="text-3xl font-bold tracking-tight text-white mb-2">Olá, {user?.name?.split(' ')[0]}! 👋</h1>
              <p className="text-primary-foreground/90 text-lg font-light">Bem-vindo de volta ao seu painel de estudos.</p>
            </div>
            <div className="flex gap-2">
              <Button onClick={() => navigate('/aluno/cursos')} className="bg-white/20 hover:bg-white/30 text-white border border-white/20 backdrop-blur-sm transition-all shadow-sm">
                <BookOpen className="mr-2 h-4 w-4" /> 
                Meus Cursos
              </Button>
            </div>
          </div>
          {/* Background decoration */}
          <div className="absolute top-0 right-0 -mt-10 -mr-10 h-64 w-64 rounded-full bg-white/10 blur-3xl pointer-events-none"></div>
          <div className="absolute bottom-0 left-0 -mb-10 -ml-10 h-40 w-40 rounded-full bg-black/10 blur-2xl pointer-events-none"></div>
        </div>

        {/* Acesso rápido / Resumo */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Meus cursos */}
            <Card className="hover:shadow-lg hover:border-violet-300 dark:hover:border-violet-700 transition-all cursor-pointer group bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-white/20 dark:border-slate-800" onClick={() => navigate('/aluno/cursos')}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <div className="p-2 bg-violet-100 dark:bg-violet-900/30 rounded-lg group-hover:scale-110 transition-transform">
                    <BookOpen className="w-5 h-5 text-violet-600 dark:text-violet-400" />
                  </div>
                  <span className="text-2xl font-bold">{filteredEnrollments.length}</span>
                </div>
                <CardTitle className="text-sm font-medium text-muted-foreground mt-2">Cursos Matriculados</CardTitle>
              </CardHeader>
            </Card>

            {/* Minhas faturas */}
            <Card className="hover:shadow-lg hover:border-blue-300 dark:hover:border-blue-700 transition-all cursor-pointer group bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-white/20 dark:border-slate-800" onClick={() => navigate('/aluno/faturas')}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <div className="p-2 bg-blue-100 dark:bg-blue-900/30 rounded-lg group-hover:scale-110 transition-transform">
                    <Receipt className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                  </div>
                  <span className="text-2xl font-bold">—</span>
                </div>
                <CardTitle className="text-sm font-medium text-muted-foreground mt-2">Faturas em Aberto</CardTitle>
              </CardHeader>
            </Card>

            {/* Meus pedidos */}
            <Card className="hover:shadow-lg hover:border-emerald-300 dark:hover:border-emerald-700 transition-all cursor-pointer group bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-white/20 dark:border-slate-800" onClick={() => navigate('/aluno/pedidos')}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                    <div className="p-2 bg-emerald-100 dark:bg-emerald-900/30 rounded-lg group-hover:scale-110 transition-transform">
                    <ShoppingCart className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <span className="text-2xl font-bold">—</span>
                </div>
                <CardTitle className="text-sm font-medium text-muted-foreground mt-2">Meus Pedidos</CardTitle>
              </CardHeader>
            </Card>

            {/* Perfil */}
            <Card className="hover:shadow-lg hover:border-amber-300 dark:hover:border-amber-700 transition-all cursor-pointer group bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-white/20 dark:border-slate-800" onClick={() => navigate('/aluno/perfil')}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <div className="p-2 bg-amber-100 dark:bg-amber-900/30 rounded-lg group-hover:scale-110 transition-transform">
                    <UserCircle className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                  </div>
                  <Button variant="ghost" size="icon" className="h-8 w-8 -mr-2 text-muted-foreground">
                       <span className="sr-only">Editar</span>
                       <span className="text-xs">Editar</span>
                  </Button>
                </div>
                <CardTitle className="text-sm font-medium text-muted-foreground mt-2">Meu Perfil</CardTitle>
              </CardHeader>
            </Card>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Coluna Principal - Cursos */}
            <div className="lg:col-span-2 space-y-6">
                <div className="flex items-center justify-between">
                   <h2 className="text-xl font-semibold text-slate-800 dark:text-slate-100">Continuar Estudando</h2>
                   {/* Filtros poderiam vir aqui */}
                </div>
                
                {filteredEnrollments.length === 0 ? (
                    <Card className="bg-slate-50 dark:bg-slate-900/40 border-dashed dark:border-slate-800">
                       <CardContent className="flex flex-col items-center justify-center py-12 text-center">
                          <BookOpen className="h-12 w-12 text-slate-300 dark:text-slate-700 mb-4" />
                          <h3 className="text-lg font-medium text-slate-900 dark:text-slate-100">Nenhum curso em andamento</h3>
                          <p className="text-slate-500 dark:text-slate-400 max-w-sm mt-2">Você ainda não iniciou nenhum curso ou não possui matrículas ativas.</p>
                          <Button className="mt-6" onClick={() => navigate('/cursos')}>Explorar Cursos</Button>
                       </CardContent>
                    </Card>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {filteredEnrollments.map((enroll) => renderEnrollmentCard(enroll))}
                    </div>
                )}
                
                
                {/* Certificados */}
                 <div className="pt-8">
                   <h2 className="text-xl font-semibold text-slate-800 dark:text-slate-100 mb-4">Certificados Disponíveis</h2>
                   <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {(() => {
                        const eligibleCertificates = enrollments.filter((e) => {
                          const status = String(e?.status || e?.situacao || '').toLowerCase();
                          const hasUrl = Boolean((e?.preferencias || {})?.certificate_url);
                          const accessState = getAccessValidityState(e?.validade_acesso);
                          if (accessState.status === 'expired') return false;
                          const eligibility = getCertificateEligibility(
                            e?.curso_config || e?.curso?.config,
                            Number(e?.progresso ?? resolveProgress(e)),
                            status.includes('conclu')
                          );
                          return eligibility.isEligible || hasUrl;
                        });

                        if (eligibleCertificates.length === 0) {
                          return (
                            <p className="text-sm text-muted-foreground col-span-full">Nenhum certificado disponível ainda.</p>
                          );
                        }

                        return eligibleCertificates.map((e) => {
                          const title = resolveCourseTitle(e);
                          const enrKey = String(e?.id || e?.id_matricula || e?.matricula_id || '');
                          const isDownloadingThis = Boolean(enrKey && downloadingCertId === enrKey);

                          return (
                            <Card key={e.id} className="border-l-4 border-l-amber-400">
                              <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div className="min-w-0">
                                  <div className="font-medium line-clamp-2" title={title}>{title}</div>
                                  <div className="text-xs text-muted-foreground mt-1">Certificado disponível para download em PDF</div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <Button
                                    size="sm"
                                    disabled={isDownloadingThis}
                                    className="bg-amber-500 hover:bg-amber-600 text-white font-semibold gap-1.5"
                                    onClick={() => handleDownloadCertificate(e)}
                                  >
                                    {isDownloadingThis ? (
                                      <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Gerando...</>
                                    ) : (
                                      <><Award className="h-3.5 w-3.5" /> Baixar PDF</>
                                    )}
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => openCertificateInternal(e)}
                                    title="Visualizar Certificado"
                                  >
                                    Visualizar
                                  </Button>
                                </div>
                              </CardContent>
                            </Card>
                          );
                        });
                      })()}
                   </div>
                 </div>

                  {/* Dicas em Vídeo - Seção Central */}
                  <div className="pt-10">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
                      <div className="flex items-center gap-3">
                        <div className="p-2 bg-violet-100 dark:bg-violet-900/30 rounded-lg">
                          <Video className="w-5 h-5 text-violet-600 dark:text-violet-400" />
                        </div>
                        <h2 className="text-xl font-semibold text-slate-800 dark:text-slate-100">Dicas em Vídeo</h2>
                      </div>
                      
                      {/* Busca de vídeos */}
                      <div className="relative w-full sm:w-64">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                        <Input
                          placeholder="Buscar dicas…"
                          className="pl-9 h-9 text-sm bg-white/50 dark:bg-slate-900/50 backdrop-blur-sm border-slate-200 dark:border-slate-800 dark:text-slate-100"
                          value={searchTip}
                          onChange={(e) => setSearchTip(e.target.value)}
                        />
                      </div>
                    </div>

                    {/* Filtros de Categoria */}
                    {categories.length > 2 && (
                      <div className="flex flex-wrap gap-2 mb-6">
                        {categories.map((cat) => (
                          <Button
                            key={cat}
                            variant={activeCategoryFilter === cat ? 'default' : 'outline'}
                            size="sm"
                            className="rounded-full h-8 px-4 text-xs"
                            onClick={() => setActiveCategoryFilter(cat)}
                          >
                            {cat}
                          </Button>
                        ))}
                      </div>
                    )}

                    {videoTips.length === 0 && !isLoadingTips ? (
                      <div className="bg-slate-50/50 dark:bg-slate-900/20 border border-dashed dark:border-slate-800 rounded-xl py-12 flex flex-col items-center justify-center text-center">
                        <Video className="w-10 h-10 text-slate-300 dark:text-slate-700 mb-3" />
                        <p className="text-slate-500 dark:text-slate-400 text-sm">Nenhum vídeo encontrado para sua busca.</p>
                        {searchTip && (
                          <Button variant="link" size="sm" onClick={() => setSearchTip('')} className="mt-1">
                            Limpar busca
                          </Button>
                        )}
                      </div>
                    ) : (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3 gap-6">
                          {videoTips.map((tip) => (
                            <Card 
                              key={tip.id} 
                              className="overflow-hidden border border-transparent dark:border-slate-800 shadow-sm hover:shadow-md transition-all group cursor-pointer bg-white/80 dark:bg-slate-900/80 backdrop-blur-sm"
                              onClick={() => setSelectedTip(tip)}
                            >
                              <div className="relative aspect-video overflow-hidden bg-slate-100">
                                {tip.thumbnail ? (
                                  <img
                                    src={tip.thumbnail}
                                    alt={tip.title}
                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                                    onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center">
                                    <Video className="w-8 h-8 text-slate-300" />
                                  </div>
                                )}
                                {/* Overlay de Play */}
                                <div className="absolute inset-0 flex items-center justify-center bg-black/10 group-hover:bg-black/30 transition-all">
                                  <div className="w-12 h-12 rounded-full bg-white/90 shadow-xl flex items-center justify-center group-hover:scale-110 transition-transform">
                                    <Play className="w-5 h-5 text-slate-800 ml-0.5" />
                                  </div>
                                </div>
                                {/* Provider Badge */}
                                <span className="absolute top-2 left-2 px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-black/60 text-white backdrop-blur-md">
                                  {tip.provider || 'Vídeo'}
                                </span>
                              </div>
                              <CardContent className="p-4">
                                <h3 className="font-semibold text-sm line-clamp-1 group-hover:text-primary transition-colors">
                                  {tip.title}
                                </h3>
                                {tip.excerpt && (
                                  <p className="text-xs text-muted-foreground line-clamp-2 mt-1.5 leading-relaxed">
                                    {tip.excerpt}
                                  </p>
                                )}
                              </CardContent>
                            </Card>
                          ))}
                        </div>

                        {/* Loader / Observer para scroll infinito */}
                        <div ref={observerRef} className="py-8 flex justify-center">
                          {isFetchingNextPage && (
                            <div className="flex items-center gap-2 text-sm text-muted-foreground animate-pulse">
                              <div className="w-4 h-4 border-2 border-violet-600 border-t-transparent rounded-full animate-spin" />
                              Carregando mais dicas...
                            </div>
                          )}
                          {!hasNextPage && videoTips.length > 0 && (
                            <span className="text-xs text-muted-foreground font-light">
                              Você chegou ao fim das dicas.
                            </span>
                          )}
                        </div>
                      </>
                    )}
                  </div>
            </div>

            {/* Sidebar - Suporte e Outros */}
            <div className="space-y-6">
                <Card>
                    <CardHeader>
                        <CardTitle className="text-lg">Precisa de Ajuda?</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                         <Button variant="outline" className="w-full justify-start" asChild>
                            <a href="mailto:suporte@eadcontrol.com">
                               <div className="bg-blue-100 p-1 rounded mr-3 text-blue-600"><UserCircle className="h-4 w-4"/></div>
                               Falar com Suporte
                            </a>
                         </Button>
                         <Button variant="outline" className="w-full justify-start" asChild>
                            <a target="_blank" href={`https://wa.me/${getInstitutionWhatsApp().replace(/\D/g, '') || '5500000000000'}`}>
                               <div className="bg-green-100 p-1 rounded mr-3 text-green-600"><div className="h-4 w-4 font-bold text-xs flex items-center justify-center">WA</div></div>
                               WhatsApp
                            </a>
                         </Button>
                         <Button variant="outline" className="w-full justify-start" asChild>
                            <a href="/docs/faq">
                               <div className="bg-slate-100 p-1 rounded mr-3 text-slate-600"><BookOpen className="h-4 w-4"/></div>
                               Perguntas Frequentes
                            </a>
                         </Button>
                    </CardContent>
                </Card>

                {/* Banner Promocional ou Aviso */}
                <div className="bg-gradient-to-br from-primary/10 to-primary/5 rounded-xl p-6 border border-primary/10">
                    <h3 className="font-semibold text-primary mb-2">Mantenha seu perfil atualizado</h3>
                    <p className="text-sm text-muted-foreground mb-4">Garanta que seus dados estejam corretos para emissão de certificados.</p>
                    <Button size="sm" onClick={() => navigate('/aluno/perfil')}>Ver meu perfil</Button>
                </div>
            </div>
        </div>
      </div>
    </InclusiveSiteLayout>

    {/* Modal de reprodução de vídeo/dica */}
    {selectedTip && (
      <VideoTipModal
        tip={selectedTip}
        open={!!selectedTip}
        onClose={() => setSelectedTip(null)}
      />
    )}
  </>);
}
