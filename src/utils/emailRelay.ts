export interface ClientEmailRelay {
  endpoint: string;
  payload: Record<string, string>;
}

/**
 * Sends a FormSubmit AJAX email directly from the user's browser when backend
 * datacenter requests are blocked (e.g. Cloudflare HTTP 403).
 */
export async function dispatchClientEmailRelay(
  relay?: ClientEmailRelay | null,
): Promise<{ ok: boolean; info: string; error: string }> {
  if (!relay || !relay.endpoint) {
    return { ok: false, info: '', error: 'Thiếu cấu hình relay email.' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const resp = await fetch(relay.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      signal: controller.signal,
      body: JSON.stringify(relay.payload),
    });
    const text = await resp.text();
    let parsed: { success?: string | boolean; message?: string } | null = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      // non-json response
    }
    const ok = resp.ok && (parsed?.success === 'true' || parsed?.success === true || !parsed);
    const info = parsed?.message ? String(parsed.message) : '';
    return {
      ok,
      info,
      error: ok ? '' : info || `HTTP ${resp.status}`,
    };
  } catch (err) {
    return {
      ok: false,
      info: '',
      error: err instanceof Error ? err.message : 'Lỗi kết nối gửi email.',
    };
  } finally {
    clearTimeout(timer);
  }
}
