export interface SocialBanner {
  kind: 'success' | 'error'
  messageKey: 'connected' | 'errorNoPages' | 'errorPagesDeclined' | 'errorGeneric'
}

export interface SocialBannerParams {
  connected: string | null
  error: string | null
}

export function resolveSocialBanner(params: SocialBannerParams): SocialBanner | null {
  if (params.connected === '1') {
    return { kind: 'success', messageKey: 'connected' }
  }
  if (params.error === 'no_pages') {
    return { kind: 'error', messageKey: 'errorNoPages' }
  }
  if (params.error === 'pages_declined') {
    return { kind: 'error', messageKey: 'errorPagesDeclined' }
  }
  if (params.error) {
    return { kind: 'error', messageKey: 'errorGeneric' }
  }
  return null
}
