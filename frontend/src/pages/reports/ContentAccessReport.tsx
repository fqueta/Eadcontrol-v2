import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Activity,
  BarChart3,
  BookOpen,
  Bot,
  Clock,
  Eye,
  FileText,
  Globe,
  Layers,
  Layout,
  Monitor,
  MousePointer2,
  Search,
  Smartphone,
  Sparkles,
  Tablet,
  Users,
  X,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAnalyticsDashboard } from "@/hooks/useAnalyticsDashboard";

function formatNumber(val: number): string {
  return Number(val || 0).toLocaleString("pt-BR");
}

function formatDurationSec(sec: number): string {
  const s = Math.max(0, Math.round(Number(sec || 0)));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem > 0 ? `${m}m ${rem}s` : `${m}m`;
}

const SAO_PAULO_TZ = "America/Sao_Paulo";

function formatDateBR(dateValue: string): string {
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return dateValue;
  return d.toLocaleDateString("pt-BR", { timeZone: SAO_PAULO_TZ });
}

function formatTimeBR(dateValue: string): string {
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("pt-BR", {
    timeZone: SAO_PAULO_TZ,
    hour: "2-digit",
    minute: "2-digit",
  });
}

function toSaoPauloDateKey(dateValue: string): string {
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-CA", { timeZone: SAO_PAULO_TZ });
}

export default function ContentAccessReport() {
  const navigate = useNavigate();
  const [days, setDays] = useState(30);
  const [includeBots, setIncludeBots] = useState(false);
  const [userSearch, setUserSearch] = useState("");
  const [userDateFilter, setUserDateFilter] = useState("");
  const { data, isLoading, isFetching, error } = useAnalyticsDashboard(days, includeBots);

  const getInitials = (name?: string) => {
    if (!name) return "??";
    return name
      .split(" ")
      .filter(Boolean)
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .substring(0, 2);
  };

  const getAvatarColor = (name?: string) => {
    const colors = [
      "bg-blue-500/10 text-blue-600",
      "bg-emerald-500/10 text-emerald-600",
      "bg-amber-500/10 text-amber-600",
      "bg-indigo-500/10 text-indigo-600",
      "bg-rose-500/10 text-rose-600",
      "bg-violet-500/10 text-violet-600",
    ];
    if (!name) return colors[0];
    return colors[name.length % colors.length];
  };

  const overview = data?.overview || {
    total_views: 0,
    active_users: 0,
    unique_visitors: 0,
    unique_sessions: 0,
    returning_visitors: 0,
    new_visitors: 0,
    pages_per_session: 0,
    engaged_sessions: 0,
    engagement_rate: 0,
    avg_time_on_page_sec: 0,
  };
  const trafficSplit = data?.traffic_split || { humans: 0, bots: 0, bot_percent: 0 };
  const devices = data?.devices || { mobile: 0, desktop: 0, tablet: 0 };
  const channels = data?.channels || [];
  const utmCampaigns = data?.utm_campaigns || [];
  const topPages = data?.top_pages || [];
  const topCourses = data?.top_courses || [];
  const topActivities = data?.top_activities || [];
  const chartData = data?.views_chart || [];

  const totalUsersAccess = data?.users_access?.length || 0;
  const hasUserFilter = userSearch.trim() !== "" || userDateFilter !== "";

  const filteredUsers = useMemo(() => {
    const list = data?.users_access || [];
    const q = userSearch.trim().toLowerCase();
    return list.filter((u) => {
      if (userDateFilter && toSaoPauloDateKey(u.last_access) !== userDateFilter) {
        return false;
      }
      if (!q) return true;
      return (
        (u.name || "").toLowerCase().includes(q) ||
        (u.email || "").toLowerCase().includes(q) ||
        String(u.user_id || "").toLowerCase().includes(q)
      );
    });
  }, [data?.users_access, userSearch, userDateFilter]);

  const filteredUsersTotalAccesses = useMemo(
    () => filteredUsers.reduce((acc, u) => acc + Number(u.access_count || 0), 0),
    [filteredUsers]
  );

  const totalDevices = devices.mobile + devices.desktop + devices.tablet;
  const maxChannel = Math.max(1, ...channels.map((c) => c.total));
  const maxPage = Math.max(1, ...topPages.map((p) => p.total));

  if (isLoading) {
    return (
      <div className="flex flex-col justify-center items-center h-64 space-y-4 animate-pulse">
        <div className="h-12 w-12 rounded-2xl bg-primary/10 flex items-center justify-center text-primary">
          <Activity className="h-8 w-8 animate-spin" />
        </div>
        <div className="text-center">
          <p className="text-sm font-black uppercase tracking-widest text-muted-foreground/60">
            Sincronizando Telemetria
          </p>
          <p className="text-xs font-bold text-muted-foreground">
            Calculando audiência, sessões e engajamento...
          </p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <Card className="border-red-200 bg-red-50/50 backdrop-blur-xl rounded-2xl shadow-xl overflow-hidden">
        <CardContent className="p-12 text-center">
          <div className="h-16 w-16 rounded-2xl bg-red-100 flex items-center justify-center text-red-500 mx-auto mb-6">
            <Activity className="h-8 w-8" />
          </div>
          <h3 className="text-xl font-black tracking-tight text-red-900 mb-2">
            Ops! Algo deu errado.
          </h3>
          <p className="text-red-600/80 font-medium mb-8">
            Não conseguimos processar os dados de telemetria neste momento.
          </p>
          <Button
            onClick={() => window.location.reload()}
            className="h-11 px-8 rounded-xl bg-red-500 hover:bg-red-600 text-white font-bold"
          >
            Tentar Novamente
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4 animate-in fade-in duration-300 pb-12">
      {/* Main Analytics Panel (CMSv2 Style) */}
      <Card className="border border-slate-200/80 dark:border-slate-800 shadow-sm bg-white dark:bg-slate-900 rounded-2xl overflow-hidden">
        <CardHeader className="p-5 pb-4 border-b border-slate-100 dark:border-slate-800/80">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-blue-500/10 text-blue-600 flex items-center justify-center shrink-0">
                <BarChart3 className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-lg font-black tracking-tight text-foreground uppercase leading-tight">
                  Audiência &amp; Telemetria de Conteúdo
                </h1>
                <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground/70">
                  Monitoramento de visitas da plataforma (últimos {days} dias ·{" "}
                  {includeBots ? "Humanos + Bots" : "Somente Humanos"})
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant={includeBots ? "secondary" : "outline"}
                size="sm"
                onClick={() => setIncludeBots((prev) => !prev)}
                className="h-8 rounded-lg gap-1.5 text-xs font-bold"
              >
                <Bot className="h-3.5 w-3.5" />
                {includeBots ? "Incluir Bots" : "Somente Humanos"}
              </Button>

              <div className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5">
                {[7, 30, 90].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDays(d)}
                    className={`px-3 py-1 rounded-md text-xs font-bold transition-all ${
                      days === d
                        ? "bg-blue-600 text-white shadow-sm"
                        : "text-slate-600 dark:text-slate-300 hover:text-foreground"
                    }`}
                  >
                    {d}d
                  </button>
                ))}
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-5 space-y-5">
          {/* 5 KPI Cards */}
          <div className={`grid gap-3 md:grid-cols-2 lg:grid-cols-5 ${isFetching ? "opacity-80 transition-opacity" : ""}`}>
            <div className="rounded-xl border border-blue-100 dark:border-blue-900/50 bg-blue-50/50 dark:bg-blue-950/20 p-3.5">
              <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-blue-600">
                <Eye className="h-3.5 w-3.5" />
                Visualizações
              </div>
              <div className="text-2xl font-black tracking-tight text-foreground mt-1.5 leading-none">
                {formatNumber(overview.total_views)}
              </div>
              <p className="text-[11px] font-semibold text-blue-700/80 dark:text-blue-300/80 mt-1.5">
                {formatNumber(overview.active_users)} alunos ativos
              </p>
            </div>

            <div className="rounded-xl border border-emerald-100 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-950/20 p-3.5">
              <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-emerald-600">
                <Users className="h-3.5 w-3.5" />
                Visitantes Únicos
              </div>
              <div className="text-2xl font-black tracking-tight text-foreground mt-1.5 leading-none">
                {formatNumber(overview.unique_visitors)}
              </div>
              <p className="text-[11px] font-semibold text-emerald-700/80 dark:text-emerald-300/80 mt-1.5">
                {formatNumber(overview.returning_visitors)} recorrentes ·{" "}
                {formatNumber(overview.new_visitors)} novos
              </p>
            </div>

            <div className="rounded-xl border border-violet-100 dark:border-violet-900/50 bg-violet-50/50 dark:bg-violet-950/20 p-3.5">
              <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-violet-600">
                <Sparkles className="h-3.5 w-3.5" />
                Sessões
              </div>
              <div className="text-2xl font-black tracking-tight text-foreground mt-1.5 leading-none">
                {formatNumber(overview.unique_sessions)}
              </div>
              <p className="text-[11px] font-semibold text-violet-700/80 dark:text-violet-300/80 mt-1.5">
                {overview.pages_per_session.toFixed(2).replace(".", ",")} pág./sessão
              </p>
            </div>

            <div className="rounded-xl border border-amber-100 dark:border-amber-900/50 bg-amber-50/60 dark:bg-amber-950/20 p-3.5">
              <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-amber-600">
                <Layers className="h-3.5 w-3.5" />
                Engajamento
              </div>
              <div className="text-2xl font-black tracking-tight text-foreground mt-1.5 leading-none">
                {overview.engagement_rate.toFixed(1).replace(".", ",")}%
              </div>
              <p className="text-[11px] font-semibold text-amber-700/80 dark:text-amber-300/80 mt-1.5">
                {overview.pages_per_session.toFixed(2).replace(".", ",")} pág./sessão ·{" "}
                {formatDurationSec(overview.avg_time_on_page_sec)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-slate-50/70 dark:bg-slate-800/40 p-3.5">
              <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-slate-600 dark:text-slate-300">
                <Bot className="h-3.5 w-3.5" />
                Tráfego de Bots
              </div>
              <div className="text-2xl font-black tracking-tight text-foreground mt-1.5 leading-none">
                {formatNumber(trafficSplit.bots)}
              </div>
              <p className="text-[11px] font-semibold text-muted-foreground mt-1.5">
                {trafficSplit.bot_percent.toFixed(1).replace(".", ",")}% do total (
                {formatNumber(trafficSplit.humans)} humanos)
              </p>
            </div>
          </div>

          {/* Area Chart */}
          <div className="pt-1">
            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="eadViewsFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563eb" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#2563eb" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" opacity={0.6} />
                  <XAxis
                    dataKey="date"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 10, fontWeight: 700, fill: "#64748B" }}
                    dy={6}
                    tickFormatter={(date) => {
                      const d = new Date(`${date}T12:00:00`);
                      return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
                    }}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    allowDecimals={false}
                    tick={{ fontSize: 10, fontWeight: 700, fill: "#64748B" }}
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: "12px",
                      border: "1px solid #E2E8F0",
                      boxShadow: "0 8px 24px rgba(15, 23, 42, 0.08)",
                      fontWeight: 700,
                      fontSize: "12px",
                    }}
                    labelFormatter={(date) => {
                      const d = new Date(`${date}T12:00:00`);
                      return d.toLocaleDateString("pt-BR", {
                        day: "2-digit",
                        month: "long",
                        year: "numeric",
                      });
                    }}
                    formatter={(value) => [formatNumber(Number(value)), "Visualizações"]}
                  />
                  <Area
                    type="monotone"
                    dataKey="count"
                    stroke="#2563eb"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#eadViewsFill)"
                    activeDot={{ r: 5, stroke: "#FFF", strokeWidth: 2, fill: "#2563eb" }}
                    name="Visualizações"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Devices & Acquisition Channels */}
          <div className="grid gap-4 lg:grid-cols-2 pt-2">
            {/* Devices */}
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/40 p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-muted-foreground">
                <Smartphone className="h-3.5 w-3.5" />
                Dispositivos
              </div>
              {totalDevices > 0 ? (
                <div className="space-y-3">
                  {[
                    { key: "mobile", label: "Mobile", value: devices.mobile, icon: Smartphone, bar: "bg-blue-600" },
                    { key: "desktop", label: "Desktop", value: devices.desktop, icon: Monitor, bar: "bg-emerald-500" },
                    { key: "tablet", label: "Tablet", value: devices.tablet, icon: Tablet, bar: "bg-amber-500" },
                  ].map((item) => {
                    const pct = totalDevices > 0 ? Math.round((item.value / totalDevices) * 100) : 0;
                    const Icon = item.icon;
                    return (
                      <div key={item.key} className="space-y-1">
                        <div className="flex items-center justify-between text-xs font-bold">
                          <span className="flex items-center gap-1.5 text-foreground">
                            <Icon className="h-3.5 w-3.5 text-muted-foreground" />
                            {item.label}
                          </span>
                          <span className="tabular-nums text-foreground">
                            {formatNumber(item.value)}{" "}
                            <span className="text-muted-foreground font-semibold">({pct}%)</span>
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-200/70 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${item.bar} transition-all duration-500`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground py-4">
                  Os novos acessos passarão a registrar o dispositivo (Mobile, Desktop ou Tablet) automaticamente a partir de agora.
                </p>
              )}
            </div>

            {/* Channels */}
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/40 p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-muted-foreground">
                <Globe className="h-3.5 w-3.5" />
                Canais de Aquisição (Agrupados)
              </div>
              {channels.length > 0 ? (
                <div className="space-y-2.5">
                  {channels.map((ch) => {
                    const pct = Math.max(2, Math.round((ch.total / maxChannel) * 100));
                    return (
                      <div key={ch.channel} className="space-y-1">
                        <div className="flex items-center justify-between text-xs font-bold">
                          <span className="text-foreground truncate pr-2">{ch.channel}</span>
                          <span className="tabular-nums text-emerald-600">{formatNumber(ch.total)}</span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-200/70 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground py-4">Sem dados de canais no período selecionado.</p>
              )}
            </div>
          </div>

          {/* Top Pages & UTM Campaigns */}
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Top Pages */}
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/40 p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-muted-foreground">
                <FileText className="h-3.5 w-3.5" />
                Páginas Mais Visitadas
              </div>
              {topPages.length > 0 ? (
                <div className="space-y-2">
                  {topPages.slice(0, 8).map((page) => {
                    const pct = Math.max(3, Math.round((page.total / maxPage) * 100));
                    return (
                      <div key={page.page_path} className="space-y-1">
                        <div className="flex items-center justify-between text-xs gap-2">
                          <code className="text-[11px] font-semibold text-foreground truncate" title={page.page_path}>
                            {page.page_path}
                          </code>
                          <span className="tabular-nums font-black text-blue-600 shrink-0">
                            {formatNumber(page.total)}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-200/70 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-blue-500/80 transition-all duration-500"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground py-4">Sem páginas registradas no período.</p>
              )}
            </div>

            {/* UTM Campaigns */}
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/40 p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-muted-foreground">
                <Layers className="h-3.5 w-3.5" />
                Campanhas UTM
              </div>
              {utmCampaigns.length > 0 ? (
                <Table>
                  <TableHeader>
                    <TableRow className="border-slate-200/60 hover:bg-transparent">
                      <TableHead className="h-8 px-2 text-[10px] font-black uppercase">Origem / Mídia</TableHead>
                      <TableHead className="h-8 px-2 text-[10px] font-black uppercase">Campanha</TableHead>
                      <TableHead className="h-8 px-2 text-[10px] font-black uppercase text-right">Eventos</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {utmCampaigns.map((utm, idx) => (
                      <TableRow key={`${utm.utm_source}-${utm.utm_campaign}-${idx}`} className="border-slate-100 dark:border-slate-800">
                        <TableCell className="py-2 px-2 text-xs font-semibold">
                          {utm.utm_source}
                          <span className="text-muted-foreground font-normal"> / {utm.utm_medium}</span>
                        </TableCell>
                        <TableCell className="py-2 px-2 text-xs text-muted-foreground truncate max-w-[160px]">
                          {utm.utm_campaign}
                        </TableCell>
                        <TableCell className="py-2 px-2 text-right text-xs font-black tabular-nums">
                          {formatNumber(utm.total)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className="text-xs text-muted-foreground py-4">
                  Nenhuma campanha UTM registrada no período. Links com <code>?utm_source=...</code> passarão a aparecer aqui automaticamente.
                </p>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* EAD Rankings (Preserved) */}
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Top Courses */}
        <Card className="border border-slate-200/80 dark:border-slate-800 shadow-sm bg-white dark:bg-slate-900 rounded-2xl overflow-hidden">
          <CardHeader className="p-5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
                <BookOpen className="h-5 w-5" />
              </div>
              <div>
                <CardTitle className="text-base font-black tracking-tight">Cursos Mais Acessados</CardTitle>
                <CardDescription className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground/60">
                  Top performers da plataforma
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {topCourses.length > 0 ? (
              <Table>
                <TableHeader>
                  <TableRow className="border-none hover:bg-transparent">
                    <TableHead className="text-[10px] font-black uppercase tracking-widest px-6">
                      Identificação do Curso
                    </TableHead>
                    <TableHead className="text-[10px] font-black uppercase tracking-widest text-right px-6">
                      Impacto
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {topCourses.map((course, idx) => (
                    <TableRow key={course.id} className="group border-slate-100/80 dark:border-slate-800/80">
                      <TableCell className="py-3.5 px-6">
                        <div className="flex items-center gap-3">
                          <div className="h-7 w-7 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-[10px] font-black text-slate-500 group-hover:bg-primary group-hover:text-white transition-colors">
                            {idx + 1}
                          </div>
                          <span className="font-bold text-sm text-foreground tracking-tight">
                            {course.title}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-right py-3.5 px-6">
                        <Badge className="h-7 rounded-lg px-3 bg-primary/10 text-primary border-none font-black inline-flex items-center gap-1.5">
                          <Eye className="h-3 w-3" />
                          {formatNumber(course.views)}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <div className="text-center py-12 flex flex-col items-center gap-3">
                <Layout className="h-10 w-10 text-muted-foreground/20" />
                <p className="font-black uppercase tracking-widest text-muted-foreground/40 text-[10px]">
                  Sem dados no momento
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Top Activities */}
        <Card className="border border-slate-200/80 dark:border-slate-800 shadow-sm bg-white dark:bg-slate-900 rounded-2xl overflow-hidden">
          <CardHeader className="p-5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-emerald-500/10 flex items-center justify-center text-emerald-600">
                <Activity className="h-5 w-5" />
              </div>
              <div>
                <CardTitle className="text-base font-black tracking-tight">Atividades Mais Vistas</CardTitle>
                <CardDescription className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground/60">
                  Conteúdo com maior retenção
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {topActivities.length > 0 ? (
              <Table>
                <TableHeader>
                  <TableRow className="border-none hover:bg-transparent">
                    <TableHead className="text-[10px] font-black uppercase tracking-widest px-6">
                      Informação da Atividade
                    </TableHead>
                    <TableHead className="text-[10px] font-black uppercase tracking-widest text-right px-6">
                      Acessos
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {topActivities.map((activity) => (
                    <TableRow key={activity.id} className="group border-slate-100/80 dark:border-slate-800/80">
                      <TableCell className="py-3.5 px-6">
                        <div className="flex flex-col">
                          <span className="font-bold text-sm text-foreground tracking-tight">
                            {activity.title}
                          </span>
                          <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground/60 flex items-center gap-1 mt-0.5">
                            <FileText className="h-3 w-3" />
                            {(activity.type || "unknown").split("/").pop()}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-right py-3.5 px-6">
                        <Badge className="h-7 rounded-lg px-3 bg-emerald-500/10 text-emerald-600 border-none font-black inline-flex items-center gap-1.5">
                          <Activity className="h-3 w-3" />
                          {formatNumber(activity.views)}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <div className="text-center py-12 flex flex-col items-center gap-3">
                <MousePointer2 className="h-10 w-10 text-muted-foreground/20" />
                <p className="font-black uppercase tracking-widest text-muted-foreground/40 text-[10px]">
                  Sem visualizações registradas
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Users Last Access */}
      <Card className="border border-slate-200/80 dark:border-slate-800 shadow-sm bg-white dark:bg-slate-900 rounded-2xl overflow-hidden">
        <CardHeader className="p-5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-indigo-500/10 flex items-center justify-center text-indigo-600">
                <Clock className="h-5 w-5" />
              </div>
              <div>
                <CardTitle className="text-base font-black tracking-tight">Últimos Acessos dos Usuários</CardTitle>
                <CardDescription className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground/60">
                  Registro cronológico de interação · Fuso America/Sao_Paulo
                </CardDescription>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:flex-none sm:w-56">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Filtrar por nome, e-mail ou ID..."
                  className="pl-8 h-8 text-xs rounded-lg bg-white dark:bg-slate-900"
                />
              </div>
              <div className="flex items-center gap-1">
                <Input
                  type="date"
                  value={userDateFilter}
                  onChange={(e) => setUserDateFilter(e.target.value)}
                  className="h-8 w-36 text-xs rounded-lg bg-white dark:bg-slate-900"
                  aria-label="Filtrar por data de acesso"
                />
                {hasUserFilter && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 rounded-lg text-muted-foreground hover:text-foreground"
                    title="Limpar filtros"
                    onClick={() => {
                      setUserSearch("");
                      setUserDateFilter("");
                    }}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge variant="secondary" className="rounded-lg px-2.5 py-1 font-bold text-slate-700 dark:text-slate-200">
              {hasUserFilter
                ? `${formatNumber(filteredUsers.length)} de ${formatNumber(totalUsersAccess)} usuários`
                : `${formatNumber(totalUsersAccess)} usuários`}
            </Badge>
            <Badge className="rounded-lg px-2.5 py-1 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-none font-bold">
              {formatNumber(filteredUsersTotalAccesses)} acessos {hasUserFilter ? "filtrados" : "no período"}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {filteredUsers.length > 0 ? (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-none hover:bg-transparent">
                    <TableHead className="text-[10px] font-black uppercase tracking-widest px-6">
                      Identificação do Aluno
                    </TableHead>
                    <TableHead className="text-[10px] font-black uppercase tracking-widest px-6">
                      Email de Acesso
                    </TableHead>
                    <TableHead className="text-[10px] font-black uppercase tracking-widest text-center px-4">
                      Acessos
                    </TableHead>
                    <TableHead className="text-[10px] font-black uppercase tracking-widest text-right px-6">
                      Data/Hora (BRT)
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredUsers.map((user, idx) => (
                    <TableRow
                      key={`${user.user_id}-${idx}`}
                      className="group border-slate-100/80 dark:border-slate-800/80 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <TableCell className="py-3 px-6">
                        <div className="flex items-center gap-3">
                          <div
                            className={`h-9 w-9 rounded-xl flex items-center justify-center font-black text-xs shrink-0 ${getAvatarColor(user.name)}`}
                          >
                            {getInitials(user.name)}
                          </div>
                          <div
                            className="flex flex-col cursor-pointer"
                            onClick={() => navigate(`/admin/clients/${user.user_id}/view`)}
                          >
                            <span className="font-bold text-sm text-foreground tracking-tight group-hover:text-indigo-600 transition-colors hover:underline">
                              {user.name}
                            </span>
                            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/60 leading-none">
                              ID: {user.user_id}
                            </span>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="py-3 px-6">
                        <span className="text-sm font-medium text-muted-foreground">{user.email}</span>
                      </TableCell>
                      <TableCell className="text-center py-3 px-4">
                        <Badge className="rounded-lg px-2.5 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-none font-black tabular-nums">
                          {formatNumber(user.access_count || 0)}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right py-3 px-6 font-black text-xs text-foreground/80">
                        <div className="flex flex-col items-end">
                          <Badge
                            variant="outline"
                            className="border-indigo-100 bg-indigo-50/40 text-indigo-600 rounded-lg px-2 py-0.5"
                          >
                            {formatDateBR(user.last_access)}
                          </Badge>
                          <span className="text-[9px] mt-1 text-muted-foreground/60 uppercase tracking-widest">
                            {formatTimeBR(user.last_access)}
                          </span>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <div className="text-center py-14 flex flex-col items-center gap-3">
              <Users className="h-10 w-10 text-muted-foreground/20" />
              <p className="font-black uppercase tracking-widest text-muted-foreground/40 text-[10px]">
                {hasUserFilter ? "Nenhum aluno encontrado para os filtros aplicados" : "Nenhum acesso registrado no período"}
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
