<?php

namespace App\Http\Controllers\api;

use App\Models\MediaFile;
use App\Models\MediaRecordingSession;
use App\Services\Media\Recording\RecordingSessionService;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Validator;

class RecordingController extends Controller
{
    public function __construct(protected RecordingSessionService $recordingService)
    {
    }

    /**
     * Retorna status da integração de vídeo, tenant e limites para web e extensão Chrome.
     *
     * GET /api/v1/recordings/context
     */
    public function context(Request $request)
    {
        return response()->json([
            'success' => true,
            'data'    => $this->recordingService->getContext($request->user()),
        ]);
    }

    /**
     * Lista sessões pendentes do usuário autenticado para recuperação de quedas.
     *
     * GET /api/v1/recordings/sessions/pending
     */
    public function pending(Request $request)
    {
        $sessions = $this->recordingService->listPending($request->user());

        return response()->json([
            'success' => true,
            'data'    => $sessions->map(fn (MediaRecordingSession $s) => $this->formatSession($s)),
        ]);
    }

    /**
     * Inicia uma nova sessão de gravação e Multipart Upload no R2.
     *
     * POST /api/v1/recordings/sessions
     */
    public function store(Request $request)
    {
        $validator = Validator::make($request->all(), [
            'filename'    => 'nullable|string|max:255',
            'title'       => 'nullable|string|max:255',
            'mime_type'   => 'nullable|string|max:100',
            'mode'        => 'nullable|string|in:screen,camera,screen_camera',
            'source'      => 'nullable|string|in:web,chrome_extension',
            'quality'     => 'nullable|string|in:720p,1080p',
            'activity_id' => 'nullable|integer|min:1',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        try {
            $session = $this->recordingService->initiate($request->user(), $validator->validated());

            return response()->json([
                'success' => true,
                'data'    => $this->formatSession($session),
            ], 201);
        } catch (\RuntimeException $e) {
            return response()->json([
                'success' => false,
                'message' => $e->getMessage(),
            ], 422);
        } catch (\Throwable $e) {
            Log::error('RecordingController@store error: ' . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Falha ao iniciar sessão de gravação: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Gera URLs pré-assinadas para envio de partes do Multipart Upload.
     *
     * POST /api/v1/recordings/sessions/{uuid}/parts/presign
     */
    public function presignParts(Request $request, string $uuid)
    {
        $session = $this->findOwnedSession($request, $uuid);
        if (!$session) {
            return response()->json(['message' => 'Sessão de gravação não encontrada ou sem permissão.'], 403);
        }

        $validator = Validator::make($request->all(), [
            'part_number'    => 'nullable|integer|min:1|max:10000',
            'part_numbers'   => 'nullable|array|min:1|max:50',
            'part_numbers.*' => 'integer|min:1|max:10000',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        $partNumbers = $request->input('part_numbers', []);
        if ($request->filled('part_number')) {
            $partNumbers[] = (int) $request->input('part_number');
        }

        if (empty($partNumbers)) {
            return response()->json(['message' => 'Informe part_number ou part_numbers.'], 422);
        }

        try {
            $urls = $this->recordingService->presignParts($session, $partNumbers);

            return response()->json([
                'success' => true,
                'data'    => [
                    'parts' => $urls,
                ],
            ]);
        } catch (\InvalidArgumentException $e) {
            return response()->json(['success' => false, 'message' => $e->getMessage()], 422);
        } catch (\Throwable $e) {
            Log::error("RecordingController@presignParts error ({$uuid}): " . $e->getMessage());
            return response()->json(['success' => false, 'message' => 'Erro ao assinar envio de parte.'], 500);
        }
    }

    /**
     * Registra confirmação (ETag) de uma parte enviada com sucesso.
     *
     * POST /api/v1/recordings/sessions/{uuid}/parts/ack
     */
    public function ackPart(Request $request, string $uuid)
    {
        $session = $this->findOwnedSession($request, $uuid);
        if (!$session) {
            return response()->json(['message' => 'Sessão de gravação não encontrada ou sem permissão.'], 403);
        }

        $validator = Validator::make($request->all(), [
            'part_number'      => 'required|integer|min:1|max:10000',
            'etag'             => 'required|string|max:255',
            'size_bytes'       => 'required|integer|min:1',
            'duration_seconds' => 'nullable|integer|min:0',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        try {
            $updated = $this->recordingService->ackPart(
                $session,
                (int) $request->input('part_number'),
                (string) $request->input('etag'),
                (int) $request->input('size_bytes'),
                $request->has('duration_seconds') ? (int) $request->input('duration_seconds') : null
            );

            return response()->json([
                'success' => true,
                'data'    => $this->formatSession($updated),
            ]);
        } catch (\InvalidArgumentException $e) {
            return response()->json(['success' => false, 'message' => $e->getMessage()], 422);
        } catch (\Throwable $e) {
            Log::error("RecordingController@ackPart error ({$uuid}): " . $e->getMessage());
            return response()->json(['success' => false, 'message' => 'Erro ao confirmar parte da gravação.'], 500);
        }
    }

    /**
     * Conclui a gravação, cria o registro na Mediateca e enfileira transcodificação HLS.
     *
     * POST /api/v1/recordings/sessions/{uuid}/complete
     */
    public function complete(Request $request, string $uuid)
    {
        $session = $this->findOwnedSession($request, $uuid);
        if (!$session) {
            return response()->json(['message' => 'Sessão de gravação não encontrada ou sem permissão.'], 403);
        }

        $validator = Validator::make($request->all(), [
            'duration_seconds'     => 'nullable|integer|min:0',
            'title'                => 'nullable|string|max:255',
            'activity_id'          => 'nullable|integer|min:1',
            'parts'                => 'nullable|array',
            'parts.*.part_number'  => 'required_with:parts|integer|min:1|max:10000',
            'parts.*.etag'         => 'required_with:parts|string|max:255',
            'parts.*.size_bytes'   => 'nullable|integer|min:0',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        try {
            $result = $this->recordingService->complete($session, $validator->validated());

            return response()->json([
                'success'           => true,
                'already_completed' => $result['already_completed'],
                'data'              => [
                    'session'    => $this->formatSession($result['session']),
                    'media_file' => $this->formatMediaFile($result['media_file']),
                ],
            ]);
        } catch (\InvalidArgumentException $e) {
            return response()->json(['success' => false, 'message' => $e->getMessage()], 422);
        } catch (\Throwable $e) {
            Log::error("RecordingController@complete error ({$uuid}): " . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Falha ao finalizar gravação: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Aborta e descarta uma gravação em andamento.
     *
     * DELETE /api/v1/recordings/sessions/{uuid}
     */
    public function destroy(Request $request, string $uuid)
    {
        $session = $this->findOwnedSession($request, $uuid);
        if (!$session) {
            return response()->json(['message' => 'Sessão de gravação não encontrada ou sem permissão.'], 403);
        }

        try {
            $aborted = $this->recordingService->abort($session);

            return response()->json([
                'success' => true,
                'aborted' => $aborted,
                'message' => $aborted ? 'Sessão descartada e partes temporárias removidas.' : 'Sessão já concluída.',
            ]);
        } catch (\Throwable $e) {
            Log::error("RecordingController@destroy error ({$uuid}): " . $e->getMessage());
            return response()->json(['success' => false, 'message' => 'Erro ao descartar sessão.'], 500);
        }
    }

    protected function findOwnedSession(Request $request, string $uuid): ?MediaRecordingSession
    {
        $session = MediaRecordingSession::where('uuid', $uuid)->first();
        if (!$session) {
            return null;
        }

        $userId = (string) ($request->user()?->id ?? '');
        if ($userId === '' || (string) $session->user_id !== $userId) {
            return null;
        }

        return $session;
    }

    protected function formatSession(MediaRecordingSession $s): array
    {
        return [
            'id'               => $s->id,
            'uuid'             => $s->uuid,
            'upload_id'        => $s->upload_id,
            'storage_driver'   => $s->storage_driver,
            'storage_path'     => $s->storage_path,
            'original_name'    => $s->original_name,
            'mime_type'        => $s->mime_type,
            'mode'             => $s->mode,
            'source'           => $s->source,
            'activity_id'      => $s->activity_id,
            'media_file_id'    => $s->media_file_id,
            'status'           => $s->status,
            'parts_count'      => is_array($s->parts) ? count($s->parts) : 0,
            'parts'            => $s->parts ?? [],
            'total_bytes'      => $s->total_bytes,
            'duration_seconds' => $s->duration_seconds,
            'metadata'         => $s->metadata ?? [],
            'expires_at'       => $s->expires_at?->toIso8601String(),
            'completed_at'     => $s->completed_at?->toIso8601String(),
            'created_at'       => $s->created_at?->toIso8601String(),
            'updated_at'       => $s->updated_at?->toIso8601String(),
        ];
    }

    protected function formatMediaFile(MediaFile $f): array
    {
        return [
            'id'                   => $f->id,
            'user_id'              => $f->user_id,
            'original_name'        => $f->original_name,
            'storage_path'         => $f->storage_path,
            'hls_path'             => $f->hls_path,
            'public_url'           => $f->public_url,
            'hls_url'              => $f->hls_url,
            'thumbnail_url'        => $f->thumbnail_url,
            'effective_stream_url' => $f->effective_stream_url,
            'mime_type'            => $f->mime_type,
            'size_bytes'           => $f->size_bytes,
            'formatted_size'       => $f->formatted_size,
            'duration_seconds'     => $f->duration_seconds,
            'formatted_duration'   => $f->formatted_duration,
            'status'               => $f->status,
            'is_ready'             => $f->is_ready,
            'is_orphan'            => $f->is_orphan,
            'linked_activity_id'   => $f->linked_activity_id,
            'allow_download'       => $f->allow_download,
            'download_count'       => $f->download_count,
            'config'               => $f->config,
            'created_at'           => $f->created_at?->toIso8601String(),
            'updated_at'           => $f->updated_at?->toIso8601String(),
        ];
    }
}
