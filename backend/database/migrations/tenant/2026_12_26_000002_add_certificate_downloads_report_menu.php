<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Adiciona o item "Certificados Baixados" dentro do menu "Relatórios" dos tenants existentes.
 * Idempotente: pode rodar mais de uma vez sem duplicar registros.
 */
return new class extends Migration
{
    private const MENU_URL = '/reports/certificate-downloads';
    private const MENU_TITLE = 'Certificados Baixados';
    private const MENU_ICON = 'Award';

    public function up(): void
    {
        if (!Schema::hasTable('menus')) {
            return;
        }

        $parentId = DB::table('menus')
            ->whereNull('parent_id')
            ->where('title', 'Relatórios')
            ->value('id');

        if (!$parentId) {
            $parentId = DB::table('menus')->insertGetId([
                'title'      => 'Relatórios',
                'url'        => null,
                'icon'       => 'ChartPie',
                'items'      => null,
                'active'     => 'y',
                'order'      => (int) DB::table('menus')->whereNull('parent_id')->max('order') + 1,
                'parent_id'  => null,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        $menuId = DB::table('menus')
            ->where('parent_id', $parentId)
            ->where('url', self::MENU_URL)
            ->value('id');

        if (!$menuId) {
            $baseOrder = (int) DB::table('menus')->where('parent_id', $parentId)->max('order');
            $menuId = DB::table('menus')->insertGetId([
                'title'      => self::MENU_TITLE,
                'url'        => self::MENU_URL,
                'icon'       => self::MENU_ICON,
                'items'      => null,
                'active'     => 'y',
                'order'      => $baseOrder + 1,
                'parent_id'  => $parentId,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        $this->grantAccess((int) $parentId, (int) $menuId);
    }

    public function down(): void
    {
        if (!Schema::hasTable('menus')) {
            return;
        }

        $ids = DB::table('menus')->where('url', self::MENU_URL)->pluck('id')->all();
        if (!empty($ids)) {
            if (Schema::hasTable('menu_permission')) {
                DB::table('menu_permission')->whereIn('menu_id', $ids)->delete();
            }
            DB::table('menus')->whereIn('id', $ids)->delete();
        }
    }

    /**
     * Libera visualização para Dev (1), Master (2) e Administrador (3).
     */
    private function grantAccess(int $parentId, int $menuId): void
    {
        if (!Schema::hasTable('menu_permission') || !Schema::hasTable('permissions')) {
            return;
        }

        $permissionIds = DB::table('permissions')->whereIn('id', [1, 2, 3])->pluck('id')->all();
        if (empty($permissionIds)) {
            return;
        }

        foreach ([$parentId, $menuId] as $targetMenuId) {
            foreach ($permissionIds as $permissionId) {
                $exists = DB::table('menu_permission')
                    ->where('menu_id', $targetMenuId)
                    ->where('permission_id', $permissionId)
                    ->exists();

                if ($exists) {
                    DB::table('menu_permission')
                        ->where('menu_id', $targetMenuId)
                        ->where('permission_id', $permissionId)
                        ->update(['can_view' => true, 'updated_at' => now()]);
                    continue;
                }

                DB::table('menu_permission')->insert([
                    'menu_id'       => $targetMenuId,
                    'permission_id' => $permissionId,
                    'can_view'      => true,
                    'can_create'    => true,
                    'can_edit'      => true,
                    'can_delete'    => false,
                    'can_upload'    => false,
                    'created_at'    => now(),
                    'updated_at'    => now(),
                ]);
            }
        }
    }
};
