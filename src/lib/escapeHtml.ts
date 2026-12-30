const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] || char)
}

export function leafletPopupText(value: unknown): string {
  return escapeHtml(String(value ?? '').replace(/[\u0000-\u001F\u007F]/g, '').trim())
}

export function bindTextPopup(marker: { bindPopup: (content: HTMLElement | string) => unknown }, text: string): void {
  const node = document.createElement('div')
  node.textContent = text
  marker.bindPopup(node)
}

export function bindTextTooltip(marker: { bindTooltip: (content: HTMLElement | string) => unknown }, text: string): void {
  const node = document.createElement('div')
  node.textContent = text
  marker.bindTooltip(node)
}
