import React, { useMemo, useState } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/contexts/AuthContext';
import { AccountsReceivableTable } from '@/components/financial/AccountsReceivableTable';
import { useToast } from '@/hooks/use-toast';
import { categoriesService } from '@/services/financialService';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { MoreVertical, CheckSquare, Trash2, ExternalLink } from 'lucide-react';
import { 
  ArrowLeft, 
  Settings, 
  Printer, 
  BookOpen, 
  CheckCircle2, 
  TrendingUp, 
  PlayCircle, 
  PauseCircle, 
  Clock, 
  ArrowRight,
  ShieldAlert,
  CreditCard,
  MessageSquare,
  User,
  Calendar,
  Mail,
  Phone,
  Fingerprint,
  UserCog,
  Award,
  GraduationCap,
  LogIn,
  History,
  Activity as ActivityIcon
} from 'lucide-react';
import { 
  Breadcrumb, 
  BreadcrumbList, 
  BreadcrumbItem, 
  BreadcrumbLink, 
  BreadcrumbSeparator, 
  BreadcrumbPage 
} from '@/components/ui/breadcrumb';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";

import { useEnrollment, useUpdateEnrollment } from '@/hooks/enrollments';
import { enrollmentsService } from '@/services/enrollmentsService';
import { useClientById } from '@/hooks/clients';
import { enrollmentSituationsService } from '@/services/enrollmentSituationsService';
import { usersService } from '@/services/usersService';
import { coursesService } from '@/services/coursesService';
import { progressService } from '@/services/progressService';
import commentsService from '@/services/commentsService';
import { currencyRemoveMaskToNumber } from '@/lib/masks/currency';
import { formatDate } from '@/lib/utils';
import { generateCertificatePdf } from '@/lib/certificates/generateCertificatePdf';

// Reusing cards from school module
import BudgetPreview from '@/components/school/BudgetPreview';
import InstallmentPreviewCard from '@/components/school/InstallmentPreviewCard';

export default function EnrollmentView() {
  const [isGeneratingFee, setIsGeneratingFee] = useState(false);
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const location = useLocation();
  const navState = (location?.state || {}) as { returnTo?: string };

  const enrollmentId = id ? Number(id) : undefined;

  // 1. Fetch Enrollment & Relatives
  const { data: enrollment, isLoading: loadingEnroll } = useEnrollment(String(id || ''));

  // Fetch situations list to find "Matriculado" situation
  const { data: situationsData } = useQuery({
    queryKey: ['enrollment_situations', 'list', { per_page: 200 }],
    queryFn: () => enrollmentSituationsService.list({ per_page: 200 } as any),
    staleTime: 10 * 60 * 1000,
  });

  const matriculadoSituationId = useMemo(() => {
    const list = Array.isArray((situationsData as any)?.data) ? (situationsData as any).data : [];
    // Find situation where name/slug/post_name starts with 'mat' (Matriculado)
    const found = list.find((s: any) => {
      const name = String(s?.name || s?.nome || s?.slug || '').toLowerCase();
      return name.startsWith('mat');
    });
    return found?.id ? String(found.id) : '';
  }, [situationsData]);

  const enrollmentSituacao = (enrollment as any)?.situacao || '';
  const enrollmentSituacaoId = (enrollment as any)?.situacao_id || '';
  const isInteressado = useMemo(() => {
    const sit = String(enrollmentSituacao).toLowerCase();
    return sit.includes('interessado') || sit.includes('int');
  }, [enrollmentSituacao]);

  const currentSituationName = useMemo(() => {
    const list = Array.isArray((situationsData as any)?.data) ? (situationsData as any).data : [];
    const sid = String((enrollment as any)?.situacao_id || (enrollment as any)?.situacao || '');
    const found = list.find((s: any) => String(s.id) === sid || String(s.post_name) === sid || String(s.slug) === sid || String(s.name).toLowerCase() === sid.toLowerCase());
    if (found?.name) return found.name;
    if ((enrollment as any)?.situacao_nome) return (enrollment as any).situacao_nome;
    if ((enrollment as any)?.situacao?.name) return (enrollment as any).situacao.name;
    if (typeof (enrollment as any)?.situacao === 'string' && (enrollment as any).situacao.trim() && (enrollment as any).situacao !== '0') return (enrollment as any).situacao;
    return isInteressado ? 'Interessado' : 'Matriculado';
  }, [situationsData, enrollment, isInteressado]);

  // Mutation to confirm enrollment (change situation to Matriculado)
  const confirmEnrollment = useUpdateEnrollment({
    onSuccess: () => {
      toast({ title: 'Sucesso', description: 'Matrícula efetivada com sucesso!' });
      queryClient.invalidateQueries({ queryKey: ['enrollments', 'detail', String(id)] });
    },
    onError: (err: any) => {
      const msg = err?.response?.data?.message || 'Erro ao efetivar matrícula';
      toast({ title: 'Erro', description: msg, variant: 'destructive' });
    },
  });

  const handleGenerateFee = async () => {
    if (!enrollmentId) return;
    try {
      setIsGeneratingFee(true);
      await enrollmentsService.generateEnrollmentFee(String(enrollmentId));
      toast({ title: 'Sucesso', description: 'Cobrança de matrícula gerada com sucesso!' });
      queryClient.invalidateQueries({ queryKey: ['enrollments', 'detail', String(enrollmentId)] });
    } catch (err: any) {
      toast({ title: 'Erro', description: err?.response?.data?.message || 'Falha ao gerar cobrança de matrícula', variant: 'destructive' });
    } finally {
      setIsGeneratingFee(false);
    }
  };

  const handleConfirmEnrollment = () => {
    if (!matriculadoSituationId) {
      toast({ title: 'Erro', description: 'Situação de matriculado não encontrada.', variant: 'destructive' });
      return;
    }
    confirmEnrollment.mutate({
      id: String(id),
      data: { situacao_id: matriculadoSituationId } as any,
    });
  };

  const clientId = useMemo(() => {
    const v = (enrollment as any)?.id_cliente ?? (enrollment as any)?.client_id;
    return v ? String(v) : '';
  }, [enrollment]);

  const { data: client } = useClientById(clientId, { enabled: !!clientId });

  const courseId = useMemo(() => {
    const v = (enrollment as any)?.id_curso ?? (enrollment as any)?.course_id;
    return v ? Number(v) : undefined;
  }, [enrollment]);

  const { data: course } = useQuery({
    queryKey: ['courses', 'byId', courseId],
    queryFn: async () => (courseId ? coursesService.getById(courseId) : null),
    enabled: !!courseId,
    staleTime: 5 * 60 * 1000,
  });

  // 2. Fetch Curriculum & Progress
  const { data: curriculum, isLoading: loadingCurriculum } = useQuery({
    queryKey: ['admin-enrollment-curriculum', enrollmentId],
    enabled: Boolean(enrollmentId),
    queryFn: async () => {
      if (!enrollmentId) return null;
      return progressService.getEnrollmentCurriculum(enrollmentId);
    },
    staleTime: 2 * 60 * 1000,
  });

  // Collect all activity IDs of this course for filtering comments
  const courseActivityIds = useMemo(() => {
    const ids = new Set<number>();
    const mods: any[] = Array.isArray((curriculum as any)?.curriculum) ? (curriculum as any).curriculum : [];
    mods.forEach((m: any) => {
      const acts: any[] = Array.isArray(m?.atividades) ? m.atividades : [];
      acts.forEach((a: any) => {
        if (a?.id || a?.ID) ids.add(Number(a.id || a.ID));
      });
    });
    return ids;
  }, [curriculum]);

  // 3. Fetch Student Comments (using filters for Activities)
  const { data: studentComments, isLoading: loadingComments } = useQuery({
    queryKey: ['admin-student-comments', clientId, courseId],
    enabled: Boolean(clientId),
    queryFn: async () => {
      // Filter by student and type 'Activity'
      const res: any = await commentsService.adminList(undefined, 1, 100, clientId, 'App\\Models\\Activity');
      const allComments = Array.isArray(res?.data) ? res.data : [];
      
      // Client-side filter: only comments belonging to the current course's activities
      return allComments.filter((c: any) => courseActivityIds.has(Number(c.commentable_id)));
    },
  });

  // 4. Fetch Access Logs (Tracking Events)
  const { data: accessLogs, isLoading: loadingLogs } = useQuery({
    queryKey: ['admin-enrollment-logs', clientId],
    enabled: Boolean(clientId),
    queryFn: async () => {
      const res = await usersService.getTrackingEvents({ 
        user_id: clientId, 
        per_page: 50 
      });
      return res?.data || [];
    }
  });

  // 5. Fetch Financial Categories
  const { data: categoriesData } = useQuery({
    queryKey: ['financialCategories'],
    queryFn: () => categoriesService.getAll()
  });
  const categories = categoriesData || [];

  // --- Handlers & Helpers ---

  const handleBack = () => {
    if (navState?.returnTo && typeof navState.returnTo === 'string') {
      navigate(navState.returnTo);
      return;
    }
    navigate('/admin/school/enroll');
  };

  const handlePrint = () => {
    try { window.print(); } catch {}
  };

  /**
   * handleEditClient
   * pt-BR: Navega para a edição do cliente injetando a localização atual no estado
   *        para que o formulário saiba para onde voltar após salvar.
   * en-US: Navigates to client edit injecting current location in state
   *        so the form knows where to return after saving.
   */
  const handleEditClient = () => {
    if (!clientId) return;
    navigate(`/admin/clients/${clientId}/edit`, { 
      state: { 
        from: location 
      } 
    });
  };

  /**
   * handleImpersonate
   * pt-BR: Realiza a personificação do aluno (login como).
   * en-US: Performs student impersonation (login as).
   */
  const handleImpersonate = async () => {
    if (!clientId) return;
    
    try {
      const res = await usersService.impersonate(clientId);
      
      // Salva o token original para "deslogar" depois se necessário
      const originalToken = localStorage.getItem('auth_token');
      if (originalToken) {
        localStorage.setItem('admin_token_snapshot', originalToken);
      }
      
      // Sobrescreve sessão com a do aluno
      localStorage.setItem('auth_token', res.token);
      localStorage.setItem('user_menu', JSON.stringify(res.menu));
      localStorage.setItem('user_data', JSON.stringify(res.user));
      
      toast({ title: 'Acesso Concedido', description: `Você agora está acessando como ${res.user.name}` });
      
      // Redireciona para o painel do aluno ou página do curso específico
      const slug = (course as any)?.slug ?? (course as any)?.url;
      const redirectPath = slug ? `/aluno/cursos/${slug}` : (res.redirect || '/aluno');
      
      // Use window.location.href para forçar o recarregamento total do estado da aplicação (menus, permissões, etc.)
      window.location.href = redirectPath;
      
    } catch (err: any) {
      toast({ 
        title: 'Falha no Acesso', 
        description: err.message || 'Não foi possível acessar a conta do aluno.', 
        variant: 'destructive' 
      });
    }
  };

  /**
   * handleGenerateCertificate
   * pt-BR: Gera certificado usando função compartilhada do sistema.
   * en-US: Generates certificate using the shared system function.
   */
  const handleGenerateCertificate = async () => {
    try {
      await generateCertificatePdf({
        enrollmentId: enrollmentId ?? '',
        studentId: clientId || undefined,
        studentName: clientName || 'Aluno',
        courseTitle: courseTitle || 'Curso',
        workloadLabel: (course as any)?.duracao
          ? `${(course as any).duracao} ${(course as any).unidade_duracao || 'horas'}`
          : '---',
        source: 'admin_panel',
      });
      queryClient.invalidateQueries({ queryKey: ['enrollments', 'detail', String(id)] });
      toast({ title: 'Sucesso', description: 'Certificado gerado com sucesso.' });
    } catch (err) {
      console.error(err);
      toast({ title: 'Erro', description: 'Falha ao gerar o PDF.', variant: 'destructive' });
    }
  };

  const computeValidityDate = (daysStr?: string): string => {
    const days = parseInt(String(daysStr ?? ''), 10);
    if (!Number.isFinite(days) || days <= 0) return '';
    const d = new Date();
    d.setDate(d.getDate() + days);
    return d.toLocaleDateString('pt-BR');
  };

  const formatCurrencyBRL = (value: number): string => {
    try {
      return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value) || 0);
    } catch {
      return `R$ ${(Number(value) || 0).toFixed(2)}`;
    }
  };

  const maskMonetaryDisplay = (raw: string | number | undefined | null): string => {
    const s = String(raw ?? '').trim();
    if (!s) return '';
    const num = currencyRemoveMaskToNumber(s);
    return formatCurrencyBRL(num);
  };

  const computeModulo = (enr: any, cursoTipo: string) => {
    try {
      if (String(cursoTipo) === '4') {
         return enr?.orc?.modulos?.[0] ?? '';
      }
      return enr?.orc?.modulo ?? '';
    } catch {
      return '';
    }
  };

  // --- Derived State ---
  const clientName = client?.name || (client as any)?.nome || (curriculum as any)?.student_name || 'Cliente não identificado';
  const clientPhone = client?.celular || client?.config?.celular || client?.config?.telefone_residencial || '';
  const clientEmail = client?.email || '';
  const clientCpf = client?.cpf || '';
  
  const courseTitle = (course as any)?.titulo || (course as any)?.nome || (curriculum as any)?.course_title || 'Curso não identificado';
  
  const subtotalMasked = useMemo(() => maskMonetaryDisplay((enrollment as any)?.subtotal), [enrollment]);
  const totalMasked = useMemo(() => maskMonetaryDisplay((enrollment as any)?.total), [enrollment]);
  const descontoMasked = useMemo(() => maskMonetaryDisplay((enrollment as any)?.desconto), [enrollment]);
  const validadeDias = useMemo(() => String((enrollment as any)?.validade || '14'), [enrollment]);
  const curso_tipo = String((enrollment as any)?.curso_tipo || '');
  const modulo = computeModulo(enrollment as any, curso_tipo);
  
  const parcelamento = useMemo(() => {
    return ((enrollment as any)?.orc?.parcelamento ?? null) as any;
  }, [enrollment]);

  const hasParcelamento = useMemo(() => {
    if (!parcelamento) return false;
    if (Array.isArray(parcelamento)) return parcelamento.length > 0;
    if (typeof parcelamento === 'object') {
      return Object.keys(parcelamento).length > 0 && 
             (parcelamento.parcelas || parcelamento.valor || parcelamento.total);
    }
    return false;
  }, [parcelamento]);

  const isActive = useMemo(() => {
    return (enrollment as any)?.ativo === 's' || (enrollment as any)?.ativo === 1;
  }, [enrollment]);



  // Progress Calculations
  const { total, completed, percent } = useMemo(() => {
    const mods: any[] = Array.isArray((curriculum as any)?.curriculum) ? (curriculum as any).curriculum : [];
    let t = 0; let c = 0;
    mods.forEach((m: any) => {
      const acts: any[] = Array.isArray(m?.atividades) ? m.atividades : [];
      acts.forEach((a: any) => { t += 1; if (a?.completed) c += 1; });
    });
    const pct = t > 0 ? Math.round((c / t) * 100) : 0;
    return { total: t, completed: c, percent: pct };
  }, [curriculum]);

  const nextActivityTitle = useMemo(() => {
    const mods: any[] = Array.isArray((curriculum as any)?.curriculum) ? (curriculum as any).curriculum : [];
    const acts: any[] = [];
    mods.forEach((m: any) => {
      const arr = Array.isArray(m?.atividades) ? m.atividades : [];
      arr.forEach((a: any) => acts.push({ m, a }));
    });
    const resume = acts.find((it) => Boolean(it.a?.needs_resume) && !Boolean(it.a?.completed));
    const firstPending = acts.find((it) => !Boolean(it.a?.completed));
    const chosen = resume || firstPending;
    return chosen ? String(chosen.a?.titulo || chosen.a?.title || '') : '';
  }, [curriculum]);

  // Pace/Health Calculation
  const paceInfo = useMemo(() => {
    if (!enrollment || percent === undefined) return null;
    
    const startStr = (enrollment as any)?.data_matricula || (enrollment as any)?.created_at;
    if (!startStr) return null;
    
    const start = new Date(startStr);
    const now = new Date();
    
    const validade = Number((enrollment as any)?.validade);
    const totalDays = isNaN(validade) || validade <= 0 ? 365 : validade;
    
    const elapsedMs = now.getTime() - start.getTime();
    const elapsedDays = Math.max(0, Math.floor(elapsedMs / (1000 * 60 * 60 * 24)));
    
    const expectedProgress = Math.min(100, (elapsedDays / totalDays) * 100);
    const diff = percent - expectedProgress;
    
    let status: 'ideal' | 'ahead' | 'behind' | 'critical' = 'ideal';
    let label = 'No Ritmo';
    let color = 'text-emerald-600';
    let bgColor = 'bg-emerald-50';
    let icon = CheckCircle2;

    if (diff < -20) {
      status = 'critical';
      label = 'Ritmo Crítico';
      color = 'text-red-600';
      bgColor = 'bg-red-50';
      icon = ShieldAlert;
    } else if (diff < -5) {
      status = 'behind';
      label = 'Atrasado';
      color = 'text-amber-600';
      bgColor = 'bg-amber-50';
      icon = Clock;
    } else if (diff > 15) {
      status = 'ahead';
      label = 'Acelerado';
      color = 'text-blue-600';
      bgColor = 'bg-blue-50';
      icon = TrendingUp;
    }

    return {
      expectedProgress: Math.round(expectedProgress),
      diff: Math.round(diff),
      status,
      label,
      color,
      bgColor,
      icon,
      elapsedDays,
      totalDays
    };
  }, [enrollment, percent]);

  function renderActivityItem(m: any, a: any, idx: number) {
    const title = String(a?.titulo || a?.title || `Atividade ${idx + 1}`);
    const Icon = a?.completed ? CheckCircle2 : (a?.needs_resume ? PlayCircle : PauseCircle);
    const badgeVariant = a?.completed ? 'default' : (a?.needs_resume ? 'secondary' : 'outline');
    const opacityClass = a?.completed ? 'opacity-60' : '';
    const lastView = a?.updated_at ? formatDate(a.updated_at) : null;
    
    return (
      <div className={`flex items-center justify-between p-4 ${opacityClass}`}>
        <div className="flex items-center gap-4">
           <div className={`p-2 rounded-full ${a?.completed ? 'bg-emerald-100 text-emerald-600' : 'bg-muted text-muted-foreground'}`}>
              <Icon className="h-5 w-5" />
           </div>
           <div>
              <div className="font-bold text-sm text-foreground">{title}</div>
              <div className="text-xs text-muted-foreground flex items-center gap-2 mt-0.5">
                 {Number(a?.seconds || 0) > 0 && (
                    <span className="flex items-center gap-1 bg-muted/40 px-1.5 py-0.5 rounded text-[10px]">
                       <Clock className="h-3 w-3" /> {Math.round(Number(a.seconds))}s
                    </span>
                 )}
                 {a?.tipo && <span className="uppercase text-[10px] tracking-wider font-bold">{a.tipo}</span>}
              </div>
           </div>
        </div>
        <div className="flex flex-col items-end gap-1">
          <div className="flex items-center gap-2">
            {a?.completed ? (
                <Badge className="bg-emerald-600 hover:bg-emerald-700 text-white border-0 px-3 py-1">
                   <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" /> Concluída
                </Badge>
            ) : a?.needs_resume ? (
                <Badge variant="secondary" className="px-3 py-1 bg-amber-100 text-amber-800 hover:bg-amber-200 border-amber-200">
                   <PlayCircle className="h-3.5 w-3.5 mr-1.5" /> Retomar
                </Badge>
            ) : (
                <Badge variant="outline" className="text-muted-foreground border-dashed">
                   Pendente
                </Badge>
            )}
          </div>
          {lastView && (
            <span className="text-[10px] text-muted-foreground font-medium whitespace-nowrap">
              Visto em: {lastView}
            </span>
          )}
        </div>
      </div>
    );
  }

  function ActivityTimeline() {
    if (loadingLogs) return <div className="p-8 text-center animate-pulse">Carregando logs de acesso...</div>;
    
    const logs = Array.isArray(accessLogs) ? accessLogs : [];

    if (logs.length === 0) {
      return (
        <Card className="border-dashed bg-muted/20">
          <CardContent className="py-12 flex flex-col items-center justify-center text-muted-foreground">
            <History className="h-12 w-12 mb-4 opacity-20" />
            <p className="font-medium text-lg">Nenhum log de acesso encontrado</p>
            <p className="text-sm">As atividades do aluno serão registradas aqui em breve.</p>
          </CardContent>
        </Card>
      );
    }

    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-bold text-foreground/80 flex items-center gap-2">
            <History className="h-5 w-5 text-primary" /> Histórico de Interações
          </h3>
          <Badge variant="secondary" className="font-mono text-[10px]">
            {logs.length} registros recentes
          </Badge>
        </div>

        <div className="relative pl-8 space-y-8 before:absolute before:inset-0 before:left-[15px] before:w-0.5 before:bg-gradient-to-b before:from-primary/50 before:via-muted before:to-transparent">
          {logs.map((log: any, idx: number) => {
            const date = new Date(log.created_at);
            const formattedDate = date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
            const formattedTime = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
            
            const isView = log.event_type === 'view';
            const resourceTitle = log.resource?.title || 'Página desconhecida';
            
            return (
              <div key={log.id} className="relative group animate-in fade-in slide-in-from-left-4 duration-500" style={{ animationDelay: `${idx * 50}ms` }}>
                <div className="absolute -left-8 top-1.5 h-4 w-4 rounded-full border-2 border-background bg-primary shadow-sm z-10 group-hover:scale-125 transition-transform" />
                
                <div className="bg-white dark:bg-slate-900 rounded-2xl border p-4 shadow-sm group-hover:shadow-md transition-all group-hover:border-primary/20">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                       <div className={`p-1.5 rounded-lg ${isView ? 'bg-blue-50 text-blue-600' : 'bg-orange-50 text-orange-600'}`}>
                          {isView ? <BookOpen className="h-4 w-4" /> : <ActivityIcon className="h-4 w-4" />}
                       </div>
                       <span className="font-bold text-sm text-foreground/80">
                         {isView ? 'Visualizou Conteúdo' : 'Interação Registrada'}
                       </span>
                    </div>
                    <div className="flex items-center gap-2 text-[10px] font-bold text-muted-foreground uppercase tracking-wider bg-muted/30 px-2 py-1 rounded-full">
                       <Clock className="h-3 w-3" /> {formattedDate} às {formattedTime}
                    </div>
                  </div>

                  <p className="text-sm font-medium text-foreground/70 mb-2 pl-1 italic">
                    "{resourceTitle}"
                  </p>

                  <div className="flex flex-wrap gap-2 mt-3 items-center">
                    <Badge variant="outline" className="text-[10px] font-mono border-muted-foreground/10 bg-muted/20">
                      IP: {log.ip_address || '---'}
                    </Badge>
                    {log.resource_type && (
                      <Badge variant="outline" className="text-[10px] font-mono border-primary/10 text-primary/70">
                        {log.resource_type.split('\\').pop()}
                      </Badge>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (loadingEnroll && !enrollment) {
    return <div className="p-8 text-center animate-pulse">Carregando dados da matrícula...</div>;
  }

  return (
    <div className="container mx-auto py-3 px-4 space-y-3.5 animate-in fade-in slide-in-from-bottom-2 duration-300">
      
      {/* Breadcrumbs & Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 no-print">
        <Breadcrumb className="bg-muted/30 px-3 py-1.5 rounded-md border w-fit">
          <BreadcrumbList className="text-xs">
            <BreadcrumbItem>
              <BreadcrumbLink href="/admin/school/enroll" className="hover:text-primary transition-colors font-medium">Matrículas</BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage className="font-bold text-primary">Visualizar #{String(id)}</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
        
        <div className="flex items-center gap-1.5 no-print">
          <Button variant="ghost" size="sm" onClick={handleBack} title="Voltar" className="h-8 text-xs text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5 mr-1" /> Voltar
          </Button>
          <Button variant="outline" size="sm" onClick={() => navigate(`/admin/sales/proposals/edit/${id}`)} className="h-8 text-xs shadow-sm border-muted-foreground/20 hover:bg-muted font-semibold">
            <Settings className="h-3.5 w-3.5 mr-1" /> Editar Matrícula
          </Button>
          {isInteressado && matriculadoSituationId && !loadingEnroll && (
            <Button
              size="sm"
              onClick={handleConfirmEnrollment}
              disabled={confirmEnrollment.isPending}
              className="h-8 text-xs font-bold shadow-sm bg-emerald-600 text-white hover:bg-emerald-700"
            >
              <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
              {confirmEnrollment.isPending ? 'Efetivando...' : 'Efetivar Matrícula'}
            </Button>
          )}

          <Button size="sm" onClick={handlePrint} className="h-8 text-xs font-bold shadow-sm bg-primary text-primary-foreground hover:bg-primary/90">
             <Printer className="h-3.5 w-3.5 mr-1" /> Imprimir
          </Button>
        </div>
      </div>

      {/* Hero Summary Section (Compact Layout) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border shadow-sm p-4 sm:p-5 bg-gradient-to-br from-primary/5 via-transparent to-transparent space-y-3">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3 border-b pb-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-extrabold tracking-tight text-foreground">{clientName}</h1>
              <div className="flex items-center gap-0.5">
                <Button 
                  variant="ghost" 
                  size="icon" 
                  className="h-7 w-7 rounded-full hover:bg-primary/10 hover:text-primary transition-colors" 
                  title="Editar cadastro do aluno"
                  onClick={handleEditClient}
                >
                  <UserCog className="h-4 w-4" />
                </Button>
                <Button 
                  variant="ghost" 
                  size="icon" 
                  className="h-7 w-7 rounded-full hover:bg-emerald-100 hover:text-emerald-600 transition-colors" 
                  title="Acessar como aluno (Impersonate)"
                  onClick={handleImpersonate}
                >
                  <LogIn className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <p className="text-sm font-semibold text-muted-foreground flex items-center gap-1.5">
              <BookOpen className="h-4 w-4 text-primary shrink-0" /> {courseTitle}
            </p>
          </div>

          {/* Badges de Status & Situação */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Valor */}
            <div className="px-3 py-1 rounded-xl bg-primary/10 border border-primary/20 flex flex-col items-center">
              <span className="text-[9px] font-bold uppercase tracking-wider text-primary/70">Valor Total</span>
              <span className="text-sm font-black text-primary">{totalMasked || 'R$ 0,00'}</span>
            </div>
            {/* ID */}
            <div className="px-3 py-1 rounded-xl bg-muted/50 border flex flex-col items-center">
              <span className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">Matrícula</span>
              <span className="text-sm font-black text-foreground/70">#{id}</span>
            </div>
            {/* Situação */}
            <Badge
              variant="outline"
              className={`font-extrabold text-xs px-2.5 py-1 rounded-xl ${
                isInteressado
                  ? 'bg-amber-50 text-amber-800 border-amber-300'
                  : 'bg-emerald-50 text-emerald-800 border-emerald-300'
              }`}
            >
              {isInteressado ? '🟡 Interessado (Proposta)' : `🟢 ${currentSituationName}`}
            </Badge>
            {/* Status Operacional */}
            <Badge
              variant="outline"
              className={`font-extrabold text-xs px-2.5 py-1 rounded-xl ${
                isActive ? 'bg-emerald-50 text-emerald-700 border-emerald-300' : 'bg-red-50 text-red-700 border-red-300'
              }`}
            >
              {isActive ? '🟢 Operacional Ativa' : '🔴 Operacional Inativa'}
            </Badge>
          </div>
        </div>

        {/* Student Details Row (Email, Phone, CPF) */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {clientEmail && (
            <div className="flex items-center gap-1.5 text-muted-foreground bg-muted/40 px-2.5 py-0.5 rounded-full border">
              <Mail className="h-3 w-3 text-primary/70" />
              <span className="font-medium">{clientEmail}</span>
            </div>
          )}
          {clientPhone && (
            <div className="flex items-center gap-1.5 text-muted-foreground bg-muted/40 px-2.5 py-0.5 rounded-full border">
              <Phone className="h-3 w-3 text-primary/70" />
              <span className="font-medium">{clientPhone}</span>
              <a
                href={`https://wa.me/55${clientPhone.replace(/\D/g, '')}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="ml-1 flex items-center gap-0.5 text-[9px] font-bold uppercase text-green-600 hover:text-green-700 bg-green-50 hover:bg-green-100 px-1.5 py-0.5 rounded-full transition-colors"
                title="Abrir WhatsApp Web"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413z"/></svg>
                WhatsApp
              </a>
            </div>
          )}
          {clientCpf && (
            <div className="flex items-center gap-1.5 text-muted-foreground bg-muted/40 px-2.5 py-0.5 rounded-full border">
              <Fingerprint className="h-3 w-3 text-primary/70" />
              <span className="font-medium">CPF: {clientCpf}</span>
            </div>
          )}
        </div>
      </div>

      {/* Metrics Bar (Compact Grid) */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
        <Card className="p-3 shadow-xs border-muted/60 bg-muted/5 flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">Conteúdo</span>
            <span className="text-lg font-black text-foreground">{total} <span className="text-xs font-medium text-muted-foreground">aulas ({completed} concl.)</span></span>
          </div>
          <BookOpen className="h-5 w-5 text-primary/60 shrink-0" />
        </Card>

        <Card className="p-3 shadow-xs border-muted/60 bg-muted/5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Progresso</span>
            <span className="font-black text-primary">{percent}%</span>
          </div>
          <div className="h-2 w-full bg-muted rounded-full overflow-hidden border">
            <div className="h-full bg-primary transition-all duration-500" style={{ width: `${percent}%` }} />
          </div>
        </Card>

        <Card className={`p-3 shadow-xs border-muted/60 flex items-center justify-between ${paceInfo?.bgColor || 'bg-muted/5'}`}>
          <div>
            <span className={`text-[10px] font-bold uppercase tracking-wider block ${paceInfo?.color || 'text-muted-foreground'}`}>Saúde da Matrícula</span>
            <span className={`text-base font-black ${paceInfo?.color || 'text-foreground'}`}>{paceInfo?.label || 'Ideal'}</span>
          </div>
          {paceInfo ? <paceInfo.icon className={`h-5 w-5 ${paceInfo.color} shrink-0`} /> : <ActivityIcon className="h-5 w-5 text-muted-foreground shrink-0" />}
        </Card>

        <Card className="p-3 shadow-xs border-emerald-500/20 bg-emerald-50/40 flex items-center justify-between">
          <div className="overflow-hidden pr-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 block">Onde parou?</span>
            <span className="text-xs font-bold text-emerald-900 truncate block">{nextActivityTitle || '✨ Curso Finalizado!'}</span>
          </div>
          {nextActivityTitle && (
            <Button variant="ghost" size="icon" className="h-7 w-7 text-emerald-700 shrink-0 hover:bg-emerald-100" onClick={handleImpersonate}>
              <ArrowRight className="h-4 w-4" />
            </Button>
          )}
        </Card>
      </div>

      <Tabs defaultValue="geral" className="w-full">
        <TabsList className="bg-muted/50 p-1 rounded-xl mb-3 flex flex-wrap">
          <TabsTrigger value="geral" className="rounded-lg px-3 py-1.5 data-[state=active]:bg-background data-[state=active]:shadow-sm text-xs md:text-sm font-semibold">
            <BookOpen className="h-3.5 w-3.5 mr-1.5" /> Trilha Acadêmica
          </TabsTrigger>
          <TabsTrigger value="financeiro" className="rounded-lg px-3 py-1.5 data-[state=active]:bg-background data-[state=active]:shadow-sm text-xs md:text-sm font-semibold">
            <CreditCard className="h-3.5 w-3.5 mr-1.5" /> Financeiro
          </TabsTrigger>
          <TabsTrigger value="automacoes" className="rounded-lg px-3 py-1.5 data-[state=active]:bg-background data-[state=active]:shadow-sm text-xs md:text-sm font-semibold">
            <Settings className="h-3.5 w-3.5 mr-1.5" /> Automações
            {(Array.isArray((enrollment as any)?.stage_logs) && (enrollment as any)?.stage_logs.length > 0) && (
              <Badge variant="secondary" className="ml-1.5 text-[10px] px-1 py-0 font-bold">{(enrollment as any).stage_logs.length}</Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="logs" className="rounded-lg px-3 py-1.5 data-[state=active]:bg-background data-[state=active]:shadow-sm text-xs md:text-sm font-semibold">
            <History className="h-3.5 w-3.5 mr-1.5" /> Logs de Acesso
          </TabsTrigger>
        </TabsList>

        <TabsContent value="geral" className="space-y-8 animate-in fade-in duration-300 outline-none">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            <div className="space-y-8">
              {/* Certification Card (Moved from Edit page) */}
              <Card className="border shadow-sm overflow-hidden bg-white/50 backdrop-blur-sm">
                <CardHeader className="bg-muted/30 border-b py-4">
                    <CardTitle className="text-lg font-bold flex items-center gap-2">
                      <Award className="h-5 w-5 text-amber-500" />
                      Certificação
                    </CardTitle>
                    <CardDescription>Emissão e controle de certificados de conclusão.</CardDescription>
                </CardHeader>
                <CardContent className="p-6">
                    <div className="flex flex-col md:flex-row items-center gap-6">
                        <div className="flex-1 space-y-4 w-full">
                            <div className="bg-amber-50 rounded-xl p-4 border border-amber-100">
                              <div className="flex items-center gap-2 mb-2">
                                  <GraduationCap className="h-5 w-5 text-amber-600" />
                                  <h3 className="font-bold text-amber-800">Certificado de Conclusão</h3>
                              </div>
                              <p className="text-xs text-amber-700/80 mb-4">
                                  Emitido com base no progresso acadêmico atual.
                              </p>
                              
                              <div className="grid grid-cols-2 gap-2 text-xs text-amber-900/60 mb-2">
                                  <div><strong>Aluno:</strong> {clientName}</div>
                                  <div><strong>Curso:</strong> {courseTitle}</div>
                                  <div><strong>Data:</strong> {new Date().toLocaleDateString('pt-BR')}</div>
                                  <div><strong>Carga Horária:</strong> {(course as any)?.duracao ? `${(course as any).duracao} ${(course as any).unidade_duracao || 'horas'}` : '---'}</div>
                              </div>
                            </div>
                        </div>
                        
                        <div className="flex flex-col gap-3 w-full md:w-auto">
                            <Button
                              type="button"
                              onClick={handleGenerateCertificate}
                              className="bg-amber-500 hover:bg-amber-600 text-white font-bold shadow-lg shadow-amber-500/20"
                              disabled={percent < 100 && !isActive} // Exemplo de trava lógica se desejar
                            >
                              <Award className="h-4 w-4 mr-2" />
                              Baixar Certificado PDF
                            </Button>
                        </div>
                    </div>

                    {/* Auditoria de Downloads do Certificado */}
                    {(() => {
                      const dlSummary = (enrollment as any)?.certificate_downloads_summary;
                      const dlItems = Array.isArray((enrollment as any)?.certificate_downloads)
                        ? (enrollment as any).certificate_downloads
                        : [];
                      const totalDl = Number(dlSummary?.total_downloads || 0);
                      const sourceLabels: Record<string, string> = {
                        student_portal: 'Portal do Aluno',
                        certificate_view: 'Página do Certificado',
                        admin_panel: 'Painel Admin',
                        public_validation: 'Validação Pública (QR)',
                        print: 'Impressão',
                        generic_pdf: 'PDF Genérico',
                      };
                      const roleLabels: Record<string, string> = {
                        student: 'Aluno',
                        admin: 'Admin',
                        public: 'QR Público',
                      };
                      return (
                        <div className="mt-5 pt-4 border-t border-slate-200/70 dark:border-slate-800 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <History className="h-4 w-4 text-primary" />
                              <h4 className="text-sm font-bold text-foreground">
                                Auditoria de Downloads do Certificado
                              </h4>
                            </div>
                            <Badge
                              variant={totalDl > 0 ? 'default' : 'outline'}
                              className={
                                totalDl > 0
                                  ? 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30 font-bold text-[11px]'
                                  : 'text-muted-foreground text-[11px]'
                              }
                            >
                              {totalDl > 0 ? `Baixado ${totalDl} vez(es)` : 'Nenhum download registrado ainda'}
                            </Badge>
                          </div>

                          {totalDl > 0 && dlSummary && (
                            <div className="flex flex-wrap gap-2 text-[11px]">
                              {dlSummary.first_downloaded_at_br && (
                                <Badge variant="secondary" className="font-medium">
                                  1º download: {dlSummary.first_downloaded_at_br}
                                </Badge>
                              )}
                              {dlSummary.last_downloaded_at_br && (
                                <Badge variant="secondary" className="font-medium">
                                  Último: {dlSummary.last_downloaded_at_br}
                                </Badge>
                              )}
                              <Badge variant="outline" className="font-medium">
                                Aluno: {dlSummary.student_downloads || 0}x
                              </Badge>
                              <Badge variant="outline" className="font-medium">
                                Admin: {dlSummary.admin_downloads || 0}x
                              </Badge>
                              <Badge variant="outline" className="font-medium">
                                QR: {dlSummary.public_downloads || 0}x
                              </Badge>
                            </div>
                          )}

                          {dlItems.length > 0 && (
                            <div className="divide-y rounded-lg border bg-background max-h-[220px] overflow-y-auto">
                              {dlItems.map((dl: any) => (
                                <div key={dl.id} className="px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-semibold text-foreground">{dl.actor_name || 'Sistema'}</span>
                                    <Badge variant="outline" className="text-[10px] py-0">
                                      {roleLabels[dl.actor_role] || dl.actor_role}
                                    </Badge>
                                    <span className="text-muted-foreground text-[11px]">
                                      • {sourceLabels[dl.source] || dl.source}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-2 text-[11px] text-muted-foreground font-mono whitespace-nowrap">
                                    <span>{dl.ip_address || '—'}</span>
                                    {dl.device_type && <span>({dl.device_type})</span>}
                                    <span className="font-sans font-semibold text-foreground/80">{dl.downloaded_at_br}</span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                </CardContent>
              </Card>

              {/* Student Comments Card */}
              <Card className="shadow-sm border-muted/60 overflow-hidden">
                <CardHeader className="bg-muted/10 border-b pb-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <MessageSquare className="h-5 w-5 text-primary" />
                      <CardTitle className="text-lg">Dúvidas em Aula (Este Curso)</CardTitle>
                    </div>
                    <Badge variant="outline" className="font-bold">
                      {studentComments?.length || 0}
                    </Badge>
                  </div>
                  <CardDescription>Comentários realizados nas atividades deste currículo.</CardDescription>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="divide-y max-h-[600px] overflow-y-auto custom-scrollbar">
                    {loadingComments ? (
                      <div className="p-8 text-center animate-pulse text-muted-foreground">Buscando interações...</div>
                    ) : studentComments && studentComments.length > 0 ? (
                      studentComments.map((comment: any) => (
                        <div key={comment.id} className="p-4 hover:bg-muted/20 transition-colors space-y-2">
                          <div className="flex items-center justify-between">
                            <Badge variant={comment.status === 'approved' ? 'outline' : 'secondary'} className={`text-[10px] uppercase font-bold ${comment.status === 'approved' ? 'text-emerald-600 border-emerald-100 bg-emerald-50/30' : 'text-amber-600 border-amber-100 bg-amber-50/30'}`}>
                              {comment.status === 'approved' ? 'Aprovado' : 'Pendente'}
                            </Badge>
                            <span className="text-[10px] text-muted-foreground font-medium flex items-center gap-1">
                              <Calendar className="h-3 w-3" /> {formatDate(comment.created_at)}
                            </span>
                          </div>
                          <p className="text-sm text-foreground/80 leading-relaxed italic border-l-2 border-primary/20 pl-3">
                            "{comment.body}"
                          </p>
                          <div className="flex items-center gap-2 text-[11px]">
                            <span className="font-black text-primary uppercase tracking-tight">Aula:</span>
                            <span className="font-bold text-muted-foreground">{comment.commentable_title || `Atividade #${comment.commentable_id}`}</span>
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="p-12 text-center text-muted-foreground">
                        <MessageSquare className="h-10 w-10 mx-auto mb-3 opacity-20" />
                        <p className="font-medium">Nenhum comentário registrado nestas atividades.</p>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            </div>

            <div className="space-y-6">
              <div className="flex items-center gap-2 mb-4 px-1 border-b pb-2">
                <BookOpen className="h-5 w-5 text-muted-foreground" />
                <h2 className="text-xl font-bold tracking-tight text-foreground">Currículo e Progresso</h2>
              </div>
              
              {Array.isArray((curriculum as any)?.curriculum) && (curriculum as any).curriculum.length > 0 ? (
                <div className="space-y-6 max-h-[1200px] overflow-y-auto pr-2 custom-scrollbar">
                   {(curriculum as any).curriculum.map((m: any, mi: number) => {
                      const activities = Array.isArray(m?.atividades) ? m.atividades : [];
                      const completedCount = activities.filter((a: any) => a?.completed).length;
                      const totalCount = activities.length;
                      const progress = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
                      
                      return (
                      <div key={mi} className="border rounded-xl overflow-hidden bg-card shadow-sm transition-all hover:shadow-md">
                         <div className="bg-muted/30 px-6 py-4 border-b flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                            <div>
                               <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                                  <span className="bg-primary/10 text-primary text-xs font-black px-2 py-0.5 rounded uppercase tracking-wider">Módulo {mi + 1}</span>
                                  {String(m?.titulo || m?.title || '')}
                               </h3>
                               <p className="text-sm text-muted-foreground mt-1 ml-1 pl-0.5">
                                  {completedCount} de {totalCount} atividades concluídas
                               </p>
                            </div>
                            <div className="flex items-center gap-4 min-w-[150px]">
                               <div className="flex-1 h-2 bg-muted rounded-full overflow-hidden">
                                  <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${progress}%` }} />
                               </div>
                               <span className="text-sm font-bold text-muted-foreground w-10 text-right">{progress}%</span>
                            </div>
                         </div>
                         
                         <div className="divide-y">
                            {activities.length > 0 ? (
                            activities.map((a: any, ai: number) => (
                               <div key={`${mi}-${ai}`} className="group hover:bg-muted/20 transition-colors">
                                  {renderActivityItem(m, a, ai)}
                               </div>
                            ))
                            ) : (
                            <div className="p-8 text-center text-muted-foreground/50 text-sm italic">
                               Nenhuma atividade neste módulo.
                            </div>
                            )}
                         </div>
                      </div>
                      );
                   })}
                </div>
              ) : (
                <div className="text-center py-12 border-2 border-dashed rounded-xl bg-muted/5">
                   <BookOpen className="h-12 w-12 text-muted-foreground/20 mx-auto mb-3" />
                   <p className="text-lg font-medium text-muted-foreground">Sem currículo</p>
                   <p className="text-sm text-muted-foreground/60">Conteúdo programático não iniciado ou vazio.</p>
                </div>
              )}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="financeiro" className="space-y-8 animate-in fade-in duration-300 outline-none">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            <div className={`space-y-8 ${hasParcelamento ? 'lg:col-span-1' : 'lg:col-span-2'}`}>
              <div className="flex items-center gap-2 mb-4 px-1 border-b pb-2">
                <CreditCard className="h-5 w-5 text-muted-foreground" />
                <h2 className="text-xl font-bold tracking-tight text-foreground">Dados Financeiros</h2>
              </div>
              
              <BudgetPreview
                title="Detalhes Financeiros"
                description="Confira os detalhes financeiros associados a esta matrícula."
                clientName={clientName}
                clientId={client?.id ? String(client.id) : undefined}
                clientPhone={clientPhone}
                clientEmail={clientEmail}
                course={course as any}
                module={modulo}
                discountLabel="Desconto Aplicado"
                discountAmountMasked={descontoMasked}
                subtotalMasked={subtotalMasked}
                totalMasked={totalMasked}
                validityDate={computeValidityDate(validadeDias)}
                showClientInfo={false}
                showValidity={false}
                status={isActive ? 'Matrícula Ativa' : 'Matrícula Inativa'}
              />
            </div>
            


            {/* Gerar Taxa de Matrícula */}
            {(course as any)?.inscricao > 0 && (
              <Card className="shadow-sm border-muted/60 overflow-hidden lg:col-span-2">
                <CardContent className="p-6 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold text-foreground">Taxa de Matrícula</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Gere a cobrança da taxa de matrícula de <strong>{formatCurrencyBRL(Number((course as any).inscricao))}</strong>
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="shadow-sm font-bold gap-1"
                    onClick={handleGenerateFee}
                    disabled={isGeneratingFee}
                    title="Gera uma fatura única da Taxa de Matrícula para este aluno. Utilizado para cobrar o valor de inscrição do curso."
                  >
                    {isGeneratingFee ? <Clock className="w-4 h-4 animate-spin" /> : <CreditCard className="w-4 h-4" />}
                    Gerar Taxa ({formatCurrencyBRL(Number((course as any).inscricao))})
                  </Button>
                </CardContent>
              </Card>
            )}

            {/* Faturas Locais (Contas a Receber) */}
            <div className="lg:col-span-2">
              <AccountsReceivableTable
                categories={categories}
                clientId={client?.id ? String(client.id) : undefined}
                enrollmentId={id}
                title="Faturas Locais (Contas a Receber)"
              />
            </div>
          </div>
        </TabsContent>

        <TabsContent value="automacoes" className="animate-in fade-in duration-300 outline-none space-y-6">
          {(() => {
            const logs = (enrollment as any)?.stage_logs as any[] | undefined;
            if (!logs || logs.length===0) {
              return (
                <Card className="border-dashed bg-muted/20">
                  <CardContent className="py-12 flex flex-col items-center justify-center text-muted-foreground">
                    <Settings className="h-12 w-12 mb-4 opacity-20" />
                    <p className="font-medium text-lg">Nenhuma automação registrada</p>
                    <p className="text-sm text-center max-w-md">Quando esta matrícula for movida entre etapas com automação configurada em <span className="font-mono text-xs bg-muted px-1 rounded">/admin/settings/stages</span>, o histórico aparecerá aqui.</p>
                  </CardContent>
                </Card>
              );
            }
            return (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-bold flex items-center gap-2"><Settings className="h-5 w-5 text-primary" /> Histórico de Automações por Etapa</h3>
                  <Badge variant="secondary">{logs.length} eventos</Badge>
                </div>
                <div className="relative pl-8 space-y-4 before:absolute before:inset-0 before:left-[15px] before:w-0.5 before:bg-gradient-to-b before:from-primary/40 before:via-muted before:to-transparent">
                  {logs.map((l:any, idx:number)=> {
                    const d = new Date(l.created_at);
                    const date = d.toLocaleDateString('pt-BR');
                    const time = d.toLocaleTimeString('pt-BR', {hour:'2-digit', minute:'2-digit'});
                    const isEnter = l.trigger==='enter';
                    const skipped = l.meta?.skipped;
                    return (
                      <div key={l.id || idx} className="relative group">
                        <div className={`absolute -left-8 top-1.5 h-4 w-4 rounded-full border-2 border-background shadow-sm z-10 ${skipped ? 'bg-amber-400' : 'bg-emerald-500'}`} />
                        <div className="bg-white dark:bg-slate-900 rounded-xl border p-4 shadow-sm group-hover:shadow-md transition-all">
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                            <div className="flex items-center gap-2">
                              <Badge variant={isEnter ? 'default' : 'secondary'} className="text-[11px]">{isEnter ? 'Ao entrar' : 'Ao sair'}</Badge>
                              <span className="text-sm font-bold">{l.meta?.stage_name || `Etapa #${l.stage_id}`}</span>
                              {skipped && <Badge variant="outline" className="text-amber-600 border-amber-200">já na situação</Badge>}
                            </div>
                            <span className="text-[11px] text-muted-foreground flex items-center gap-1"><Clock className="h-3 w-3" /> {date} às {time}</span>
                          </div>
                          <div className="flex items-center gap-2 text-sm flex-wrap">
                            <span className="text-muted-foreground text-xs">Situação:</span>
                            <Badge variant="outline" className="bg-muted/30">{l.from_situacao_name || `#${l.from_situacao_id || '—'}`}</Badge>
                            <ArrowRight className="h-3 w-3 text-muted-foreground" />
                            <Badge className="bg-primary text-white">{l.to_situacao_name || `#${l.to_situacao_id}`}</Badge>
                          </div>
                          <div className="text-[11px] text-muted-foreground mt-2 flex gap-2 flex-wrap">
                            {l.funnel_id && <span>Funil: #{l.funnel_id}</span>}
                            <span>De etapa #{l.from_stage_id || '—'} → Para #{l.to_stage_id}</span>
                            {l.actor_id && <span>por {l.actor_id.slice(0,8)}…</span>}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </TabsContent>
        <TabsContent value="logs" className="animate-in fade-in slide-in-from-top-2 duration-500">
           <ActivityTimeline />
        </TabsContent>
      </Tabs>

      <style dangerouslySetInnerHTML={{ __html: `
        @media print {
          @page { margin: 0.5cm; }
          body { 
            background: white !important; 
            color: black !important;
            padding: 0 !important;
            margin: 0 !important;
          }
          .no-print, [role="tablist"], .sidebar, nav, header, footer, button, .breadcrumb-link {
            display: none !important;
          }
          .container {
            width: 100% !important;
            max-width: 100% !important;
            padding: 0 !important;
            margin: 0 !important;
            box-shadow: none !important;
          }

          /* Tighten vertical spacing */
          .space-y-8 > * + * { margin-top: 0.75rem !important; }
          .space-y-6 > * + * { margin-top: 0.5rem !important; }
          .space-y-10 > * + * { margin-top: 1rem !important; }
          
          /* Hero/Header section reduction */
          .p-8, .md\\:p-10 { padding: 1rem !important; }
          .gap-8 { gap: 0.75rem !important; }
          .mb-12 { margin-bottom: 0.5rem !important; }

          /* Card/Section reduction */
          .card, .Card {
            border: 1px solid #e2e8f0 !important;
            box-shadow: none !important;
            page-break-inside: avoid;
            background: white !important;
            margin-bottom: 0.5rem !important;
            border-radius: 8px !important;
          }
          .card-header, .CardHeader { padding: 0.5rem 1rem !important; }
          .card-content, .CardContent { padding: 0.75rem 1rem !important; }

          /* Typography reduction */
          h1, .text-3xl, .md\\:text-5xl { 
            font-size: 1.4rem !important; 
            font-weight: 800 !important;
            line-height: 1.1 !important;
            color: black !important;
          }
          h2, .text-xl, .text-2xl { 
            font-size: 1.1rem !important; 
            font-weight: 700 !important;
            color: black !important;
          }
          h3, .text-lg { 
            font-size: 0.95rem !important; 
            font-weight: 700 !important;
          }
          p, span, div { font-size: 0.85rem !important; }
          .text-sm { font-size: 0.75rem !important; }
          .text-xs { font-size: 0.65rem !important; }

          /* Grid fixes for print */
          .print\\:grid-cols-3 { display: grid !important; grid-template-columns: repeat(3, 1fr) !important; gap: 8px !important; }
          .print\\:grid-cols-1 { display: grid !important; grid-template-columns: 1fr !important; gap: 8px !important; }
          
          /* Visual Cleanup */
          .bg-gradient-to-br, .bg-primary\\/5, .bg-muted\\/5, .bg-muted\\/30, .bg-emerald-50\\/50 { 
            background: none !important; 
            background-color: transparent !important;
            border: 1px solid #eee !important;
          }
          .shadow-sm, .shadow-xl, .shadow-inner { box-shadow: none !important; }
          .border-primary\\/10 { border-color: #eee !important; }
        }
      ` }} />
    </div>
  );
}
