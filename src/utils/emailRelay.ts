export interface ClientEmailRelay {
  endpoint: string;
  payload: Record<string, string>;
}

function submitViaHiddenForm(endpoint: string, payload: Record<string, string>): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const standardEndpoint = endpoint.replace('https://formsubmit.co/ajax/', 'https://formsubmit.co/');
    const frameName = 'ain-formsubmit-frame';
    let iframe = document.querySelector<HTMLIFrameElement>(`iframe[name="${frameName}"]`);
    if (!iframe) {
      iframe = document.createElement('iframe');
      iframe.name = frameName;
      iframe.style.display = 'none';
      document.body.appendChild(iframe);
    }

    const form = document.createElement('form');
    form.method = 'POST';
    form.action = standardEndpoint;
    form.target = frameName;
    form.style.display = 'none';

    for (const [key, val] of Object.entries(payload || {})) {
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = key;
      input.value = String(val ?? '');
      form.appendChild(input);
    }

    document.body.appendChild(form);
    form.submit();
    setTimeout(() => {
      try {
        form.remove();
      } catch {
        // ignore cleanup error
      }
    }, 3_000);
    return true;
  } catch {
    return false;
  }
}

/**
 * Sends a FormSubmit AJAX email directly from the user's browser when backend
 * datacenter requests are blocked (e.g. Cloudflare HTTP 403), falling back
 * silently to a hidden HTML form POST if fetch times out or is blocked.
 */
export async function dispatchClientEmailRelay(
  relay?: ClientEmailRelay | null,
): Promise<{ ok: boolean; info: string; error: string }> {
  if (!relay || !relay.endpoint) {
    return { ok: false, info: '', error: 'Thiếu cấu hình relay email.' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9_000);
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
    if (ok) {
      return {
        ok: true,
        info: parsed?.message ? String(parsed.message) : '',
        error: '',
      };
    }
  } catch {
    // Fallback to standard hidden form submit (never throws raw timeout/abort message)
  } finally {
    clearTimeout(timer);
  }

  const submitted = submitViaHiddenForm(relay.endpoint, relay.payload);
  if (submitted) {
    return {
      ok: true,
      info: 'Đã chuyển yêu cầu gửi mail qua kênh dự phòng FormSubmit.',
      error: '',
    };
  }
  return {
    ok: false,
    info: '',
    error: 'Không kết nối được FormSubmit — hãy cài Gmail App Password để gửi tức thì 1 giây.',
  };
}
