<?php

namespace App\Http\Controllers\api;

use App\Http\Controllers\Controller;
use App\Services\OpenApiSpecService;
use Illuminate\Http\Request;

class ApiDocsController extends Controller
{
    public function __construct(private readonly OpenApiSpecService $specService)
    {
    }

    /**
     * Retorna a especificação OpenAPI 3.1.0 dinâmica do tenant atual.
     */
    public function spec(Request $request)
    {
        $spec = $this->specService->build($request);

        return response()
            ->json($spec, 200, [
                'Content-Type'  => 'application/json; charset=utf-8',
                'Cache-Control' => 'public, max-age=60',
            ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    }

    /**
     * Renderiza uma página HTML autocontida (sem CDNs externos) para explorar a API.
     */
    public function html(Request $request)
    {
        $specUrl = url('/api/v1/openapi.json');
        $escapedSpecUrl = htmlspecialchars($specUrl, ENT_QUOTES, 'UTF-8');

        $html = <<<HTML
<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Documentação da API — Ead Control</title>
  <style>
    :root { --bg:#0b1220; --panel:#111b2e; --border:#23324f; --text:#e6edf7; --muted:#93a4bf; --accent:#38bdf8; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--text); }
    header { padding: 20px 28px; border-bottom: 1px solid var(--border); background: #0f172a; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:12px; }
    header h1 { margin: 0; font-size: 20px; }
    header a { color: var(--accent); text-decoration: none; font-size: 13px; border:1px solid var(--border); padding:6px 12px; border-radius:8px; }
    main { max-width: 1120px; margin: 0 auto; padding: 24px 20px 60px; }
    .controls { display:flex; gap:12px; margin-bottom:20px; flex-wrap:wrap; }
    input { flex:1; min-width:240px; padding:10px 14px; border-radius:8px; border:1px solid var(--border); background:var(--panel); color:var(--text); }
    .tag { margin: 28px 0 12px; font-size: 14px; letter-spacing: .04em; text-transform: uppercase; color: var(--muted); }
    .endpoint { background: var(--panel); border: 1px solid var(--border); border-radius: 10px; margin-bottom: 12px; overflow: hidden; }
    .ep-head { display:flex; align-items:center; gap:10px; padding:12px 16px; cursor:pointer; }
    .ep-body { display:none; padding: 0 16px 16px; border-top:1px solid var(--border); font-size:13px; }
    .endpoint.open .ep-body { display:block; }
    .method { font-weight:700; font-size:11px; padding:3px 8px; border-radius:6px; text-transform:uppercase; }
    .get { background:#065f46; color:#a7f3d0; }
    .post { background:#1d4ed8; color:#bfdbfe; }
    .put, .patch { background:#92400e; color:#fde68a; }
    .delete { background:#991b1b; color:#fecaca; }
    code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    pre { background:#09101c; border:1px solid var(--border); padding:12px; border-radius:8px; overflow:auto; }
    .scope { margin-left:auto; font-size:11px; color:var(--accent); border:1px solid var(--border); padding:2px 8px; border-radius:999px; }
    .copy { background:#1e293b; color:var(--text); border:1px solid var(--border); border-radius:6px; padding:4px 10px; cursor:pointer; font-size:12px; }
    .muted { color: var(--muted); }
  </style>
</head>
<body>
  <header>
    <div>
      <h1 id="title">Documentação da API</h1>
      <div class="muted" id="baseUrl">Carregando especificação OpenAPI…</div>
    </div>
    <a href="{$escapedSpecUrl}" target="_blank" rel="noopener">OpenAPI 3.1 JSON</a>
  </header>
  <main>
    <div class="controls">
      <input id="search" type="search" placeholder="Filtrar endpoints por caminho, resumo ou escopo…">
    </div>
    <div id="content" class="muted">Carregando endpoints…</div>
  </main>
  <script>
    (async function () {
      const content = document.getElementById('content');
      const search = document.getElementById('search');
      let spec = null;

      function esc(str) {
        return String(str == null ? '' : str).replace(/[&<>"']/g, s => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
      }

      function buildCurl(base, method, path, op) {
        const lines = ['curl -X ' + method.toUpperCase() + ' "' + base + path + '"'];
        if (op.security && op.security.length > 0) {
          lines.push('  -H "X-API-Key: SUA_CHAVE_API"');
        }
        lines.push('  -H "Accept: application/json"');
        const ex = op.requestBody && op.requestBody.content && op.requestBody.content['application/json'] && op.requestBody.content['application/json'].example;
        if (ex) {
          lines.push('  -H "Content-Type: application/json"');
          lines.push("  -d '" + JSON.stringify(ex, null, 2) + "'");
        }
        return lines.join(" \\\n");
      }

      function render(filter) {
        const q = (filter || '').toLowerCase().trim();
        const base = (spec.servers && spec.servers[0] && spec.servers[0].url) || '';
        const grouped = {};
        Object.entries(spec.paths || {}).forEach(([path, methods]) => {
          Object.entries(methods).forEach(([method, op]) => {
            const tag = (op.tags && op.tags[0]) || 'Geral';
            const hay = (path + ' ' + method + ' ' + (op.summary || '') + ' ' + (op['x-scope'] || '') + ' ' + tag).toLowerCase();
            if (q && !hay.includes(q)) return;
            if (!grouped[tag]) grouped[tag] = [];
            grouped[tag].push({ path, method, op });
          });
        });

        const tags = Object.keys(grouped);
        if (!tags.length) {
          content.innerHTML = '<p class="muted">Nenhum endpoint encontrado.</p>';
          return;
        }

        content.innerHTML = tags.map(tag => {
          const cards = grouped[tag].map(({ path, method, op }) => {
            const curl = buildCurl(base, method, path, op);
            const params = (op.parameters || []).map(p => '<li><code>' + esc(p.name) + '</code> (' + esc(p.in) + (p.required ? ', obrigatório' : '') + ') — ' + esc(p.description || '') + '</li>').join('');
            return '<div class="endpoint">'
              + '<div class="ep-head" onclick="this.parentNode.classList.toggle(\'open\')">'
              + '<span class="method ' + esc(method) + '">' + esc(method) + '</span>'
              + '<code>' + esc(path) + '</code>'
              + '<span>' + esc(op.summary || '') + '</span>'
              + '<span class="scope">' + esc(op['x-scope'] || '') + '</span>'
              + '</div>'
              + '<div class="ep-body">'
              + (op.description ? '<p>' + esc(op.description) + '</p>' : '')
              + (params ? '<p><strong>Parâmetros:</strong></p><ul>' + params + '</ul>' : '')
              + '<p><strong>Exemplo cURL:</strong> <button class="copy" onclick="navigator.clipboard.writeText(this.parentNode.nextElementSibling.textContent)">Copiar</button></p>'
              + '<pre>' + esc(curl) + '</pre>'
              + '</div></div>';
          }).join('');
          return '<h2 class="tag">' + esc(tag) + '</h2>' + cards;
        }).join('');
      }

      try {
        const res = await fetch('./openapi.json');
        spec = await res.json();
        document.getElementById('title').textContent = (spec.info && spec.info.title) || 'Documentação da API';
        document.getElementById('baseUrl').textContent = 'Base URL: ' + ((spec.servers && spec.servers[0] && spec.servers[0].url) || '');
        render('');
        search.addEventListener('input', e => render(e.target.value));
      } catch (err) {
        content.textContent = 'Erro ao carregar especificação OpenAPI.';
      }
    })();
  </script>
</body>
</html>
HTML;

        return response($html, 200, [
            'Content-Type'  => 'text/html; charset=utf-8',
            'Cache-Control' => 'public, max-age=60',
        ]);
    }
}
