export function isReportApiKey(value) {
  return typeof value === 'string' && /^[!-~]{1,512}$/.test(value);
}

export function parseReportDestination(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.hash ? url : null;
  } catch {
    return null;
  }
}

export function createChatReporter(value, apiKey, request = fetch) {
  const url = parseReportDestination(value);
  if (!url || !isReportApiKey(apiKey)) return null;
  return async report => {
    const response = await request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-make-apikey': apiKey },
      body: JSON.stringify(report),
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error('Report destination rejected delivery');
  };
}
