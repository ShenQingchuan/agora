export interface ConnectorOAuthCallbackPageOptions {
  ok: boolean
  connectorId: string
  connectorName: string
  title: string
  description?: string
  detail?: string
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/** Astryx Neutral Light/Dark OAuth callback page that notifies Agora via BroadcastChannel & postMessage. */
export function renderConnectorOAuthCallbackPage(
  options: ConnectorOAuthCallbackPageOptions,
): string {
  const safeTitle = escapeHtml(options.title)
  const safeHeader = escapeHtml(`Agora · ${options.connectorName}`)
  const safeDescription = options.description ? escapeHtml(options.description) : ''
  const safeDetail = options.detail ? escapeHtml(options.detail) : ''
  const clientPayload = JSON.stringify({
    type: 'agora:connector-oauth-result',
    connectorId: options.connectorId,
    ok: options.ok,
    error: options.ok ? '' : options.detail || options.description || options.title,
  })

  const iconSvg = options.ok
    ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>'
    : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>'

  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${safeHeader}</title>
    <style>
      :root {
        --bg: #ffffff;
        --card: #ffffff;
        --text: #18181b;
        --muted: #737373;
        --border: rgba(0, 0, 0, 0.1);
        --subtle: #f1f1f1;
        --ok: #16a34a;
        --err: #dc2626;
        color-scheme: light;
      }
      @media (prefers-color-scheme: dark) {
        :root {
          --bg: #121212;
          --card: #1b1b1b;
          --text: #f1f1f1;
          --muted: #8e8e8e;
          --border: rgba(255, 255, 255, 0.1);
          --subtle: #262626;
          --ok: #34d399;
          --err: #f87171;
          color-scheme: dark;
        }
      }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        min-height: 100vh;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
        background: var(--bg);
        color: var(--text);
        font-family: 'Figtree', -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif;
        font-size: 14px;
      }
      .card {
        width: 100%;
        max-width: 400px;
        border: 1px solid var(--border);
        border-radius: 14px;
        background: var(--card);
        overflow: hidden;
      }
      .head {
        padding: 13px 16px;
        border-bottom: 1px solid var(--border);
        font-size: 13px;
        font-weight: 600;
      }
      .body {
        padding: 20px 16px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .status {
        display: flex;
        align-items: center;
        gap: 10px;
        font-weight: 600;
        font-size: 15px;
      }
      .badge {
        width: 28px;
        height: 28px;
        border-radius: 9999px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        color: ${options.ok ? 'var(--ok)' : 'var(--err)'};
        background: var(--subtle);
      }
      .desc { margin: 0; color: var(--muted); font-size: 13px; line-height: 1.5; }
      .detail {
        margin: 0;
        padding: 8px 10px;
        border-radius: 8px;
        background: var(--subtle);
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 12px;
        word-break: break-word;
      }
      .foot {
        padding: 12px 16px;
        border-top: 1px solid var(--border);
        display: flex;
        justify-content: flex-end;
      }
      .btn {
        height: 32px;
        padding: 0 14px;
        border-radius: 8px;
        border: 1px solid var(--border);
        background: var(--subtle);
        color: var(--text);
        font: inherit;
        font-size: 12.5px;
        font-weight: 500;
        cursor: pointer;
      }
    </style>
  </head>
  <body>
    <main class="card">
      <div class="head">${safeHeader}</div>
      <div class="body">
        <div class="status">
          <span class="badge">${iconSvg}</span>
          <span>${safeTitle}</span>
        </div>
        ${safeDescription ? `<p class="desc">${safeDescription}</p>` : ''}
        ${safeDetail ? `<p class="detail">${safeDetail}</p>` : ''}
      </div>
      <div class="foot">
        <button type="button" class="btn" id="close-btn">关闭窗口</button>
      </div>
    </main>
    <script>
      (function () {
        var payload = ${clientPayload};
        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage(payload, window.location.origin);
          }
        } catch (e) {}
        try {
          if ('BroadcastChannel' in window) {
            var ch = new BroadcastChannel('agora-connector-oauth');
            ch.postMessage(payload);
            ch.close();
          }
        } catch (e) {}
        var btn = document.getElementById('close-btn');
        if (btn) btn.addEventListener('click', function () { window.close(); });
        if (payload.ok) {
          setTimeout(function () { try { window.close(); } catch (e) {} }, 900);
        }
      })();
    </script>
  </body>
</html>`
}
