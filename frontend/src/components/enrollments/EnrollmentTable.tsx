import React from 'react';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { 
  DropdownMenu, 
  DropdownMenuContent, 
  DropdownMenuItem, 
  DropdownMenuTrigger, 
  DropdownMenuLabel, 
  DropdownMenuSeparator 
} from '@/components/ui/dropdown-menu';
import { 
  Loader2, 
  MoreHorizontal, 
  Eye, 
  Edit, 
  Trash2, 
  BarChart3, 
  Award,
  User,
  BookOpen,
  CalendarDays,
  DollarSign,
  Activity,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ShieldCheck,
  ShieldAlert,
  CalendarClock
} from 'lucide-react';
import { getAccessValidityState } from '@/lib/enrollmentAccess';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { Progress } from '@/components/ui/progress';

/**
 * StatusSwitch
 * pt-BR: Sub-componente de switch com estado local para feedback imediato.
 * en-US: Switch sub-component with local state for immediate feedback.
 */
function StatusSwitch({ checked, onCheckedChange }: { checked: boolean; onCheckedChange: (checked: boolean) => void }) {
  const [localChecked, setLocalChecked] = React.useState(checked);

  // Sync with prop if it changes externally (e.g., after a successful mutation/refetch)
  React.useEffect(() => {
    setLocalChecked(checked);
  }, [checked]);

  const handleToggle = (newValue: boolean) => {
    setLocalChecked(newValue);
    onCheckedChange(newValue);
  };

  return (
    <Switch
      checked={localChecked}
      onCheckedChange={handleToggle}
      className="data-[state=checked]:bg-emerald-500 mx-auto"
    />
  );
}

export interface EnrollmentTableProps {
  items: any[];
  isLoading?: boolean;
  /** Optional flag when a background refetch is happening; not used for UI state here */
  isFetching?: boolean;
  onView?: (item: any) => void;
  onEdit?: (item: any, tab?: string) => void;
  onDelete?: (item: any) => void;
  resolveAmountBRL?: (item: any) => string;
  /**
   * onProgress
   * pt-BR: Abre visualização de progresso do aluno quando situação for 'mat'.
   * en-US: Opens student progress view when situation is 'mat'.
   */
  onProgress?: (item: any) => void;
  /**
   * onGenerateCertificate
   * pt-BR: Ação para gerar/vincular certificado da matrícula selecionada.
   * en-US: Action to generate/link certificate for the selected enrollment.
   */
  onGenerateCertificate?: (item: any) => void;
  onEditAccessValidity?: (item: any) => void;
  onToggleActive?: (item: any, isActive: boolean) => void;
  sortField?: string;
  sortOrder?: 'asc' | 'desc';
  onSort?: (field: string) => void;
  /** Oculta a coluna Cliente quando exibido dentro da ficha do próprio cliente */
  hideClientColumn?: boolean;
}

/**
 * EnrollmentTable
 * pt-BR: Componente de tabela reutilizável para listar matrículas, com visual premium e ações em cada linha.
 * en-US: Reusable table component to list enrollments, with premium visuals and per-row actions.
 */
function SortIcon({ field, sortField, sortOrder }: { field: string; sortField?: string; sortOrder?: 'asc' | 'desc' }) {
  if (sortField !== field) return <ArrowUpDown className="h-3 w-3 opacity-30 group-hover:opacity-100 transition-opacity" />;
  return sortOrder === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />;
}

function SortableHeader({ field, label, sortField, sortOrder, onSort, className, children }: any) {
  return (
    <TableHead className={className}>
      <button
        type="button"
        onClick={() => onSort?.(field)}
        className="group inline-flex items-center gap-1.5 hover:text-foreground transition-colors"
      >
        {children || label}
        <SortIcon field={field} sortField={sortField} sortOrder={sortOrder} />
      </button>
    </TableHead>
  );
}

export default function EnrollmentTable({ 
  items, 
  isLoading, 
  onView, 
  onEdit, 
  onDelete, 
  resolveAmountBRL, 
  onProgress, 
  onGenerateCertificate,
  onToggleActive,
  sortField,
  sortOrder,
  onSort,
  hideClientColumn = false
}: EnrollmentTableProps) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const amountFormatter = resolveAmountBRL || (() => '-');

  /**
   * isMatriculated
   * pt-BR: Determina se a matrícula está em situação 'mat' (matriculado).
   * en-US: Determines if enrollment situation is 'mat' (enrolled).
   */
  function isMatriculated(enroll: any): boolean {
    const s = String(enroll?.situacao ?? enroll?.status ?? enroll?.config?.situacao ?? '').toLowerCase();
    return s.startsWith('mat') || s.startsWith('cur') || s.startsWith('con');
  }
  /**
   * resolveStatusBadge
   * pt-BR: Retorna o componente Badge estilizado de acordo com a situação (Premium).
   * en-US: Returns the Badge component styled according to the situation (Premium).
   */
  

  function resolveStatusBadge(enroll: any) {
    const s = String(enroll?.situacao ?? enroll?.status ?? enroll?.config?.situacao ?? '').toLowerCase();
    
    if (s.startsWith('mat')) {
      return (
        <Badge className="bg-emerald-500/10 text-emerald-600 border-emerald-500/20 hover:bg-emerald-500/20 transition-all font-black text-[10px] uppercase tracking-widest px-2.5 py-0.5 rounded-full ring-1 ring-emerald-500/10">
          Matriculado
        </Badge>
      );
    }
    if (s.startsWith('can')) {
      return (
        <Badge variant="destructive" className="bg-red-500/10 text-red-600 border-red-500/20 hover:bg-red-500/20 transition-all font-black text-[10px] uppercase tracking-widest px-2.5 py-0.5 rounded-full ring-1 ring-red-500/10">
          Cancelado
        </Badge>
      );
    }
    if (s.startsWith('pen') || s.startsWith('agu')) {
      return (
        <Badge className="bg-amber-500/10 text-amber-600 border-amber-500/20 hover:bg-amber-500/20 transition-all font-black text-[10px] uppercase tracking-widest px-2.5 py-0.5 rounded-full ring-1 ring-amber-500/10">
          Pendente
        </Badge>
      );
    }
    if (s.startsWith('fin')) {
      return (
        <Badge className="bg-blue-500/10 text-blue-600 border-blue-500/20 hover:bg-blue-500/20 transition-all font-black text-[10px] uppercase tracking-widest px-2.5 py-0.5 rounded-full ring-1 ring-blue-500/10">
          Finalizado
        </Badge>
      );
    }
    if (s.startsWith('int')) {
      return (
        <Badge className="bg-primary/10 text-primary border-primary/20 hover:bg-primary/20 transition-all font-black text-[10px] uppercase tracking-widest px-2.5 py-0.5 rounded-full ring-1 ring-primary/10">
          Interessado
        </Badge>
      );
    }
    
    return s ? (
      <Badge variant="outline" className="font-black text-[10px] uppercase tracking-widest border-slate-200 py-0.5 px-2.5 rounded-full">
        {s}
      </Badge>
    ) : (
      <span className="text-muted-foreground italic text-xs">não informado</span>
    );
  }

  function resolvePace(enroll: any) {
    const progress = Number(enroll?.progresso ?? enroll?.progress ?? enroll?.meta?.progresso ?? 0);
    
    let colorClass = 'bg-red-500';
    let textColor = 'text-red-600 dark:text-red-400';
    let bgColor = 'bg-red-50/50 dark:bg-red-950/20';
    let label = progress === 0 ? 'Não Iniciado' : 'Em Progresso';

    if (progress === 100) {
      colorClass = 'bg-emerald-500';
      textColor = 'text-emerald-600 dark:text-emerald-400';
      bgColor = 'bg-emerald-50/50 dark:bg-emerald-950/20';
      label = 'Concluído';
    } else if (progress >= 30) {
      colorClass = 'bg-blue-500';
      textColor = 'text-blue-600 dark:text-blue-400';
      bgColor = 'bg-blue-50/50 dark:bg-blue-950/20';
      label = 'Em Progresso';
    }

    const certCount = Number(enroll?.certificate_downloads_count ?? 0);
    const certStudentCount = Number(enroll?.certificate_student_downloads_count ?? 0);
    const certLastRaw = enroll?.certificate_last_downloaded_at;
    const certLastBr = certLastRaw
      ? new Date(certLastRaw).toLocaleString('pt-BR', {
          timeZone: 'America/Sao_Paulo',
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : '';
    const certTitle = certCount > 0
      ? `Certificado baixado ${certCount}x (${certStudentCount} pelo aluno, ${certCount - certStudentCount} equipe/QR)${certLastBr ? ` • Último: ${certLastBr}` : ''}`
      : '';

    return (
      <div className={`p-1.5 px-2 rounded-lg ${bgColor} border border-transparent hover:border-slate-100 dark:hover:border-slate-800 transition-all space-y-1 group/progress`}>
        <div className="flex items-center justify-between px-0.5">
           <span className={`text-[9px] font-black uppercase tracking-tighter ${textColor}`}>{label}</span>
           <span className={`text-[10px] font-black ${textColor}`}>{progress}%</span>
        </div>
        <Progress value={progress} className="h-1 bg-slate-200/50 dark:bg-slate-800/50" indicatorClassName={`${colorClass} transition-all duration-700`} />
        {certCount > 0 && (
          <div className="pt-0.5 flex justify-center">
            <span
              title={certTitle}
              className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-bold border ${
                certStudentCount > 0
                  ? 'bg-emerald-500/10 text-emerald-700 border-emerald-500/25 dark:text-emerald-300'
                  : 'bg-amber-500/10 text-amber-700 border-amber-500/25 dark:text-amber-300'
              }`}
            >
              <Award className="h-2.5 w-2.5 shrink-0" />
              Certificado ({certCount}x)
            </span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 shadow-xs overflow-hidden bg-white dark:bg-slate-900 animate-in fade-in duration-300">
      <Table>
        <TableHeader className="bg-slate-50/80 dark:bg-slate-800/80 border-b border-slate-200/80 dark:border-slate-800">
          <TableRow className="hover:bg-transparent">
            <SortableHeader field="id" label="ID" sortField={sortField} sortOrder={sortOrder} onSort={onSort} className="w-[70px] px-3 py-2 text-[11px] font-black uppercase tracking-wider text-muted-foreground/70" />
            {!hideClientColumn && (
              <SortableHeader field="cliente_nome" label="Cliente" sortField={sortField} sortOrder={sortOrder} onSort={onSort} className="px-3 py-2 text-[11px] font-black uppercase tracking-wider text-muted-foreground/70">
                <div className="flex items-center gap-1.5">
                  <User className="h-3 w-3" /> Cliente
                </div>
              </SortableHeader>
            )}
            <SortableHeader field="curso_nome" label="Curso" sortField={sortField} sortOrder={sortOrder} onSort={onSort} className="px-3 py-2 text-[11px] font-black uppercase tracking-wider text-muted-foreground/70">
              <div className="flex items-center gap-1.5">
                <BookOpen className="h-3 w-3" /> Curso / Turma
              </div>
            </SortableHeader>
            <TableHead className="px-3 py-2 text-center text-[11px] font-black uppercase tracking-wider text-muted-foreground/70">Situação</TableHead>
            <SortableHeader field="validade_acesso" label="Validade" sortField={sortField} sortOrder={sortOrder} onSort={onSort} className="px-3 py-2 text-center text-[11px] font-black uppercase tracking-wider text-muted-foreground/70">
              <div className="flex items-center justify-center gap-1.5">
                <CalendarDays className="h-3 w-3" /> Validade
              </div>
            </SortableHeader>
            <TableHead className="px-3 py-2 text-center text-[11px] font-black uppercase tracking-wider text-muted-foreground/70 min-w-[110px]">
               <div className="flex items-center justify-center gap-1.5">
                  <BarChart3 className="h-3 w-3" /> Progresso
               </div>
            </TableHead>
            <TableHead className="px-3 py-2 text-center text-[11px] font-black uppercase tracking-wider text-muted-foreground/70">Ativo</TableHead>
            <SortableHeader field="valor" label="Valor" sortField={sortField} sortOrder={sortOrder} onSort={onSort} className="px-3 py-2 text-right text-[11px] font-black uppercase tracking-wider text-muted-foreground/70">
              <div className="flex items-center justify-end gap-1.5">
                <DollarSign className="h-3 w-3" /> Valor / Parcelas
              </div>
            </SortableHeader>
            <TableHead className="w-[105px] px-2 py-2 text-center text-[11px] font-black uppercase tracking-wider text-muted-foreground/70 sticky right-0 z-20 bg-slate-50/95 dark:bg-slate-800/95 shadow-[-4px_0_8px_-4px_rgba(0,0,0,0.08)]">Ações</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="divide-y divide-slate-100 dark:divide-slate-800">
          {isLoading ? (
            Array.from({ length: 5 }).map((_, i) => (
              <TableRow key={i} className="animate-pulse">
                <TableCell colSpan={hideClientColumn ? 8 : 9} className="px-3 py-4">
                   <div className="flex items-center gap-3">
                      <div className="h-7 w-7 rounded-lg bg-slate-200 dark:bg-slate-800" />
                      <div className="flex flex-col gap-1.5 flex-1">
                         <div className="h-3.5 bg-slate-200 dark:bg-slate-800 rounded w-1/4" />
                         <div className="h-2.5 bg-slate-200 dark:bg-slate-800 rounded w-1/2 opacity-50" />
                      </div>
                   </div>
                </TableCell>
              </TableRow>
            ))
          ) : items.length === 0 ? (
            <TableRow>
              <TableCell colSpan={hideClientColumn ? 8 : 9} className="h-32 text-center">
                <div className="flex flex-col items-center justify-center gap-1 text-muted-foreground py-4">
                  <div className="h-9 w-9 rounded-xl bg-slate-50 dark:bg-slate-800 flex items-center justify-center border border-dashed border-slate-200 dark:border-slate-700 mb-1">
                    <User className="h-4 w-4 text-slate-300" />
                  </div>
                  <span className="text-xs font-black uppercase tracking-tight text-foreground/60">Nenhuma matrícula encontrada</span>
                  <p className="text-[11px] font-medium max-w-[200px]">Tente ajustar seus filtros ou termos de pesquisa.</p>
                </div>
              </TableCell>
            </TableRow>
          ) : (
            items.map((enroll: any) => {
              const studentName = enroll.cliente_nome || enroll.student_name || enroll.name || '-';
              const formattedAmount = amountFormatter(enroll);
              const rawVal = Number(enroll?.total ?? enroll?.subtotal ?? 0);
              const catalogCourseVal = Number(enroll?.curso_valor ?? 0);
              const isZeroWithCoursePrice = rawVal <= 0 && catalogCourseVal > 0;
              return (
                <TableRow 
                  key={String(enroll.id)} 
                  onDoubleClick={() => onView?.(enroll)}
                  className="group transition-all hover:bg-slate-50/80 dark:hover:bg-slate-800/80 items-center border-transparent cursor-pointer"
                >
                  <TableCell className="px-3 py-2 font-mono text-[10px] font-bold text-muted-foreground/70 group-hover:text-primary transition-colors">
                    {String(enroll.id).padStart(4, '0')}
                  </TableCell>
                  {!hideClientColumn && (
                    <TableCell className="px-3 py-2">
                      <div className="flex items-center gap-2.5">
                        <Avatar className="h-7 w-7 rounded-lg border border-slate-200 dark:border-slate-800 shadow-xs shrink-0">
                          <AvatarFallback className="bg-primary/10 text-primary font-black text-[10px] uppercase">
                            {studentName.substring(0, 2)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="flex flex-col min-w-0">
                          <span className="font-bold text-xs text-foreground/90 group-hover:text-primary transition-colors truncate">{studentName}</span>
                          <span className="text-[10px] font-medium text-muted-foreground truncate">{enroll.email || 'sem email'}</span>
                        </div>
                      </div>
                    </TableCell>
                  )}
                  <TableCell className="px-3 py-2">
                    <div className="flex flex-col gap-0.5 max-w-[260px]">
                      <span className="font-bold text-xs text-foreground/80 truncate group-hover:text-foreground transition-colors">
                        {enroll.curso_nome || enroll.curso_titulo || enroll.course_name || '-'}
                      </span>
                      <div className="flex items-center gap-1">
                        <CalendarDays className="h-3 w-3 text-muted-foreground/60 shrink-0" />
                        <span className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider bg-slate-100 dark:bg-slate-800 px-1.5 py-0.2 rounded truncate">
                          {enroll.turma_nome ?? enroll?.turma?.nome ?? 'Sem turma'}
                        </span>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="px-3 py-2 text-center">
                    {resolveStatusBadge(enroll)}
                  </TableCell>
                  <TableCell className="px-3 py-2 text-center">
                    {(() => {
                      const accessState = getAccessValidityState(enroll?.validade_acesso);
                      const handleClick = (e: React.MouseEvent) => {
                        e.stopPropagation();
                        if (onEditAccessValidity) {
                          onEditAccessValidity(enroll);
                        } else {
                          onEdit?.(enroll, 'acesso');
                        }
                      };
                      if (accessState.status === 'expired') {
                        return (
                          <button
                            type="button"
                            onClick={handleClick}
                            title="Clique para alterar a validade de acesso"
                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold bg-red-100 text-red-700 hover:bg-red-200/80 border border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900/60 transition-colors whitespace-nowrap"
                          >
                            <ShieldAlert className="h-3 w-3 shrink-0" />
                            Expirado • {accessState.formattedDate}
                          </button>
                        );
                      }
                      if (accessState.status === 'expiring_soon') {
                        return (
                          <button
                            type="button"
                            onClick={handleClick}
                            title="Clique para alterar a validade de acesso"
                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold bg-amber-100 text-amber-800 hover:bg-amber-200/80 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900/60 transition-colors whitespace-nowrap"
                          >
                            <CalendarClock className="h-3 w-3 shrink-0" />
                            {accessState.formattedDate}
                          </button>
                        );
                      }
                      if (accessState.status === 'active') {
                        return (
                          <button
                            type="button"
                            onClick={handleClick}
                            title="Clique para alterar a validade de acesso"
                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold bg-emerald-100 text-emerald-700 hover:bg-emerald-200/80 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900/60 transition-colors whitespace-nowrap"
                          >
                            <ShieldCheck className="h-3 w-3 shrink-0" />
                            {accessState.formattedDate}
                          </button>
                        );
                      }
                      return (
                        <button
                          type="button"
                          onClick={handleClick}
                          title="Clique para definir uma data de validade"
                          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700 transition-colors whitespace-nowrap"
                        >
                          Vitalício
                        </button>
                      );
                    })()}
                  </TableCell>
                  <TableCell className="px-3 py-2">
                    {resolvePace(enroll)}
                  </TableCell>
                  <TableCell className="px-3 py-2 text-center">
                    <StatusSwitch
                      checked={String(enroll.ativo).toLowerCase() === 's' || enroll.ativo === 1 || enroll.ativo === '1'}
                      onCheckedChange={(checked) => onToggleActive?.(enroll, checked)}
                    />
                  </TableCell>
                  <TableCell className="px-3 py-2 text-right font-mono">
                    <div className="flex flex-col items-end gap-0.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEdit?.(enroll, 'financeiro');
                        }}
                        title="Clique para gerenciar valores e parcelas"
                        className="font-bold text-xs text-primary/90 hover:text-primary hover:underline tabular-nums transition-colors"
                      >
                        {formattedAmount}
                      </button>
                      {isZeroWithCoursePrice && onEdit && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEdit(enroll, 'financeiro');
                          }}
                          className="text-[9px] font-sans font-bold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-1.5 py-0.5 rounded transition-colors"
                        >
                          Configurar parcelas
                        </button>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="px-2 py-2 text-center sticky right-0 z-10 bg-white/95 dark:bg-slate-900/95 group-hover:bg-slate-50/95 dark:group-hover:bg-slate-800/95 shadow-[-4px_0_8px_-4px_rgba(0,0,0,0.08)]">
                    <div className="flex items-center justify-center gap-1">
                      {onEdit && (
                        <Button
                          variant="ghost"
                          size="sm"
                          title="Financeiro e Parcelas"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEdit(enroll, 'financeiro');
                          }}
                          className="h-7 px-2 rounded-lg text-[10px] font-bold text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 gap-1"
                        >
                          <DollarSign className="h-3 w-3" />
                          <span className="hidden sm:inline">Parcelas</span>
                        </Button>
                      )}
                      <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" className="h-7 w-7 p-0 rounded-lg hover:bg-primary/10 group/btn focus-visible:ring-0">
                          <MoreHorizontal className="h-3.5 w-3.5 text-muted-foreground group-hover/btn:text-primary transition-colors" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-[180px] rounded-xl border-slate-100 dark:border-slate-800 shadow-xl p-1">
                        <DropdownMenuLabel className="text-[9px] font-black text-muted-foreground uppercase tracking-widest px-2 py-1.5">Gerenciamento</DropdownMenuLabel>
                        <DropdownMenuItem onClick={() => onView?.(enroll)} className="cursor-pointer gap-2 font-bold text-xs rounded-lg py-1.5">
                          <Eye className="h-3.5 w-3.5 text-primary" /> 
                          Visualizar
                        </DropdownMenuItem>
                        {isMatriculated(enroll) && Number(user?.permission_id) <= 3 && (
                          <DropdownMenuItem onClick={() => {
                            const courseId = enroll?.id_curso || enroll?.curso_id || enroll?.course_id || '';
                            navigate(`/admin/school/enrollments/${enroll.id}/progress?id_curso=${courseId}`);
                          }} className="cursor-pointer gap-2 font-bold text-xs rounded-lg py-1.5">
                            <BarChart3 className="h-3.5 w-3.5 text-emerald-500" /> 
                            Ver Progresso
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator className="my-1 bg-slate-50 dark:bg-slate-800" />
                        <DropdownMenuLabel className="text-[9px] font-black text-muted-foreground uppercase tracking-widest px-2 py-1.5">Edição Rápida</DropdownMenuLabel>
                        <DropdownMenuItem onClick={() => onEdit?.(enroll, 'principal')} className="cursor-pointer gap-2 font-bold text-xs rounded-lg py-1.5">
                          <User className="h-3.5 w-3.5 text-slate-500" /> 
                          Dados Principais
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => onEdit?.(enroll, 'academico')} className="cursor-pointer gap-2 font-bold text-xs rounded-lg py-1.5">
                          <BookOpen className="h-3.5 w-3.5 text-slate-500" /> 
                          Acadêmico
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => onEdit?.(enroll, 'financeiro')} className="cursor-pointer gap-2 font-bold text-xs rounded-lg py-1.5">
                          <DollarSign className="h-3.5 w-3.5 text-slate-500" /> 
                          Financeiro
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => {
                            if (onEditAccessValidity) {
                              onEditAccessValidity(enroll);
                            } else {
                              onEdit?.(enroll, 'acesso');
                            }
                          }}
                          className="cursor-pointer gap-2 font-bold text-xs rounded-lg py-1.5"
                        >
                          <CalendarDays className="h-3.5 w-3.5 text-slate-500" /> 
                          Alterar validade de acesso
                        </DropdownMenuItem>

                        <DropdownMenuSeparator className="my-1 bg-slate-50 dark:bg-slate-800" />
                        <DropdownMenuItem className="text-red-500 cursor-pointer focus:bg-red-50 focus:text-red-600 gap-2 font-bold text-xs rounded-lg py-1.5" onClick={() => onDelete?.(enroll)}>
                          <Trash2 className="h-3.5 w-3.5" /> 
                          Excluir Registro
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>
    </div>
  );
}