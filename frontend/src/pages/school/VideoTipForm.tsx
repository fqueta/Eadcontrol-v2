import { useState, useEffect, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Save, Loader2, Play, Youtube, Video, Link2, Eye, Film, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { integrationsService } from '@/services/integrationsService';
import { CustomVideoPlayer } from '@/components/common/CustomVideoPlayer';
import { ScreenRecorderModal } from '@/components/recorder/ScreenRecorderModal';
import type { MediaFile } from '@/types/media';
import {
  videoTipsService,
  extractVideoMeta,
  VideoTipCreateInput,
  VideoTip,
} from '@/services/videoTipsService';

interface Props {
  mode: 'create' | 'edit';
}

/**
 * VideoTipForm
 * pt-BR: Formulário de criação e edição de vídeo/dica da escola.
 *        Detecta automaticamente o provider (YouTube/Vimeo) e extrai
 *        thumbnail e embed_url ao colar a URL do vídeo.
 * en-US: Create/edit form for school video tips.
 *        Automatically detects provider (YouTube/Vimeo) and extracts
 *        thumbnail and embed_url when the video URL is pasted.
 */
export default function VideoTipForm({ mode }: Props) {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // ── Form state ────────────────────────────────────────────────
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [excerpt, setExcerpt] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [menuOrder, setMenuOrder] = useState(0);
  const [published, setPublished] = useState(false);
  const [category, setCategory] = useState('');
  const [preview, setPreview] = useState<{ thumbnail: string | null; embed_url: string; provider: string } | null>(null);
  const [showPlayer, setShowPlayer] = useState(false);
  const [recorderOpen, setRecorderOpen] = useState(false);
  const [mediaModalOpen, setMediaModalOpen] = useState(false);
  const [mediaFiles, setMediaFiles] = useState<MediaFile[]>([]);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [mediaSearch, setMediaSearch] = useState('');

  const loadMediaLibrary = useCallback(async (searchTerm = '') => {
    setMediaLoading(true);
    try {
      const res = await integrationsService.listMediaFiles({
        search: searchTerm.trim() || undefined,
        per_page: 40,
      });
      setMediaFiles(res?.data || []);
    } catch {
      toast({ title: 'Erro ao carregar a Mediateca.', variant: 'destructive' });
    } finally {
      setMediaLoading(false);
    }
  }, [toast]);

  const handleSelectMediaFile = useCallback((file: MediaFile) => {
    const url = file.effective_stream_url || file.hls_url || file.public_url || '';
    if (!url) return;
    setVideoUrl(url);
    setShowPlayer(true);
    setPreview({
      thumbnail: file.thumbnail_url || null,
      embed_url: url,
      provider: 'r2',
    });
    if (!title.trim() && file.original_name) {
      setTitle(file.original_name.replace(/\.[^/.]+$/, ''));
    }
    setMediaModalOpen(false);
  }, [title]);

  // ── Carregar dados (modo edição) ─────────────────────────────
  const { data: existingPost, isLoading: loadingEdit } = useQuery<VideoTip>({
    queryKey: ['video-tip-edit', id],
    queryFn: async () => {
      const raw = await videoTipsService.adminList({ per_page: 100 });
      const items: any[] = raw?.data ?? raw?.items ?? [];
      const found = items.find((p: any) => String(p.ID ?? p.id) === String(id));
      return found;
    },
    enabled: mode === 'edit' && !!id,
    staleTime: 0,
  });

  useEffect(() => {
    if (mode === 'edit' && existingPost) {
      setTitle(existingPost.post_title ?? existingPost.title ?? '');
      setDescription(existingPost.post_content ?? existingPost.description ?? '');
      setExcerpt(existingPost.post_excerpt ?? existingPost.excerpt ?? '');
      setMenuOrder(existingPost.menu_order ?? 0);
      setPublished((existingPost.post_status ?? 'draft') === 'publish');
      const cfg = (existingPost.config ?? {}) as any;
      const url = cfg.video_url ?? existingPost.video_url ?? '';
      setCategory(cfg.category ?? '');
      setVideoUrl(url);
      if (url) {
        const meta = extractVideoMeta(url);
        setPreview({ thumbnail: meta.thumbnail, embed_url: meta.embed_url, provider: meta.provider });
      }
    }
  }, [existingPost, mode]);

  // ── Extração automática ao digitar URL ───────────────────────
  const handleUrlChange = useCallback((value: string) => {
    setVideoUrl(value);
    setShowPlayer(false);
    if (!value.trim()) { setPreview(null); return; }
    try {
      const meta = extractVideoMeta(value);
      setPreview({ thumbnail: meta.thumbnail, embed_url: meta.embed_url, provider: meta.provider });
    } catch {
      setPreview(null);
    }
  }, []);

  // ── Mutações ──────────────────────────────────────────────────
  const createMutation = useMutation({
    mutationFn: (data: VideoTipCreateInput) => videoTipsService.adminCreate(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'video-tips'] });
      toast({ title: 'Vídeo criado com sucesso!' });
      navigate('/admin/school/video-tips');
    },
    onError: () => toast({ title: 'Erro ao criar vídeo.', variant: 'destructive' }),
  });

  const updateMutation = useMutation({
    mutationFn: (data: VideoTipCreateInput) =>
      videoTipsService.adminUpdate(Number(id), data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'video-tips'] });
      queryClient.invalidateQueries({ queryKey: ['video-tip-edit', id] });
      toast({ title: 'Vídeo atualizado com sucesso!' });
      navigate('/admin/school/video-tips');
    },
    onError: () => toast({ title: 'Erro ao atualizar vídeo.', variant: 'destructive' }),
  });

  const isSaving = createMutation.isPending || updateMutation.isPending;

  // ── Submit ────────────────────────────────────────────────────
  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      toast({ title: 'O título é obrigatório.', variant: 'destructive' });
      return;
    }
    if (!videoUrl.trim()) {
      toast({ title: 'Informe a URL do vídeo.', variant: 'destructive' });
      return;
    }
    const meta = extractVideoMeta(videoUrl);
    const payload: VideoTipCreateInput = {
      post_title: title.trim(),
      post_content: description.trim() || undefined,
      post_excerpt: excerpt.trim() || undefined,
      post_status: published ? 'publish' : 'draft',
      post_type: 'video_tip',
      menu_order: menuOrder,
      config: {
        ...meta,
        category: category.trim() || undefined
      },
    };
    if (mode === 'create') createMutation.mutate(payload);
    else updateMutation.mutate(payload);
  }

  if (mode === 'edit' && loadingEdit) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <>
    <form onSubmit={handleSubmit} className="space-y-6 p-6 w-full">
      {/* ── Header ── */}
      <div className="flex items-center gap-3">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => navigate('/admin/school/video-tips')}
          id="btn-voltar-video"
        >
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <div>
          <h1 className="text-xl font-bold">
            {mode === 'create' ? 'Novo Vídeo / Dica' : 'Editar Vídeo'}
          </h1>
          <p className="text-sm text-muted-foreground">
            Cole uma URL do YouTube/Vimeo, escolha da Mediateca ou grave a tela diretamente.
          </p>
        </div>
        <div className="ml-auto">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => window.open('/aluno', '_blank')}
            className="gap-2"
            id="btn-visao-aluno-form"
          >
            <Eye className="w-4 h-4" />
            Visão do Aluno
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* ── Coluna principal ── */}
        <div className="lg:col-span-3 space-y-5">
          {/* URL do vídeo */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Link2 className="w-4 h-4 text-violet-500" />
                URL do Vídeo
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setMediaModalOpen(true);
                    void loadMediaLibrary(mediaSearch);
                  }}
                >
                  <Film className="w-4 h-4 mr-1.5" />
                  Escolher da Mediateca
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="bg-rose-600 hover:bg-rose-700 text-white"
                  onClick={() => setRecorderOpen(true)}
                >
                  <Video className="w-4 h-4 mr-1.5" />
                  Gravar Tela
                </Button>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="input-video-url">Link do Vídeo (YouTube, Vimeo ou Mediateca) *</Label>
                <Input
                  id="input-video-url"
                  placeholder="https://youtu.be/..., https://vimeo.com/... ou selecione da Mediateca"
                  value={videoUrl}
                  onChange={(e) => handleUrlChange(e.target.value)}
                  className="font-mono text-sm"
                />
              </div>

              {/* Preview automático */}
              {preview && (
                <div className="rounded-lg overflow-hidden border bg-slate-50 dark:bg-slate-800/50">
                  {!showPlayer ? (
                    <div className="relative aspect-video cursor-pointer group" onClick={() => setShowPlayer(true)}>
                      {preview.thumbnail ? (
                        <img
                          src={preview.thumbnail}
                          alt="Thumbnail"
                          className="w-full h-full object-cover"
                          onError={(e) => { (e.target as HTMLImageElement).src = ''; }}
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-slate-200 dark:bg-slate-700 aspect-video">
                          <Video className="w-12 h-12 text-slate-400" />
                        </div>
                      )}
                      <div className="absolute inset-0 flex items-center justify-center bg-black/20 group-hover:bg-black/30 transition-colors">
                        <span className="w-14 h-14 rounded-full bg-white/90 flex items-center justify-center shadow-lg">
                          <Play className="w-6 h-6 text-slate-800 ml-0.5" />
                        </span>
                      </div>
                      <span className="absolute top-2 left-2 flex items-center gap-1 bg-white/90 dark:bg-slate-900/90 rounded px-2 py-0.5 text-xs font-medium">
                        {preview.provider === 'youtube'
                          ? <><Youtube className="w-3.5 h-3.5 text-red-500" /> YouTube</>
                          : preview.provider === 'vimeo'
                            ? <><Play className="w-3.5 h-3.5 text-blue-400" /> Vimeo</>
                            : <><Video className="w-3.5 h-3.5" /> Vídeo</>
                        }
                      </span>
                    </div>
                  ) : (
                    <div className="relative aspect-video bg-black">
                      {preview.provider === 'youtube' || preview.provider === 'vimeo' ? (
                        <iframe
                          src={preview.embed_url}
                          title="Preview"
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          allowFullScreen
                          className="absolute inset-0 w-full h-full"
                        />
                      ) : (
                        <CustomVideoPlayer src={videoUrl || preview.embed_url} title={title || 'Preview'} />
                      )}
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground px-3 py-2">
                    {showPlayer ? 'Clique em outro campo para fechar o player.' : 'Clique no thumbnail para testar o vídeo.'}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Título e descrição */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Informações do Vídeo</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="input-titulo">Título *</Label>
                <Input
                  id="input-titulo"
                  placeholder="Ex: 5 dicas para aprender mais rápido"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={255}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="input-resumo">Resumo (subtítulo)</Label>
                <Input
                  id="input-resumo"
                  placeholder="Breve descrição exibida no card"
                  value={excerpt}
                  onChange={(e) => setExcerpt(e.target.value)}
                  maxLength={255}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="input-descricao">Descrição completa</Label>
                <Textarea
                  id="input-descricao"
                  placeholder="Detalhes sobre o vídeo, links adicionais, etc."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={4}
                />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* ── Coluna lateral ── */}
        <div className="lg:col-span-2 space-y-5">
          {/* Publicação */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Publicação</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <Label htmlFor="switch-published" className="cursor-pointer">
                    {published ? 'Publicado' : 'Rascunho'}
                  </Label>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {published
                      ? 'Visível para todos os alunos'
                      : 'Apenas visível para administradores'}
                  </p>
                </div>
                <Switch
                  id="switch-published"
                  checked={published}
                  onCheckedChange={setPublished}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="input-ordem">Ordem de exibição</Label>
                <Input
                  id="input-ordem"
                  type="number"
                  min={0}
                  value={menuOrder}
                  onChange={(e) => setMenuOrder(Number(e.target.value))}
                  className="w-24"
                />
                <p className="text-xs text-muted-foreground">Vídeos com menor número aparecem primeiro.</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="input-categoria">Categoria</Label>
                <Input
                  id="input-categoria"
                  placeholder="Ex: Tutorial, Dica, Boas-vindas"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                />
                <p className="text-[10px] text-muted-foreground">Use categorias para agrupar vídeos para os alunos.</p>
              </div>
            </CardContent>
          </Card>

          {/* Botões de ação */}
          <div className="flex flex-col gap-2">
            <Button
              type="submit"
              disabled={isSaving}
              id="btn-salvar-video"
              className="w-full gap-2"
            >
              {isSaving ? (
                <><Loader2 className="w-4 h-4 animate-spin" /> Salvando…</>
              ) : (
                <><Save className="w-4 h-4" /> {mode === 'create' ? 'Criar vídeo' : 'Salvar alterações'}</>
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => navigate('/admin/school/video-tips')}
            >
              Cancelar
            </Button>
          </div>
        </div>
      </div>
    </form>

    {/* ── Seletor da Mediateca ── */}
    <Dialog open={mediaModalOpen} onOpenChange={setMediaModalOpen}>
      <DialogContent className="max-w-3xl max-h-[80vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Film className="w-5 h-5 text-violet-600" />
            Escolher vídeo da Mediateca
          </DialogTitle>
          <DialogDescription>
            Selecione um vídeo já enviado ou gravado na sua Mediateca.
          </DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Buscar vídeo pelo nome..."
              value={mediaSearch}
              onChange={(e) => {
                setMediaSearch(e.target.value);
                void loadMediaLibrary(e.target.value);
              }}
              className="pl-9"
            />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto mt-2">
          {mediaLoading ? (
            <div className="flex items-center justify-center h-40">
              <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
            </div>
          ) : mediaFiles.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-40 text-sm text-muted-foreground gap-2">
              <Film className="w-8 h-8 opacity-40" />
              <span>Nenhum vídeo encontrado na Mediateca.</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-1">
              {mediaFiles.map((file) => (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => handleSelectMediaFile(file)}
                  className="flex items-center gap-3 p-2.5 rounded-lg border text-left hover:border-violet-500 hover:bg-violet-50/40 dark:hover:bg-violet-950/20 transition-colors"
                >
                  <div className="w-20 h-12 rounded bg-slate-900 shrink-0 overflow-hidden flex items-center justify-center">
                    {file.thumbnail_url ? (
                      <img src={file.thumbnail_url} alt={file.original_name} className="w-full h-full object-cover" />
                    ) : (
                      <Film className="w-5 h-5 text-slate-500" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium truncate">{file.original_name}</p>
                    <p className="text-xs text-muted-foreground">
                      {file.formatted_size || ''} {file.formatted_duration && file.formatted_duration !== '--:--' ? `• ${file.formatted_duration}` : ''}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>

    {/* ── Estúdio de Gravação (Estilo Loom) ── */}
    <ScreenRecorderModal
      open={recorderOpen}
      onOpenChange={setRecorderOpen}
      contextMode="library"
      defaultTitle={title.trim() || undefined}
      onCompleted={(mediaFile) => {
        handleSelectMediaFile(mediaFile);
        setRecorderOpen(false);
        toast({ title: 'Gravação concluída e vinculada ao vídeo!' });
      }}
    />
    </>
  );
}
