<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Adiciona os itens "Chaves de API" e "Documentação API" dentro de "Configurações" dos tenants existentes.
 * Idempotente: pode rodar mais de uma vez sem duplicar registros.
 */
return new class extends Migration
{
    private const ITEMS = [
        [
            'title' => 'Chaves de API',
            'url'   => '/settings/api-keys',
            'icon'  => 'KeyRound',
        ],
        [
            'title' => 'Documentação API',
            'url'   => '/settings/api-docs',
            'icon'  => 'BookOpen',
        ],
    ];

    public function up(): void
    {
        if (!Schema::hasTable('menus')) {
            return;
        }

        $parentId = DB::table('menus')
            ->whereNull('parent_id')
            ->where('title', 'Configurações')
            ->value('id');

        if (!$parentId) {
            $parentId = DB::table('menus')->insertGetId([
                'title'      => 'Configurações',
                'url'        => null,
                'icon'       => 'Settings',
                'items'      => null,
                'active'     => 'y',
                'order'      => (int) DB::table('menus')->whereNull('parent_id')->max('order') + 1,
                'parent_id'  => null,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        $childIds = [];
        foreach (self::ITEMS as $item) {
            $menuId = DB::table('menus')
                ->where('parent_id', $parentId)
                ->where('url', $item['url'])
                ->value('id');

            if (!$menuId) {
                $baseOrder = (int) DB::table('menus')->where('parent_id', $parentId)->max('order');
                $menuId = DB::table('menus')->insertGetId([
                    'title'      => $item['title'],
                    'url'        => $item['url'],
                    'icon'       => $item['icon'],
                    'items'      => null,
                    'active'     => 'y',
                    'order'      => $baseOrder + 1,
                    'parent_id'  => $parentId,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }

            $childIds[] = (int) $menuId;
        }

        $this->grantAccess((int) $parentId, $childIds);
    }

    public function down(): void
    {
        if (!Schema::hasTable('menus')) {
            return;
        }

        $urls = array_column(self::ITEMS, 'url');
        $ids = DB::table('menus')->whereIn('url', $urls)->pluck('id')->all();
        if (!empty($ids)) {
            if (Schema::hasTable('menu_permission')) {
                DB::table('menu_permission')->whereIn('menu_id', $ids)->delete();
            }
            DB::table('menus')->whereIn('id', $ids)->delete();
        }
    }

    /**
     * Libera acesso total aos novos menus para Dev/Master (1) e Administrador (2).
     */
    private function grantAccess(int $parentId, array $childIds): void
    {
        if (!Schema::hasTable('menu_permission') || !Schema::hasTable('permissions')) {
            return;
        }

        $permissionIds = DB::table('permissions')->whereIn('id', [1, 2])->pluck('id')->all();
        if (empty($permissionIds)) {
            return;
        }

        foreach ($permissionIds as $permissionId) {
            $parentExists = DB::table('menu_permission')
                ->where('menu_id', $parentId)
                ->where('permission_id', $permissionId)
                ->exists();

            if ($parentExists) {
                DB::table('menu_permission')
                    ->where('menu_id', $parentId)
                    ->where('permission_id', $permissionId)
                    ->update(['can_view' => true, 'updated_at' => now()]);
            } else {
                DB::table('menu_permission')->insert([
                    'menu_id'       => $parentId,
                    'permission_id' => $permissionId,
                    'can_view'      => true,
                    'can_create'    => false,
                    'can_edit'      => false,
                    'can_delete'    => false,
                    'can_upload'    => false,
                    'created_at'    => now(),
                    'updated_at'    => now(),
                ]);
            }

            foreach ($childIds as $menuId) {
                $exists = DB::table('menu_permission')
                    ->where('menu_id', $menuId)
                    ->where('permission_id', $permissionId)
                    ->exists();

                if ($exists) {
                    DB::table('menu_permission')
                        ->where('menu_id', $menuId)
                        ->where('permission_id', $permissionId)
                        ->update([
                            'can_view'   => true,
                            'can_create' => true,
                            'can_edit'   => true,
                            'can_delete' => true,
                            'updated_at' => now(),
                        ]);
                    continue;
                }

                DB::table('menu_permission')->insert([
                    'menu_id'       => $menuId,
                    'permission_id' => $permissionId,
                    'can_view'      => true,
                    'can_create'    => true,
                    'can_edit'      => true,
                    'can_delete'    => true,
                    'can_upload'    => false,
                    'created_at'    => now(),
                    'updated_at'    => now(),
                ]);
            }
        }
    }
};
