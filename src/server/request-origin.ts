/** Managed previews bind to loopback behind VibePod's authenticated gateway. */
export function requestOrigin(request: Request) {
  const url = new URL(request.url);
  if (
    process.env.AUTH_MODE !== 'managed-preview' ||
    process.env.VIBEPOD_PREVIEW !== '1'
  )
    return url.origin;
  const host = request.headers.get('x-forwarded-host');
  const forwardedProtocol = request.headers.get('x-forwarded-proto');
  const protocol =
    forwardedProtocol === 'wss'
      ? 'https'
      : forwardedProtocol === 'ws'
        ? 'http'
        : forwardedProtocol;
  if (!host || !['http', 'https'].includes(protocol ?? '')) return url.origin;
  try {
    const external = new URL(`${protocol}://${host}`);
    if (external.host !== host || external.username || external.password)
      return url.origin;
    const previewBase = process.env.VIBEPOD_PREVIEW_URL;
    const previewDomain = process.env.VIBEPOD_PREVIEW_DOMAIN;
    if (
      previewBase &&
      previewDomain &&
      external.host.endsWith(`.${previewDomain}`) &&
      /^[a-z0-9-]+$/.test(external.host.slice(0, -(previewDomain.length + 1)))
    ) {
      const configured = new URL(previewBase);
      if (configured.protocol === 'https:' || configured.protocol === 'http:')
        external.protocol = configured.protocol;
    }
    return external.origin;
  } catch {
    return url.origin;
  }
}
