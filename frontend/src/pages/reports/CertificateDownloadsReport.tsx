import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Award,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eraser,
  ExternalLink,
  Filter,
  Globe,
  History,
  Loader2,
  Monitor,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  Tablet,
  User,
  Users,
  XCircle,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Combobox, useComboboxOptions } from '@/components/ui/combobox';
import { useDebounce } from '@/hooks/useDebounce';
import {
  useCertificateDownloadsReport,
  useCertificateEnrollmentsAudit,
  useEnrollmentCertificateDownloads,
} from '@/hooks/certificates';
import { certificatesService } from '@/services/certificatesService';
import { coursesService } from '@/services/coursesService';
import { useTurmasList } from '@/hooks/turmas';
import { useToast } from '@/hooks/use-toast';

const SOURCE_LABELS: Record<string, string> = {
  student_portal: 'Portal do Aluno',
  certificate_view: 'Página do Certificado',
  admin_panel: 'Painel Admin',
  public_validation: 'Validação Pública (QR)',
  print: 'Impressão',
  generic_pdf: 'PDF Genérico',
};

const ROLE_LABELS: Record<string, string> = {
  student: 'Aluno',
  admin: 'Equipe Admin',
  public: 'Público / QR',
};

function RoleBadge({ role }: { role?: string }) {
  if (role === 'student') {
    return (
      <Badge className="bg-emerald-500/10 text-emerald-700 border-emerald-500/20 hover:bg-emerald-500/15 font-bold text-[10px]">
        Aluno
      </Badge>
    );
  }
  if (role === 'admin') {
    return (
      <Badge className="bg-blue-500/10 text-blue-700 border-blue-500/20 hover:bg-blue-500/15 font-bold text-[10px]">
        Equipe Admin
      </Badge>
    );
  }
  return (
    <Badge className="bg-amber-500/10 text-amber-700 border-amber-500/20 hover:bg-amber-500/15 font-bold text-[10px]">
      Público / QR
    </Badge>
  );
}

function DeviceIcon({ type }: { type?: string | null }) {
  if (type === 'mobile') return <Smartphone className="h-3.5 w-3.5 text-muted-foreground shrink-0" />;
  if (type === 'tablet') return <Tablet className="h-3.5 w-3.5 text-muted-foreground shrink-0" />;
  if (type === 'bot') return <Globe className="h-3.5 w-3.5 text-muted-foreground shrink-0" />;
  return <Monitor className="h-3.5 w-3.5 text-muted-foreground shrink-0" />;
}

function escapeCsvCell(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  return `"${s.replace(/"/g, '""')}"`;
}

export default function CertificateDownloadsReport() {
  const navigate = useNavigate();
  const { toast } = useToast();

  const [activeTab, setActiveTab] = useState<'enrollments' | 'logs'>('enrollments');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 350);

  const [downloadedFilter, setDownloadedFilter] = useState<'all' | 'yes' | 'student' | 'no'>('all');
  const [actorRoleFilter, setActorRoleFilter] = useState<'all' | 'student' | 'admin' | 'public'>('all');
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [courseSearch] = useState('');

  const [enrollPage, setEnrollPage] = useState(1);
  const [logsPage, setLogsPage] = useState(1);
  const perPage = 20;

  const [exportingCsv, setExportingCsv] = useState(false);
  const [historyEnrollment, setHistoryEnrollment] = useState<any | null>(null);

  const coursesQuery = useQuery({
    queryKey: ['cursos', 'list', 200, courseSearch],
    queryFn: async () => coursesService.listCourses({ page: 1, per_page: 200, search: courseSearch || undefined }),
    staleTime: 5 * 60 * 1000,
  });
  const courseItems = (coursesQuery.data?.data || []) as any[];
  const courseOptions = useComboboxOptions(courseItems, 'id', 'nome', undefined, (c: any) => String(c?.titulo || ''));

  const classesQuery = useTurmasList(
    { page: 1, per_page: 200, id_curso: selectedCourseId ? Number(selectedCourseId) : undefined },
    { staleTime: 5 * 60 * 1000 }
  );
  const classItems = (classesQuery.data?.data || []) as any[];
  const classOptions = useComboboxOptions(classItems, 'id', 'nome', undefined, (t: any) => String(t?.token || ''));

  const commonParams = useMemo(
    () => ({
      search: debouncedSearch || undefined,
      course_id: selectedCourseId ? Number(selectedCourseId) : undefined,
      turma_id: selectedClassId ? Number(selectedClassId) : undefined,
      date_from: dateFrom || undefined,
      date_to: dateTo || undefined,
    }),
    [debouncedSearch, selectedCourseId, selectedClassId, dateFrom, dateTo]
  );

  const enrollmentsParams = useMemo(
    () => ({
      ...commonParams,
      downloaded: downloadedFilter,
      page: enrollPage,
      per_page: perPage,
      order_by: 'last_downloaded_at',
      order: 'desc',
    }),
    [commonParams, downloadedFilter, enrollPage]
  );

  const logsParams = useMemo(
    () => ({
      ...commonParams,
      actor_role: actorRoleFilter !== 'all' ? actorRoleFilter : undefined,
      page: logsPage,
      per_page: perPage,
    }),
    [commonParams, actorRoleFilter, logsPage]
  );

  const auditQuery = useCertificateEnrollmentsAudit(enrollmentsParams, {
    staleTime: 30 * 1000,
    refetchOnWindowFocus: false,
  });

  const logsQuery = useCertificateDownloadsReport(logsParams, {
    enabled: activeTab === 'logs',
    staleTime: 30 * 1000,
    refetchOnWindowFocus: false,
  });

  const historyQuery = useEnrollmentCertificateDownloads(historyEnrollment?.matricula_id, {
    enabled: Boolean(historyEnrollment?.matricula_id),
    staleTime: 15 * 1000,
  });

  const summary = auditQuery.data?.summary || {
    total_enrollments: 0,
    downloaded_enrollments: 0,
    student_downloaded_enrollments: 0,
    not_downloaded_enrollments: 0,
    unique_clients_downloaded: 0,
    total_downloads: 0,
    student_downloads: 0,
    admin_downloads: 0,
    public_downloads: 0,
    download_rate_percent: 0,
  };

  const enrollRows = (auditQuery.data?.data || []) as any[];
  const enrollCurrentPage = auditQuery.data?.current_page ?? 1;
  const enrollLastPage = auditQuery.data?.last_page ?? 1;
  const enrollTotal = auditQuery.data?.total ?? 0;

  const logRows = (logsQuery.data?.data || []) as any[];
  const logsCurrentPage = logsQuery.data?.current_page ?? 1;
  const logsLastPage = logsQuery.data?.last_page ?? 1;
  const logsTotal = logsQuery.data?.total ?? 0;

  const hasActiveFilters = Boolean(
    search ||
      selectedCourseId ||
      selectedClassId ||
      dateFrom ||
      dateTo ||
      downloadedFilter !== 'all' ||
      actorRoleFilter !== 'all'
  );

  const clearFilters = () => {
    setSearch('');
    setDownloadedFilter('all');
    setActorRoleFilter('all');
    setSelectedCourseId('');
    setSelectedClassId('');
    setDateFrom('');
    setDateTo('');
    setEnrollPage(1);
    setLogsPage(1);
  };

  const handleRefresh = () => {
    auditQuery.refetch();
    if (activeTab === 'logs') {
      logsQuery.refetch();
    }
  };

  const handleExportCsv = async () => {
    setExportingCsv(true);
    try {
      let headers: string[] = [];
      let csvRows: string[][] = [];
      const dateSuffix = new Date().toISOString().slice(0, 10);
      let fileName = `auditoria_certificados_${dateSuffix}.csv`;

      if (activeTab === 'enrollments') {
        const allItems: any[] = [];
        let page = 1;
        let lastPage = 1;
        do {
          const resp = await certificatesService.getEnrollmentsAudit({
            ...commonParams,
            downloaded: downloadedFilter,
            page,
            per_page: 100,
            order_by: 'last_downloaded_at',
            order: 'desc',
          });
          const batch = Array.isArray(resp?.data) ? resp.data : [];
          allItems.push(...batch);
          lastPage = Number(resp?.last_page || 1);
          page += 1;
        } while (page <= lastPage && page <= 50);

        headers = [
          'Matricula ID',
          'Aluno',
          'E-mail',
          'CPF',
          'Telefone',
          'Curso',
          'Turma',
          'Situacao',
          'Progresso (%)',
          'Certificado Baixado',
          'Total Downloads',
          'Downloads Aluno',
          'Downloads Admin',
          'Downloads Publico/QR',
          'Primeiro Download (BRT)',
          'Ultimo Download (BRT)',
        ];
        csvRows = allItems.map((r) => [
          String(r.matricula_id ?? ''),
          String(r.student_name ?? ''),
          String(r.student_email ?? ''),
          String(r.student_cpf ?? ''),
          String(r.student_phone ?? ''),
          String(r.course_name ?? ''),
          String(r.turma_nome ?? ''),
          String(r.situacao ?? ''),
          String(r.progresso ?? 0),
          r.certificate_downloaded ? 'Sim' : 'Não',
          String(r.downloads_count ?? 0),
          String(r.student_downloads_count ?? 0),
          String(r.admin_downloads_count ?? 0),
          String(r.public_downloads_count ?? 0),
          String(r.first_downloaded_at_br ?? ''),
          String(r.last_downloaded_at_br ?? ''),
        ]);
        fileName = `auditoria_certificados_matriculas_${dateSuffix}.csv`;
      } else {
        const allItems: any[] = [];
        let page = 1;
        let lastPage = 1;
        do {
          const resp = await certificatesService.getDownloadsReport({
            ...commonParams,
            actor_role: actorRoleFilter !== 'all' ? actorRoleFilter : undefined,
            page,
            per_page: 100,
          });
          const batch = Array.isArray(resp?.data) ? resp.data : [];
          allItems.push(...batch);
          lastPage = Number(resp?.last_page || 1);
          page += 1;
        } while (page <= lastPage && page <= 50);

        headers = [
          'Data/Hora (BRT)',
          'Matricula ID',
          'Aluno',
          'E-mail',
          'Curso',
          'Turma',
          'Quem Baixou',
          'Perfil',
          'Origem',
          'Modelo Certificado',
          'IP',
          'Dispositivo',
        ];
        csvRows = allItems.map((r) => [
          String(r.downloaded_at_br ?? ''),
          String(r.matricula_id ?? ''),
          String(r.student_name ?? ''),
          String(r.student_email ?? ''),
          String(r.course_name ?? ''),
          String(r.turma_nome ?? ''),
          String(r.actor_name ?? ''),
          ROLE_LABELS[r.actor_role] || String(r.actor_role ?? ''),
          SOURCE_LABELS[r.source] || String(r.source ?? ''),
          String(r.model_name ?? ''),
          String(r.ip_address ?? ''),
          String(r.device_type ?? ''),
        ]);
        fileName = `auditoria_certificados_log_${dateSuffix}.csv`;
      }

      const csvContent =
        '\uFEFF' +
        [headers.map(escapeCsvCell).join(';'), ...csvRows.map((row) => row.map(escapeCsvCell).join(';'))].join('\n');

      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      toast({ title: 'CSV exportado', description: `${csvRows.length} registro(s) exportado(s) com sucesso.` });
    } catch (err: any) {
      toast({
        title: 'Falha ao exportar CSV',
        description: err?.message || 'Não foi possível gerar o arquivo CSV.',
        variant: 'destructive',
      });
    } finally {
      setExportingCsv(false);
    }
  };

  return (
    <div className="space-y-4 p-4 md:p-6 max-w-[1600px] mx-auto animate-in fade-in duration-300 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-4">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-foreground flex items-center gap-2">
            <Award className="h-6 w-6 text-primary" />
            Auditoria de Certificados Baixados
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Rastreie quais matrículas e clientes já baixaram o certificado, quem realizou o download, origem, IP e histórico completo.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button variant="outline" size="sm" onClick={handleRefresh} disabled={auditQuery.isFetching || logsQuery.isFetching} className="gap-1.5">
            <RefreshCw className={`h-4 w-4 ${auditQuery.isFetching || logsQuery.isFetching ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>
          <Button size="sm" onClick={handleExportCsv} disabled={exportingCsv} className="gap-1.5">
            {exportingCsv ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            Exportar CSV
          </Button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <Card
          className="border-emerald-200/70 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/20 cursor-pointer hover:shadow-sm transition-shadow"
          onClick={() => {
            setActiveTab('enrollments');
            setDownloadedFilter('yes');
            setEnrollPage(1);
          }}
        >
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700/80 dark:text-emerald-400">
                Matrículas que Baixaram
              </p>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-2xl font-black text-emerald-700 dark:text-emerald-300">
                  {summary.downloaded_enrollments}
                </span>
                <span className="text-xs font-bold text-emerald-600/80">
                  ({summary.download_rate_percent}%)
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                de {summary.total_enrollments} matrícula(s) no filtro
              </p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-emerald-500/15 text-emerald-600 flex items-center justify-center shrink-0">
              <CheckCircle2 className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card
          className="border-slate-200/80 dark:border-slate-800 cursor-pointer hover:shadow-sm transition-shadow"
          onClick={() => {
            setActiveTab('enrollments');
            setDownloadedFilter('no');
            setEnrollPage(1);
          }}
        >
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Ainda Não Baixaram
              </p>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-2xl font-black text-foreground">
                  {summary.not_downloaded_enrollments}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Clique para filtrar pendentes
              </p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center shrink-0">
              <XCircle className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-blue-200/70 dark:border-blue-900/50 bg-blue-50/30 dark:bg-blue-950/15">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-blue-700/80 dark:text-blue-400">
                Clientes Únicos
              </p>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-2xl font-black text-blue-700 dark:text-blue-300">
                  {summary.unique_clients_downloaded}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {summary.student_downloaded_enrollments} matrícula(s) baixada(s) pelo aluno
              </p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-blue-500/15 text-blue-600 flex items-center justify-center shrink-0">
              <Users className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-amber-200/70 dark:border-amber-900/50 bg-amber-50/30 dark:bg-amber-950/15">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700/80 dark:text-amber-400">
                Total de Downloads
              </p>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-2xl font-black text-amber-700 dark:text-amber-300">
                  {summary.total_downloads}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {summary.student_downloads} aluno • {summary.admin_downloads} admin • {summary.public_downloads} QR
              </p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-amber-500/15 text-amber-600 flex items-center justify-center shrink-0">
              <Download className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filters Card */}
      <Card className="border border-slate-200/80 dark:border-slate-800 shadow-xs">
        <CardHeader className="py-2.5 px-4 bg-slate-50/70 dark:bg-slate-800/60 border-b">
          <div className="flex items-center justify-between">
            <CardTitle className="text-xs font-black uppercase tracking-wider flex items-center gap-2 text-muted-foreground">
              <Filter className="h-3.5 w-3.5 text-primary" /> Filtros
            </CardTitle>
            {hasActiveFilters && (
              <Button variant="ghost" size="sm" onClick={clearFilters} className="h-7 px-2 text-xs text-red-500 hover:text-red-600 hover:bg-red-50 gap-1">
                <Eraser className="h-3 w-3" /> Limpar filtros
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="space-y-1">
              <Label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Status</Label>
              <Select
                value={downloadedFilter}
                onValueChange={(v) => {
                  setDownloadedFilter(v as any);
                  setEnrollPage(1);
                }}
              >
                <SelectTrigger className="h-9 text-xs font-semibold">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos</SelectItem>
                  <SelectItem value="yes">Já baixaram</SelectItem>
                  <SelectItem value="student">Baixado pelo aluno</SelectItem>
                  <SelectItem value="no">Ainda não baixaram</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Curso</Label>
              <Combobox
                options={courseOptions}
                value={selectedCourseId}
                onValueChange={(val) => {
                  setSelectedCourseId(val);
                  setSelectedClassId('');
                  setEnrollPage(1);
                  setLogsPage(1);
                }}
                placeholder="Todos os cursos"
                disabled={coursesQuery.isLoading}
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Turma</Label>
              <Combobox
                options={classOptions}
                value={selectedClassId}
                onValueChange={(val) => {
                  setSelectedClassId(val);
                  setEnrollPage(1);
                  setLogsPage(1);
                }}
                placeholder="Todas as turmas"
                disabled={classesQuery.isLoading}
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Busca</Label>
              <div className="relative">
                <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Aluno, e-mail, CPF, #ID..."
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setEnrollPage(1);
                    setLogsPage(1);
                  }}
                  className="h-9 pl-8 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Data inicial (BRT)</Label>
              <Input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setEnrollPage(1);
                  setLogsPage(1);
                }}
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Data final (BRT)</Label>
              <Input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setEnrollPage(1);
                  setLogsPage(1);
                }}
                className="h-9 text-xs"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as 'enrollments' | 'logs')} className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <TabsList className="bg-muted/60 p-1 rounded-xl w-fit">
            <TabsTrigger value="enrollments" className="rounded-lg text-xs font-bold gap-1.5 px-3">
              <Award className="h-3.5 w-3.5" /> Por Matrícula / Cliente
            </TabsTrigger>
            <TabsTrigger value="logs" className="rounded-lg text-xs font-bold gap-1.5 px-3">
              <History className="h-3.5 w-3.5" /> Histórico de Downloads (Log)
            </TabsTrigger>
          </TabsList>

          {activeTab === 'logs' && (
            <div className="flex items-center gap-2">
              <Label className="text-xs font-bold text-muted-foreground whitespace-nowrap">Quem baixou:</Label>
              <Select
                value={actorRoleFilter}
                onValueChange={(v) => {
                  setActorRoleFilter(v as any);
                  setLogsPage(1);
                }}
              >
                <SelectTrigger className="h-9 w-[170px] text-xs font-semibold">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos</SelectItem>
                  <SelectItem value="student">Aluno</SelectItem>
                  <SelectItem value="admin">Equipe Admin</SelectItem>
                  <SelectItem value="public">Validação Pública (QR)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
        </div>

        {/* Tab 1: By Enrollment */}
        <TabsContent value="enrollments" className="space-y-3 outline-none">
          <Card className="border border-slate-200/80 dark:border-slate-800 overflow-hidden shadow-xs">
            <Table>
              <TableHeader className="bg-slate-50/80 dark:bg-slate-800/80">
                <TableRow>
                  <TableHead className="w-[85px] text-[11px] font-black uppercase">Matrícula</TableHead>
                  <TableHead className="text-[11px] font-black uppercase">Cliente / E-mail</TableHead>
                  <TableHead className="text-[11px] font-black uppercase">Curso / Turma</TableHead>
                  <TableHead className="w-[120px] text-[11px] font-black uppercase text-center">Progresso</TableHead>
                  <TableHead className="w-[180px] text-[11px] font-black uppercase text-center">Certificado</TableHead>
                  <TableHead className="w-[140px] text-[11px] font-black uppercase">1º Download</TableHead>
                  <TableHead className="w-[140px] text-[11px] font-black uppercase">Último Download</TableHead>
                  <TableHead className="w-[170px] text-[11px] font-black uppercase text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {auditQuery.isLoading ? (
                  <TableRow>
                    <TableCell colSpan={8} className="h-32 text-center">
                      <div className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin text-primary" /> Carregando auditoria...
                      </div>
                    </TableCell>
                  </TableRow>
                ) : enrollRows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="h-32 text-center text-muted-foreground text-sm">
                      Nenhuma matrícula encontrada com os filtros selecionados.
                    </TableCell>
                  </TableRow>
                ) : (
                  enrollRows.map((row) => {
                    const downloaded = Boolean(row.certificate_downloaded);
                    const studentDownloads = Number(row.student_downloads_count || 0);
                    const adminDownloads = Number(row.admin_downloads_count || 0);
                    const publicDownloads = Number(row.public_downloads_count || 0);
                    return (
                      <TableRow key={row.matricula_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <TableCell className="font-mono text-xs font-bold text-muted-foreground">
                          #{String(row.matricula_id).padStart(4, '0')}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col min-w-0 max-w-[240px]">
                            <span className="font-bold text-xs text-foreground truncate">{row.student_name}</span>
                            <span className="text-[11px] text-muted-foreground truncate">{row.student_email || 'sem e-mail'}</span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col gap-0.5 max-w-[260px]">
                            <span className="font-semibold text-xs text-foreground/90 truncate">{row.course_name || '-'}</span>
                            <span className="text-[10px] font-medium text-muted-foreground truncate">
                              {row.turma_nome || 'Sem turma'}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[10px] font-bold">
                              <span className="text-muted-foreground">Concl.</span>
                              <span>{row.progresso ?? 0}%</span>
                            </div>
                            <Progress value={Number(row.progresso || 0)} className="h-1.5" />
                          </div>
                        </TableCell>
                        <TableCell className="text-center">
                          {downloaded ? (
                            <div className="inline-flex flex-col items-center gap-0.5">
                              <Badge
                                className={
                                  studentDownloads > 0
                                    ? 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30 font-bold text-[10px]'
                                    : 'bg-amber-500/15 text-amber-700 border-amber-500/30 font-bold text-[10px]'
                                }
                              >
                                <Award className="h-3 w-3 mr-1" />
                                Baixado {row.downloads_count}x
                              </Badge>
                              <span className="text-[9px] text-muted-foreground font-medium">
                                {studentDownloads} aluno • {adminDownloads} admin{publicDownloads > 0 ? ` • ${publicDownloads} QR` : ''}
                              </span>
                            </div>
                          ) : (
                            <Badge variant="outline" className="text-[10px] font-semibold text-muted-foreground">
                              Não baixado
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-xs font-medium text-muted-foreground whitespace-nowrap">
                          {row.first_downloaded_at_br || '—'}
                        </TableCell>
                        <TableCell className="text-xs font-semibold text-foreground/85 whitespace-nowrap">
                          {row.last_downloaded_at_br || '—'}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 px-2 text-[11px] font-semibold gap-1"
                              onClick={() => setHistoryEnrollment(row)}
                              disabled={!downloaded}
                              title={downloaded ? 'Ver histórico de downloads' : 'Sem downloads registrados'}
                            >
                              <History className="h-3 w-3" /> Histórico
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              onClick={() => navigate(`/admin/school/enrollments/view/${row.matricula_id}`)}
                              title="Abrir matrícula"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </Card>

          <div className="flex items-center justify-between px-1">
            <span className="text-xs text-muted-foreground font-medium">
              {enrollTotal} matrícula(s) encontrada(s)
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-8 px-2"
                onClick={() => setEnrollPage((p) => Math.max(1, p - 1))}
                disabled={enrollCurrentPage <= 1 || auditQuery.isFetching}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="text-xs font-bold text-muted-foreground">
                Página {enrollCurrentPage} de {enrollLastPage}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="h-8 px-2"
                onClick={() => setEnrollPage((p) => Math.min(enrollLastPage, p + 1))}
                disabled={enrollCurrentPage >= enrollLastPage || auditQuery.isFetching}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </TabsContent>

        {/* Tab 2: Individual Downloads Log */}
        <TabsContent value="logs" className="space-y-3 outline-none">
          <Card className="border border-slate-200/80 dark:border-slate-800 overflow-hidden shadow-xs">
            <Table>
              <TableHeader className="bg-slate-50/80 dark:bg-slate-800/80">
                <TableRow>
                  <TableHead className="w-[140px] text-[11px] font-black uppercase">Data/Hora (BRT)</TableHead>
                  <TableHead className="text-[11px] font-black uppercase">Aluno / Matrícula</TableHead>
                  <TableHead className="text-[11px] font-black uppercase">Curso / Turma</TableHead>
                  <TableHead className="text-[11px] font-black uppercase">Quem baixou</TableHead>
                  <TableHead className="text-[11px] font-black uppercase">Origem</TableHead>
                  <TableHead className="text-[11px] font-black uppercase">Modelo</TableHead>
                  <TableHead className="text-[11px] font-black uppercase">IP / Dispositivo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logsQuery.isLoading ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-32 text-center">
                      <div className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin text-primary" /> Carregando histórico...
                      </div>
                    </TableCell>
                  </TableRow>
                ) : logRows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-32 text-center text-muted-foreground text-sm">
                      Nenhum download registrado com os filtros selecionados.
                    </TableCell>
                  </TableRow>
                ) : (
                  logRows.map((log) => (
                    <TableRow key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <TableCell className="text-xs font-semibold whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                          {log.downloaded_at_br || '—'}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col max-w-[230px]">
                          <button
                            type="button"
                            onClick={() => navigate(`/admin/school/enrollments/view/${log.matricula_id}`)}
                            className="font-bold text-xs text-primary hover:underline text-left truncate"
                          >
                            {log.student_name}
                          </button>
                          <span className="text-[10px] font-mono text-muted-foreground">
                            Matrícula #{log.matricula_id}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col max-w-[220px]">
                          <span className="font-semibold text-xs truncate">{log.course_name || '—'}</span>
                          <span className="text-[10px] text-muted-foreground truncate">{log.turma_nome || 'Sem turma'}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col items-start gap-1">
                          <span className="text-xs font-semibold truncate max-w-[180px]">{log.actor_name}</span>
                          <RoleBadge role={log.actor_role} />
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-[10px] font-semibold">
                          {SOURCE_LABELS[log.source] || log.source}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground truncate max-w-[160px]">
                        {log.model_name || '—'}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5 text-xs font-mono text-muted-foreground">
                          <DeviceIcon type={log.device_type} />
                          <span>{log.ip_address || '—'}</span>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </Card>

          <div className="flex items-center justify-between px-1">
            <span className="text-xs text-muted-foreground font-medium">
              {logsTotal} download(s) registrado(s)
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-8 px-2"
                onClick={() => setLogsPage((p) => Math.max(1, p - 1))}
                disabled={logsCurrentPage <= 1 || logsQuery.isFetching}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="text-xs font-bold text-muted-foreground">
                Página {logsCurrentPage} de {logsLastPage}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="h-8 px-2"
                onClick={() => setLogsPage((p) => Math.min(logsLastPage, p + 1))}
                disabled={logsCurrentPage >= logsLastPage || logsQuery.isFetching}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {/* History Dialog */}
      <Dialog open={Boolean(historyEnrollment)} onOpenChange={(open) => !open && setHistoryEnrollment(null)}>
        <DialogContent className="sm:max-w-[700px] max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <History className="h-5 w-5 text-primary" />
              Histórico de Downloads — Matrícula #{historyEnrollment?.matricula_id}
            </DialogTitle>
            <DialogDescription>
              {historyEnrollment?.student_name} • {historyEnrollment?.course_name || 'Curso'}
            </DialogDescription>
          </DialogHeader>

          {historyQuery.isLoading ? (
            <div className="py-10 text-center text-sm text-muted-foreground flex items-center justify-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-primary" /> Carregando histórico...
            </div>
          ) : ((historyQuery.data?.data || []) as any[]).length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              Nenhum download registrado para esta matrícula.
            </div>
          ) : (
            <div className="space-y-3 py-2">
              {historyQuery.data?.summary && (
                <div className="flex flex-wrap gap-2 text-xs">
                  <Badge className="bg-emerald-500/15 text-emerald-700 border-emerald-500/30">
                    Total: {historyQuery.data.summary.total_downloads}x
                  </Badge>
                  <Badge variant="outline">Aluno: {historyQuery.data.summary.student_downloads}x</Badge>
                  <Badge variant="outline">Admin: {historyQuery.data.summary.admin_downloads}x</Badge>
                  <Badge variant="outline">QR: {historyQuery.data.summary.public_downloads}x</Badge>
                  {historyQuery.data.summary.first_downloaded_at_br && (
                    <Badge variant="secondary" className="gap-1">
                      <Calendar className="h-3 w-3" /> 1º: {historyQuery.data.summary.first_downloaded_at_br}
                    </Badge>
                  )}
                </div>
              )}

              <div className="divide-y border rounded-xl overflow-hidden">
                {((historyQuery.data?.data || []) as any[]).map((ev) => (
                  <div key={ev.id} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-card">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold flex items-center gap-1">
                          <User className="h-3.5 w-3.5 text-muted-foreground" />
                          {ev.actor_name}
                        </span>
                        <RoleBadge role={ev.actor_role} />
                        <Badge variant="outline" className="text-[10px]">
                          {SOURCE_LABELS[ev.source] || ev.source}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                        {ev.model_name && (
                          <span className="inline-flex items-center gap-1">
                            <ShieldCheck className="h-3 w-3" /> {ev.model_name}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 font-mono">
                          <DeviceIcon type={ev.device_type} />
                          IP: {ev.ip_address || '—'}
                        </span>
                      </div>
                    </div>
                    <div className="text-xs font-semibold text-muted-foreground whitespace-nowrap flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      {ev.downloaded_at_br || '—'}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
