export const context = { postId: 'standalone' };

let toastTimer = 0;

export function showToast(
  input: string | { text: string; appearance?: 'success' | 'neutral' }
) {
  const message = typeof input === 'string' ? input : input.text;
  const appearance = typeof input === 'string' ? 'neutral' : input.appearance;
  const existing = document.getElementById('pbr-standalone-toast');
  existing?.remove();
  window.clearTimeout(toastTimer);

  const node = document.createElement('div');
  node.id = 'pbr-standalone-toast';
  node.role = 'status';
  node.textContent = message;
  const border = appearance === 'success' ? '#6ee7b7' : '#f5bb68';
  node.style.cssText = [
    'position:fixed',
    'left:50%',
    'bottom:18px',
    'transform:translateX(-50%)',
    'z-index:9999',
    'padding:8px 14px',
    'background:#17141c',
    `border:2px solid ${border}`,
    'color:#f3e6cb',
    "font:700 12px/1.3 ui-monospace,'Cascadia Mono',Consolas,'PingFang SC','Microsoft YaHei',sans-serif",
    'box-shadow:0 6px 20px rgba(0,0,0,0.6)',
    'pointer-events:none',
  ].join(';');
  document.body.append(node);
  toastTimer = window.setTimeout(() => node.remove(), 2400);
}

export function navigateTo(url: string) {
  window.open(url, '_blank', 'noopener');
}

export async function requestExpandedMode() {
  return undefined;
}
