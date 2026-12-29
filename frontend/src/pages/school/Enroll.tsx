import React, { useMemo, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { 
  Search, 
  Loader2, 
  ChevronLeft, 
  ChevronRight, 
  Filter, 
  Users, 
  UserPlus, 
  Eraser,
  Sparkles,
  LayoutGrid,
  Target,
  CheckCircle2,
  Trash2,
  RotateCcw,
  AlertTriangle,
  Award
} from 'lucide-react';
import { Combobox, useComboboxOptions } from '@/components/ui/combobox';
import { useQuery, useMutation } from '@tanstack/react-query';
import { coursesService } from '@/services/coursesService';
import { useTurmasList } from '@/hooks/turmas';
import { useDebounce } from '@/hooks/useDebounce';
import { useEnrollmentsList, useDeleteEnrollment, useUpdateEnrollment, useBulkUpdateAccessValidity } from '@/hooks/enrollments';
import { getAccessValidityState, extractIsoDate, formatIsoDateBR } from '@/lib/enrollmentAccess';
import { CalendarDays, ShieldCheck, ShieldAlert } from 'lucide-react';
import { useEnrollmentSituationsList } from '@/hooks/enrollmentSituations';
import { enrollmentsService } from '@/services/enrollmentsService';
import { toast } from '@/hooks/use-toast';
import EnrollmentTable from '@/components/enrollments/EnrollmentTable';
import { 
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { 
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';

/**
 * Enroll
 * pt-BR: Página de listagem de matrículas modernizada com visual premium.
 * en-US: Modernized Enrollments listing page with premium visuals.
 */
export default function Enroll() {
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo = `${location.pathname}${location.search || ''}`;
  
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(() => {
    const saved = localStorage.getItem('eadcontrol_enroll_per_page');
    return saved ? Number(saved) : 10;
  });
  const [studentFilter, setStudentFilter] = useState<string>('');
  
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [courseSearch, setCourseSearch] = useState('');
  const [classSearch, setClassSearch] = useState('');
  const [selectedSituationId, setSelectedSituationId] = useState<string>('');
  const [certificateFilter, setCertificateFilter] = useState<string>('');
  const [accessStatusFilter, setAccessStatusFilter] = useState<string>('');

  // Modal rápido de validade individual
  const [quickValidityOpen, setQuickValidityOpen] = useState(false);
  const [quickValidityTarget, setQuickValidityTarget] = useState<any | null>(null);
  const [quickValidityDate, setQuickValidityDate] = useState<string>('');

  // Modal de validade em lote
  const [bulkValidityOpen, setBulkValidityOpen] = useState(false);
  const [bulkScope, setBulkScope] = useState<'expired' | 'filtered' | 'all'>('expired');
  const [bulkMode, setBulkMode] = useState<'set_date' | 'extend_days' | 'clear_lifetime'>('set_date');
  const [bulkDate, setBulkDate] = useState<string>('2028-12-31');
  const [bulkDays, setBulkDays] = useState<string>('365');
  const bulkValidityMutation = useBulkUpdateAccessValidity();

  /**
   * situationsQuery
   */
  const { data: situationsData, isLoading: isLoadingSituations } =
    useEnrollmentSituationsList({
      page: 1,
      per_page: 200,
      skip_first: true,
      order_by: 'ID',
      order: 'asc',
    } as any);

  const situationOptions = useMemo(() => {
    const arr = (situationsData?.data || []) as any[];
    const list = arr.map((s) => ({ 
      value: String(s?.id ?? s?.value ?? s?.sigla ?? ''), 
      label: s?.label || s?.name || s?.nome || s?.description || `Situação ${String(s?.id ?? '')}`
    }));
    return list.length ? list : [
      { value: 'mat', label: 'Matriculados' },
      { value: 'int', label: 'Interessados' },
    ];
  }, [situationsData]);

  const resolveSituationLabel = (id?: string) => {
    const opt = situationOptions.find((o) => o.value === id);
    return opt ? opt.label : id || '-';
  };

  const [viewOpen, setViewOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [selected, setSelected] = useState<any | null>(null);
  const [editStatus, setEditStatus] = useState<string>('');
  const [editAmount, setEditAmount] = useState<string>('');

  // Lixeira
  const [trashOpen, setTrashOpen] = useState(false);

  const trashedQuery = useQuery({
    queryKey: ['enrollments', 'trash'],
    queryFn: () => enrollmentsService.listTrashed({ per_page: 50 }),
    enabled: trashOpen,
  });

  const restoreMutation = useMutation({
    mutationFn: (id: string) => enrollmentsService.restoreEnrollment(id),
    onSuccess: () => {
      toast({ title: 'Restaurado', description: 'Matrícula restaurada com sucesso.' });
      trashedQuery.refetch();
    },
    onError: (err: any) => {
      toast({ title: 'Erro ao restaurar', description: err?.message || 'Tente novamente.', variant: 'destructive' });
    },
  });

  const forceDeleteMutation = useMutation({
    mutationFn: (id: string) => enrollmentsService.forceDeleteEnrollment(id),
    onSuccess: () => {
      toast({ title: 'Excluída', description: 'Matrícula excluída permanentemente.' });
      trashedQuery.refetch();
    },
    onError: (err: any) => {
      toast({ title: 'Erro ao excluir', description: err?.message || 'Tente novamente.', variant: 'destructive' });
    },
  });

  const debouncedSearch = useDebounce(search, 300);

  const clearFilters = () => {
    setSelectedCourseId('');
    setSelectedClassId('');
    setCourseSearch('');
    setClassSearch('');
    setStudentFilter('');
    setSearch('');
    setSelectedSituationId('');
    setCertificateFilter('');
    setAccessStatusFilter('');
    setPage(1);
  };

  const listParams = useMemo(() => ({ 
    page, 
    per_page: perPage, 
    search: debouncedSearch || undefined,
    id_curso: selectedCourseId ? Number(selectedCourseId) : undefined,
    id_turma: selectedClassId ? Number(selectedClassId) : undefined,
    student: studentFilter || undefined,
    situacao_id: selectedSituationId || undefined,
    certificate_downloaded: certificateFilter || undefined,
    access_status: accessStatusFilter || undefined,
  }), [page, perPage, debouncedSearch, selectedCourseId, selectedClassId, studentFilter, selectedSituationId, certificateFilter]);

  const { data: enrollmentsResp, isLoading, isFetching, error, refetch } = useEnrollmentsList(listParams, {
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 1,
  });

  const deleteMutation = useDeleteEnrollment({
    onSuccess: () => {
      toast({ title: 'Matrícula excluída', description: 'A matrícula foi removida com sucesso.' });
      refetch();
    },
    onError: (err: any) => {
      toast({ title: 'Erro ao excluir', description: err?.message || 'Tente novamente.', variant: 'destructive' });
    },
  });

  const updateMutation = useUpdateEnrollment({
    onSuccess: () => {
      toast({ title: 'Matrícula atualizada', description: 'Dados salvos com sucesso.' });
      setEditOpen(false);
    },
    onError: (err: any) => {
      toast({ title: 'Erro ao atualizar', description: err?.message || 'Verifique os campos.', variant: 'destructive' });
    },
  });

  const formatBRL = (v?: number | string | null) => {
    if (v === undefined || v === null) return '-';
    if (typeof v === 'number') {
      return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    }
    const s = String(v).trim();
    if (!s) return '-';
    // If it has a comma, assume pt-BR format (e.g. 1.234,56 or 150,00)
    if (s.includes(',')) {
      const n = parseFloat(s.replace(/\./g, '').replace(',', '.'));
      return isNaN(n) ? '-' : n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    }
    // If no comma, assume standard float (e.g. 1234.56 or 150)
    const n = parseFloat(s);
    return isNaN(n) ? '-' : n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  };

  const resolveAmountBRL = (enroll: any) => {
    const amount = enroll?.meta?.gera_valor_preco ?? enroll?.total ?? enroll?.subtotal ?? null;
    return formatBRL(amount);
  };

  const coursesQuery = useQuery({
    queryKey: ['cursos', 'list', 200, courseSearch],
    queryFn: async () => coursesService.listCourses({ page: 1, per_page: 200, search: courseSearch }),
    staleTime: 5 * 60 * 1000,
  });
  const courseItems = (coursesQuery.data?.data || []) as any[];
  const courseOptions = useComboboxOptions(courseItems, 'id', 'nome', undefined, (c: any) => String(c?.titulo || ''));

  const classesQuery = useTurmasList({ page: 1, per_page: 200, search: classSearch, id_curso: selectedCourseId ? Number(selectedCourseId) : undefined }, {
    staleTime: 5 * 60 * 1000,
  });
  const classItems = (classesQuery.data?.data || []) as any[];
  const classOptions = useComboboxOptions(classItems, 'id', 'nome', undefined, (t: any) => String(t?.token || ''));

  const enrollments = useMemo(() => enrollmentsResp?.data || [], [enrollmentsResp]);
  const currentPage = enrollmentsResp?.current_page ?? 1;
  const lastPage = enrollmentsResp?.last_page ?? 1;
  const total = enrollmentsResp?.total ?? enrollments.length;

  const buildFiltersLegend = () => {
    const parts: string[] = [];
    if (selectedSituationId) parts.push(resolveSituationLabel(selectedSituationId));
    if (selectedCourseId) parts.push('Curso ativo');
    if (selectedClassId) parts.push('Turma ativa');
    if (certificateFilter === 'yes') parts.push('Certificado: Já baixaram');
    if (certificateFilter === 'student') parts.push('Certificado: Baixado pelo aluno');
    if (certificateFilter === 'no') parts.push('Certificado: Não baixaram');
    if (accessStatusFilter === 'expired') parts.push('Validade: Expirado');
    if (accessStatusFilter === 'active') parts.push('Validade: Liberado');
    if (accessStatusFilter === 'expiring_soon') parts.push('Validade: Vencendo em 30 dias');
    if (accessStatusFilter === 'lifetime') parts.push('Validade: Vitalício');
    if (studentFilter?.trim()) parts.push(`Aluno: ${studentFilter}`);
    return parts.length ? parts.join(' • ') : 'Nenhum filtro aplicado';
  };

  const formatDateInput = (d: Date) => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const addMonthsToToday = (months: number) => {
    const d = new Date();
    d.setMonth(d.getMonth() + months);
    return formatDateInput(d);
  };

  const openQuickValidity = (enroll: any) => {
    setQuickValidityTarget(enroll);
    setQuickValidityDate(extractIsoDate(enroll?.validade_acesso) || '');
    setQuickValidityOpen(true);
  };

  const handleSaveQuickValidity = (overrideDate?: string | null) => {
    if (!quickValidityTarget?.id) return;
    const finalDate = overrideDate !== undefined ? overrideDate : (quickValidityDate || null);
    updateMutation.mutate(
      {
        id: String(quickValidityTarget.id),
        data: { validade_acesso: finalDate },
      } as any,
      {
        onSuccess: () => {
          toast({
            title: 'Validade atualizada',
            description: finalDate
              ? `Acesso liberado até ${formatIsoDateBR(finalDate)}.`
              : 'Acesso alterado para vitalício (sem data limite).',
          });
          setQuickValidityOpen(false);
          setQuickValidityTarget(null);
        },
        onError: (err: any) => {
          toast({
            title: 'Erro ao atualizar validade',
            description: err?.message || 'Não foi possível salvar a nova data.',
            variant: 'destructive',
          });
        },
      }
    );
  };

  const handleApplyBulkValidity = () => {
    const payload: any = {
      scope: bulkScope,
      mode: bulkMode,
    };
    if (bulkMode === 'set_date') {
      if (!bulkDate) {
        toast({ title: 'Data obrigatória', description: 'Informe a data limite desejada.', variant: 'destructive' });
        return;
      }
      payload.validade_acesso = bulkDate;
    } else if (bulkMode === 'extend_days') {
      const daysNum = Number(bulkDays);
      if (!Number.isFinite(daysNum) || daysNum < 1 || daysNum > 3650) {
        toast({ title: 'Dias inválidos', description: 'Informe um valor entre 1 e 3650 dias.', variant: 'destructive' });
        return;
      }
      payload.days = Math.floor(daysNum);
    }

    if (bulkScope === 'filtered') {
      if (selectedCourseId) payload.id_curso = Number(selectedCourseId);
      if (selectedClassId) payload.id_turma = Number(selectedClassId);
      if (selectedSituationId) payload.situacao_id = selectedSituationId;
      if (accessStatusFilter) payload.access_status = accessStatusFilter;
      if (debouncedSearch) payload.search = debouncedSearch;
      if (studentFilter) payload.student = studentFilter;
    } else if (bulkScope === 'expired') {
      if (selectedCourseId) payload.id_curso = Number(selectedCourseId);
      if (selectedClassId) payload.id_turma = Number(selectedClassId);
      if (selectedSituationId) payload.situacao_id = selectedSituationId;
    }

    bulkValidityMutation.mutate(payload, {
      onSuccess: (res: any) => {
        toast({
          title: 'Validade em lote aplicada',
          description: res?.message || `${res?.updated_count ?? 0} matrícula(s) atualizada(s).`,
        });
        setBulkValidityOpen(false);
      },
      onError: (err: any) => {
        toast({
          title: 'Erro na atualização em lote',
          description: err?.body?.message || err?.message || 'Tente novamente.',
          variant: 'destructive',
        });
      },
    });
  };

  return (
    <div className="space-y-3.5 animate-in fade-in duration-300 pb-12">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-1 border-b border-slate-100 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-black tracking-tight text-foreground flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            Gestão de Alunos
          </h1>
        </div>
        
        <div className="flex flex-wrap items-center gap-2">
          <Button 
            variant="outline" 
            size="sm"
            onClick={() => setTrashOpen(true)}
            className="h-9 rounded-lg border-red-200 font-bold px-3 hover:bg-red-50 text-xs text-red-600 hover:text-red-700"
          >
            <Trash2 className="h-3.5 w-3.5 mr-1" />
            Lixeira
          </Button>
          <Button 
            variant="outline" 
            size="sm"
            onClick={() => navigate('/admin/reports/certificate-downloads')}
            className="h-9 rounded-lg border-amber-200 font-bold px-3 hover:bg-amber-50 text-xs text-amber-700 hover:text-amber-800"
          >
            <Award className="h-3.5 w-3.5 mr-1" />
            Auditoria Certificados
          </Button>
          <Button 
            variant="outline" 
            size="sm"
            onClick={() => setBulkValidityOpen(true)}
            className="h-9 rounded-lg border-emerald-200 font-bold px-3 hover:bg-emerald-50 text-xs text-emerald-700 hover:text-emerald-800"
          >
            <CalendarDays className="h-3.5 w-3.5 mr-1" />
            Validade em Lote
          </Button>
          <Button 
            variant="outline" 
            size="sm"
            onClick={() => navigate('/admin/school/interested')}
            className="h-9 rounded-lg border-slate-200 font-bold px-4 text-xs hover:bg-slate-50"
          >
            <UserPlus className="h-3.5 w-3.5 text-primary mr-1" />
            Interessados
          </Button>
          <div className="relative group w-64 sm:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground group-focus-within:text-primary transition-colors" />
            <Input
              placeholder="Pesquisar por aluno, curso ou ID..."
              className="h-9 pl-9 rounded-lg border-slate-200 text-xs bg-white dark:bg-slate-900 focus:ring-2 focus:ring-primary/10 font-medium"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
      </div>

      {/* Stats Overview */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: 'Total Registros', value: total, sub: 'Na base', icon: LayoutGrid, color: 'text-primary', bg: 'bg-primary/10' },
          { label: 'Alunos Ativos', value: enrollments.filter((e: any) => String(e?.situacao ?? '').startsWith('mat')).length, sub: 'Cursando', icon: CheckCircle2, color: 'text-emerald-500', bg: 'bg-emerald-500/10' },
          { label: 'Interessados', value: enrollments.filter((e: any) => String(e?.situacao ?? '').startsWith('int')).length, sub: 'Potenciais', icon: Target, color: 'text-amber-500', bg: 'bg-amber-500/10' },
          { label: 'Cancelados', value: enrollments.filter((e: any) => String(e?.situacao ?? '').startsWith('can')).length, sub: 'Últimos 30 dias', icon: Eraser, color: 'text-red-500', bg: 'bg-red-500/10' },
        ].map((stat, i) => (
          <Card key={i} className="border border-slate-100 dark:border-slate-800 shadow-xs bg-white dark:bg-slate-900 rounded-xl p-3">
             <div className="flex items-center gap-3">
                <div className={`h-9 w-9 rounded-lg ${stat.bg} ${stat.color} flex items-center justify-center shrink-0`}>
                   <stat.icon className="h-4 w-4" />
                </div>
                <div>
                   <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground/60">{stat.label}</p>
                   <h3 className="text-lg font-black text-foreground/90 leading-none">{stat.value}</h3>
                </div>
             </div>
          </Card>
        ))}
      </div>

      {/* Main Container */}
      <div className="space-y-4">
        {/* Filters Card */}
        <Card className="border border-slate-200/80 dark:border-slate-800 shadow-xs bg-white dark:bg-slate-900 rounded-xl overflow-hidden">
          <CardHeader className="bg-slate-50/70 dark:bg-slate-800/70 border-b border-slate-100 dark:border-slate-800 px-4 py-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Filter className="h-4 w-4 text-primary" />
                <CardTitle className="text-xs font-black tracking-tight">Filtros Avançados</CardTitle>
                <span className="text-[10px] font-medium text-muted-foreground/70 ml-2">({buildFiltersLegend()})</span>
              </div>
              {(selectedSituationId || selectedCourseId || selectedClassId || certificateFilter || accessStatusFilter || studentFilter || search) && (
                <Button variant="ghost" size="sm" className="h-7 px-2.5 rounded-md font-bold text-[11px] text-red-500 hover:text-red-600 hover:bg-red-50 transition-all gap-1" onClick={clearFilters}>
                  <Eraser className="h-3 w-3" />
                  Limpar
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="px-4 py-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              {/* Situação */}
              <div className="space-y-1">
                <Label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Situação</Label>
                <Select
                  value={selectedSituationId || undefined}
                  onValueChange={(v) => { setSelectedSituationId(v === '__all__' ? '' : v); setPage(1); }}
                >
                  <SelectTrigger className="h-9 rounded-lg border-slate-200 font-bold text-xs">
                    <div className="flex items-center gap-1.5 truncate">
                      <Target className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <SelectValue placeholder="Todas as situações" />
                    </div>
                  </SelectTrigger>
                  <SelectContent className="rounded-xl border-slate-200 text-xs">
                    <SelectItem value="__all__" className="font-bold text-xs">Todas as situações</SelectItem>
                    {situationOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value} className="font-bold text-xs">{opt.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Curso */}
              <div className="space-y-1">
                <Label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Curso</Label>
                <Combobox
                  options={courseOptions}
                  value={selectedCourseId}
                  onValueChange={(val) => { 
                    setSelectedCourseId(val); 
                    setSelectedClassId(''); 
                    setPage(1); 
                  }}
                  placeholder="Selecione o curso"
                  disabled={coursesQuery.isLoading}
                  className="h-9 rounded-lg border-slate-200 text-xs"
                />
              </div>

              {/* Turma */}
              <div className="space-y-1">
                <Label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Turma</Label>
                <Combobox
                  options={classOptions}
                  value={selectedClassId}
                  onValueChange={(val) => { setSelectedClassId(val); setPage(1); }}
                  placeholder={selectedCourseId ? 'Turmas do curso' : 'Selecione a turma'}
                  disabled={classesQuery.isLoading}
                  className="h-9 rounded-lg border-slate-200 text-xs"
                />
              </div>

              {/* Certificado */}
              <div className="space-y-1">
                <Label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Certificado</Label>
                <Select
                  value={certificateFilter || '__all__'}
                  onValueChange={(v) => { setCertificateFilter(v === '__all__' ? '' : v); setPage(1); }}
                >
                  <SelectTrigger className="h-9 rounded-lg border-slate-200 font-bold text-xs">
                    <div className="flex items-center gap-1.5 truncate">
                      <Award className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <SelectValue placeholder="Todos" />
                    </div>
                  </SelectTrigger>
                  <SelectContent className="rounded-xl border-slate-200 text-xs">
                    <SelectItem value="__all__" className="font-bold text-xs">Todos</SelectItem>
                    <SelectItem value="yes" className="font-bold text-xs">Já baixaram</SelectItem>
                    <SelectItem value="student" className="font-bold text-xs">Baixado pelo aluno</SelectItem>
                    <SelectItem value="no" className="font-bold text-xs">Não baixaram</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Validade de Acesso */}
              <div className="space-y-1">
                <Label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Validade de Acesso</Label>
                <Select
                  value={accessStatusFilter || '__all__'}
                  onValueChange={(v) => { setAccessStatusFilter(v === '__all__' ? '' : v); setPage(1); }}
                >
                  <SelectTrigger className="h-9 rounded-lg border-slate-200 font-bold text-xs">
                    <div className="flex items-center gap-1.5 truncate">
                      <CalendarDays className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      <SelectValue placeholder="Todas" />
                    </div>
                  </SelectTrigger>
                  <SelectContent className="rounded-xl border-slate-200 text-xs">
                    <SelectItem value="__all__" className="font-bold text-xs">Todas</SelectItem>
                    <SelectItem value="expired" className="font-bold text-xs text-red-600">Acesso Expirado</SelectItem>
                    <SelectItem value="active" className="font-bold text-xs text-emerald-700">Acesso Liberado</SelectItem>
                    <SelectItem value="expiring_soon" className="font-bold text-xs text-amber-700">Vencendo em 30 dias</SelectItem>
                    <SelectItem value="lifetime" className="font-bold text-xs">Vitalício (Sem data)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Aluno */}
              <div className="space-y-1">
                <Label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Identificação do Aluno</Label>
                <div className="relative group">
                   <Input 
                    placeholder="Nome ou Email..." 
                    value={studentFilter} 
                    onChange={(e) => setStudentFilter(e.target.value)} 
                    className="h-9 pl-8 rounded-lg border-slate-200 font-bold text-xs"
                  />
                  <Users className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Table Results */}
        <div className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-2">
              <LayoutGrid className="h-4 w-4 text-primary" />
              <span className="text-xs font-black uppercase tracking-widest text-foreground/80">Resultados da Listagem</span>
              <Badge variant="outline" className="ml-1.5 bg-primary/5 text-primary border-none font-bold text-[10px]">{total} registros</Badge>
            </div>
            {isFetching && <Loader2 className="h-4 w-4 animate-spin text-primary/40" />}
          </div>

          <EnrollmentTable
            items={enrollments}
            isLoading={isLoading}
            resolveAmountBRL={resolveAmountBRL}
            onProgress={(enroll: any) => {
              const courseId = String(selectedCourseId || enroll?.id_curso || enroll?.course_id || '');
              navigate(`/admin/school/courses/${courseId || 'curso'}/progress`);
            }}
            onView={(enroll: any) => navigate(`/admin/school/enrollments/view/${String(enroll.id)}`, { state: { returnTo } })}
            onEdit={(enroll: any, tab?: string) => {
              const query = tab ? `?tab=${tab}` : '';
              navigate(`/admin/sales/proposals/edit/${String(enroll.id)}${query}`, { state: { returnTo } });
            }}
            onGenerateCertificate={(enroll: any) => navigate(`/admin/school/certificados/gerar?id=${String(enroll?.id ?? '')}`)}
            onEditAccessValidity={openQuickValidity}
            onDelete={(enroll: any) => { setSelected(enroll); setDeleteOpen(true); }}
            onToggleActive={(enroll: any, isActive: boolean) => {
              updateMutation.mutate({
                id: String(enroll.id),
                data: { ativo: isActive ? 's' : 'n' }
              } as any, {
                onSuccess: () => {
                  toast({ title: 'Sucesso', description: `Matrícula ${isActive ? 'ativada' : 'desativada'} com sucesso.` });
                }
              });
            }}
          />

          {/* Pagination */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-6 pt-4 px-2">
            <div className="flex items-center gap-4">
              <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9 rounded-lg hover:bg-white dark:hover:bg-slate-700 hover:shadow-sm transition-all"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage <= 1 || isFetching}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <div className="px-4 text-xs font-black uppercase tracking-widest text-muted-foreground">
                  Página <span className="text-foreground">{currentPage}</span> de {lastPage}
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9 rounded-lg hover:bg-white dark:hover:bg-slate-700 hover:shadow-sm transition-all"
                  onClick={() => setPage((p) => Math.min(lastPage, p + 1))}
                  disabled={currentPage >= lastPage || isFetching}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>

            <div className="flex items-center gap-6">
              <div className="flex items-center gap-3">
                <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60">Exibição</span>
                  <Select
                    value={String(perPage)}
                    onValueChange={(v) => {
                      const val = Number(v);
                      setPerPage(val);
                      setPage(1);
                      localStorage.setItem('eadcontrol_enroll_per_page', String(val));
                    }}
                  >
                  <SelectTrigger className="h-10 w-24 rounded-xl border-slate-200 font-bold bg-white/40 dark:bg-slate-900/40 text-slate-900 dark:text-slate-100">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl border-slate-200">
                    <SelectItem value="10" className="font-bold">10 itens</SelectItem>
                    <SelectItem value="20" className="font-bold">20 itens</SelectItem>
                    <SelectItem value="50" className="font-bold">50 itens</SelectItem>
                    <SelectItem value="100" className="font-bold">100 itens</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Lixeira Dialog */}
      <Dialog open={trashOpen} onOpenChange={setTrashOpen}>
        <DialogContent className="sm:max-w-[900px] max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trash2 className="h-5 w-5 text-red-500" />
              Lixeira - Matrículas
            </DialogTitle>
            <DialogDescription>
              Registros excluídos. Você pode restaurá-los ou excluí-los permanentemente.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            {trashedQuery.isLoading ? (
              <div className="py-12 text-center text-muted-foreground animate-pulse">Carregando...</div>
            ) : (trashedQuery.data?.data ?? []).length === 0 ? (
              <div className="py-12 text-center flex flex-col items-center gap-2 text-muted-foreground">
                <Trash2 className="h-12 w-12 opacity-20" />
                <p>Nenhum registro na lixeira.</p>
              </div>
            ) : (
              <div className="border rounded-lg overflow-hidden">
                <Table>
                  <TableHeader className="bg-muted/50">
                    <TableRow>
                      <TableHead>ID</TableHead>
                      <TableHead>Aluno</TableHead>
                      <TableHead>Curso</TableHead>
                      <TableHead>Excluído em</TableHead>
                      <TableHead className="text-right">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(trashedQuery.data?.data ?? []).map((item: any) => (
                      <TableRow key={item.id}>
                        <TableCell className="font-mono text-xs">#{item.id}</TableCell>
                        <TableCell className="font-medium">{item.student_name || item.student?.name || '-'}</TableCell>
                        <TableCell className="text-muted-foreground">{item.course_name || item.course?.nome || '-'}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {item.reg_excluido?.data ? new Date(item.reg_excluido.data).toLocaleString('pt-BR') : '-'}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 px-2 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50"
                              onClick={() => restoreMutation.mutate(String(item.id))}
                              disabled={restoreMutation.isPending && restoreMutation.variables === String(item.id)}
                            >
                              <RotateCcw className="h-3.5 w-3.5 mr-1" />
                              Restaurar
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 px-2 text-red-600 hover:text-red-700 hover:bg-red-50"
                              onClick={() => {
                                if (confirm('Excluir permanentemente esta matrícula?')) {
                                  forceDeleteMutation.mutate(String(item.id));
                                }
                              }}
                              disabled={forceDeleteMutation.isPending && forceDeleteMutation.variables === String(item.id)}
                            >
                              <AlertTriangle className="h-3.5 w-3.5 mr-1" />
                              Excluir
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
          <div className="flex justify-end pt-2 border-t">
            <Button variant="outline" onClick={() => setTrashOpen(false)}>Fechar</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal Rápido de Validade Individual */}
      <Dialog open={quickValidityOpen} onOpenChange={setQuickValidityOpen}>
        <DialogContent className="sm:max-w-[460px] rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-black">
              <CalendarDays className="h-5 w-5 text-primary" />
              Validade de Acesso
            </DialogTitle>
            <DialogDescription>
              {quickValidityTarget ? (
                <>
                  Aluno: <strong className="text-foreground">{quickValidityTarget.cliente_nome || quickValidityTarget.student_name || '-'}</strong>
                  <br />
                  Curso: <strong className="text-foreground">{quickValidityTarget.curso_nome || quickValidityTarget.curso_titulo || '-'}</strong>
                </>
              ) : 'Selecione a nova data limite de acesso.'}
            </DialogDescription>
          </DialogHeader>

          {quickValidityTarget && (() => {
            const st = getAccessValidityState(quickValidityTarget?.validade_acesso);
            return (
              <div className="space-y-4 py-2">
                <div className="flex items-center justify-between rounded-xl border p-3 bg-slate-50 dark:bg-slate-900">
                  <span className="text-xs font-bold text-muted-foreground uppercase">Status atual</span>
                  {st.status === 'expired' ? (
                    <Badge className="bg-red-100 text-red-700 border border-red-200 gap-1">
                      <ShieldAlert className="h-3 w-3" /> Expirado em {st.formattedDate}
                    </Badge>
                  ) : st.status === 'lifetime' ? (
                    <Badge variant="outline" className="gap-1">Vitalício</Badge>
                  ) : (
                    <Badge className="bg-emerald-100 text-emerald-700 border border-emerald-200 gap-1">
                      <ShieldCheck className="h-3 w-3" /> Até {st.formattedDate}
                    </Badge>
                  )}
                </div>

                <div className="space-y-2">
                  <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Nova data limite (válida até 23:59)</Label>
                  <Input
                    type="date"
                    value={quickValidityDate}
                    onChange={(e) => setQuickValidityDate(e.target.value)}
                    className="h-10 rounded-xl font-medium"
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Atalhos rápidos</span>
                  <div className="flex flex-wrap gap-1.5">
                    <Button type="button" size="sm" variant="outline" className="h-7 text-xs rounded-lg" onClick={() => setQuickValidityDate(addMonthsToToday(6))}>+6 meses</Button>
                    <Button type="button" size="sm" variant="outline" className="h-7 text-xs rounded-lg" onClick={() => setQuickValidityDate(addMonthsToToday(12))}>+1 ano</Button>
                    <Button type="button" size="sm" variant="outline" className="h-7 text-xs rounded-lg" onClick={() => setQuickValidityDate('2027-12-31')}>31/12/2027</Button>
                    <Button type="button" size="sm" variant="outline" className="h-7 text-xs rounded-lg" onClick={() => setQuickValidityDate('2028-12-31')}>31/12/2028</Button>
                    <Button type="button" size="sm" variant="ghost" className="h-7 text-xs rounded-lg text-slate-600" onClick={() => handleSaveQuickValidity(null)} disabled={updateMutation.isPending}>
                      Tornar Vitalício
                    </Button>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t">
                  <Button type="button" variant="outline" onClick={() => setQuickValidityOpen(false)}>Cancelar</Button>
                  <Button type="button" onClick={() => handleSaveQuickValidity()} disabled={updateMutation.isPending}>
                    {updateMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : null}
                    Salvar Validade
                  </Button>
                </div>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Modal de Validade em Lote */}
      <Dialog open={bulkValidityOpen} onOpenChange={setBulkValidityOpen}>
        <DialogContent className="sm:max-w-[540px] rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-black">
              <CalendarDays className="h-5 w-5 text-emerald-600" />
              Atualizar Validade de Acesso em Lote
            </DialogTitle>
            <DialogDescription>
              Aplique uma nova data de vencimento, adicione dias ou libere acesso vitalício para várias matrículas de uma vez.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Quem será atualizado?</Label>
              <Select value={bulkScope} onValueChange={(v) => setBulkScope(v as any)}>
                <SelectTrigger className="h-10 rounded-xl font-semibold text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="expired">Somente matrículas expiradas (respeita curso/turma/situação selecionados)</SelectItem>
                  <SelectItem value="filtered">Todas as matrículas dos filtros atuais</SelectItem>
                  <SelectItem value="all">Todas as matrículas não excluídas do sistema</SelectItem>
                </SelectContent>
              </Select>
              {bulkScope === 'filtered' && (
                <p className="text-[11px] text-muted-foreground">Filtros ativos: {buildFiltersLegend()}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Qual ação aplicar?</Label>
              <Select value={bulkMode} onValueChange={(v) => setBulkMode(v as any)}>
                <SelectTrigger className="h-10 rounded-xl font-semibold text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="set_date">Definir data fixa de validade</SelectItem>
                  <SelectItem value="extend_days">Adicionar dias (a partir de hoje ou da validade atual)</SelectItem>
                  <SelectItem value="clear_lifetime">Tornar vitalício (remover data limite)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {bulkMode === 'set_date' && (
              <div className="space-y-2">
                <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Data limite</Label>
                <Input type="date" value={bulkDate} onChange={(e) => setBulkDate(e.target.value)} className="h-10 rounded-xl font-medium" />
                <div className="flex flex-wrap gap-1.5">
                  <Button type="button" size="sm" variant="outline" className="h-7 text-xs rounded-lg" onClick={() => setBulkDate('2026-12-31')}>31/12/2026</Button>
                  <Button type="button" size="sm" variant="outline" className="h-7 text-xs rounded-lg" onClick={() => setBulkDate('2027-12-31')}>31/12/2027</Button>
                  <Button type="button" size="sm" variant="outline" className="h-7 text-xs rounded-lg" onClick={() => setBulkDate('2028-12-31')}>31/12/2028</Button>
                </div>
              </div>
            )}

            {bulkMode === 'extend_days' && (
              <div className="space-y-2">
                <Label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Quantidade de dias</Label>
                <Input type="number" min={1} max={3650} value={bulkDays} onChange={(e) => setBulkDays(e.target.value)} className="h-10 rounded-xl font-medium" />
                <div className="flex flex-wrap gap-1.5">
                  <Button type="button" size="sm" variant="outline" className="h-7 text-xs rounded-lg" onClick={() => setBulkDays('90')}>+90 dias</Button>
                  <Button type="button" size="sm" variant="outline" className="h-7 text-xs rounded-lg" onClick={() => setBulkDays('180')}>+180 dias</Button>
                  <Button type="button" size="sm" variant="outline" className="h-7 text-xs rounded-lg" onClick={() => setBulkDays('365')}>+1 ano (365d)</Button>
                  <Button type="button" size="sm" variant="outline" className="h-7 text-xs rounded-lg" onClick={() => setBulkDays('730')}>+2 anos (730d)</Button>
                </div>
              </div>
            )}

            <div className="rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900/60 p-3 text-xs text-amber-800 dark:text-amber-200">
              {bulkMode === 'set_date' && `As matrículas selecionadas terão acesso válido até ${formatIsoDateBR(bulkDate) || bulkDate} às 23:59.`}
              {bulkMode === 'extend_days' && `Será adicionado ${bulkDays || 0} dia(s) ao maior valor entre hoje e a validade atual de cada matrícula.`}
              {bulkMode === 'clear_lifetime' && 'As matrículas selecionadas ficarão sem data limite de acesso (vitalício).'}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t">
              <Button type="button" variant="outline" onClick={() => setBulkValidityOpen(false)}>Cancelar</Button>
              <Button
                type="button"
                onClick={handleApplyBulkValidity}
                disabled={bulkValidityMutation.isPending}
                className="bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                {bulkValidityMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : null}
                Aplicar em Lote
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete alert */}
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent className="rounded-3xl border-none shadow-2xl p-8">
          <AlertDialogHeader className="space-y-3">
            <AlertDialogTitle className="text-2xl font-black tracking-tight text-red-600">Excluir Matrícula?</AlertDialogTitle>
            <AlertDialogDescription className="text-base font-medium text-muted-foreground">
              Esta ação removerá todos os registros associados à matrícula <span className="text-foreground font-bold">#{selected?.id}</span>. Este processo é irreversível.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-8 gap-3">
            <AlertDialogCancel className="h-12 rounded-xl border-slate-200 font-bold px-6">Manter Registro</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (!selected?.id) return;
                deleteMutation.mutate(String(selected.id), {
                  onSettled: () => setDeleteOpen(false),
                });
              }}
              className="h-12 rounded-xl bg-red-600 hover:bg-red-700 font-black px-8 shadow-lg shadow-red-200 transition-all active:scale-95"
            >
              Excluir Definitivamente
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}