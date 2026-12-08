<?php

namespace App\Http\Controllers\api;

use App\Http\Controllers\Controller;
use App\Models\Curso;
use App\Services\Media\YouTubeMigrationService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;

class YouTubeMigrationController extends Controller
{
    protected YouTubeMigrationService $migrationService;

    public function __construct()
    {
        $this->migrationService = new YouTubeMigrationService();
    }

    /**
     * Valida se o usuário tem permissão de administração (Grupo 1).
     */
    protected function checkAdminAccess(Request $request)
    {
        $user = $request->user();
        if (!$user) {
            return response()->json(['message' => 'Não autenticado'], 401);
        }

        $permissionId = (int) ($user->permission_id ?? 0);
        if ($permissionId !== 1) {
            return response()->json([
                'message' => 'Acesso negado. Apenas administradores do Grupo 1 podem gerenciar a migração de vídeos.',
            ], 403);
        }

        return null;
    }

    /**
     * Retorna o status de prontidão para migração (R2 ativo e Cookies configurados).
     */
    public function readiness(Request $request)
    {
        if ($deny = $this->checkAdminAccess($request)) {
            return $deny;
        }

        $status = $this->migrationService->getMigrationReadiness();
        return response()->json($status);
    }

    /**
     * Faz a migração de uma atividade individual de um curso do YouTube para o R2.
     */
    public function migrateActivity(Request $request)
    {
        if ($deny = $this->checkAdminAccess($request)) {
            return $deny;
        }

        $validator = Validator::make($request->all(), [
            'course_id' => 'required',
            'module_index' => 'required|integer|min:0',
            'activity_index' => 'required|integer|min:0',
        ]);

        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        $courseId = $request->input('course_id');
        $moduleIndex = (int) $request->input('module_index');
        $activityIndex = (int) $request->input('activity_index');

        $curso = Curso::where('id', $courseId)
            ->orWhere('token', $courseId)
            ->orWhere('slug', $courseId)
            ->first();

        if (!$curso) {
            return response()->json(['message' => 'Curso não encontrado.'], 404);
        }

        try {
            $result = $this->migrationService->migrateCourseActivity($curso, $moduleIndex, $activityIndex);
            return response()->json([
                'success' => true,
                'message' => "Vídeo migrado com sucesso para o Cloudflare R2!",
                'data' => $result,
            ]);
        } catch (\Throwable $e) {
            return response()->json([
                'success' => false,
                'message' => $e->getMessage(),
            ], 422);
        }
    }

    /**
     * Lista todas as atividades do curso que utilizam YouTube e podem ser migradas.
     */
    public function listCourseYouTubeActivities(Request $request, $courseId)
    {
        if ($deny = $this->checkAdminAccess($request)) {
            return $deny;
        }

        $curso = Curso::where('id', $courseId)
            ->orWhere('token', $courseId)
            ->orWhere('slug', $courseId)
            ->first();

        if (!$curso) {
            return response()->json(['message' => 'Curso não encontrado.'], 404);
        }

        $modulos = $curso->modulos ?? [];
        $youtubeList = [];

        foreach ($modulos as $mIdx => $m) {
            $activities = $m['atividades'] ?? [];
            foreach ($activities as $aIdx => $a) {
                $url = $a['video_url'] ?? $a['content'] ?? '';
                if (str_contains($url, 'youtube.com') || str_contains($url, 'youtu.be')) {
                    $youtubeList[] = [
                        'module_index' => $mIdx,
                        'module_title' => $m['title'] ?? $m['name'] ?? "Módulo " . ($mIdx + 1),
                        'activity_index' => $aIdx,
                        'activity_id' => $a['id'] ?? $a['activity_id'] ?? null,
                        'activity_title' => $a['title'] ?? $a['name'] ?? "Atividade " . ($aIdx + 1),
                        'url' => $url,
                        'duration' => $a['duration'] ?? 0,
                    ];
                }
            }
        }

        return response()->json([
            'course_id' => $curso->id,
            'course_title' => $curso->nome ?? $curso->titulo,
            'total_youtube' => count($youtubeList),
            'items' => $youtubeList,
        ]);
    }
}
