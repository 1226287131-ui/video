export async function fetchVideoForDownload(href: string, authorization?: string): Promise<Blob> {
  const headers = authorization ? { Authorization: `Bearer ${authorization}` } : undefined
  try {
    const response = await fetch(href, { headers })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    if (/^(?:text\/html|application\/json)/i.test(response.headers.get('content-type') || '')) {
      throw new Error('视频链接返回了非视频内容')
    }
    return await response.blob()
  } catch (error) {
    if (authorization !== undefined || !/^https?:\/\//i.test(href)) throw error
    const response = await fetch(`/api/video-proxy/download?url=${encodeURIComponent(href)}`)
    if (!response.ok) throw new Error(`下载代理返回 HTTP ${response.status}`)
    return await response.blob()
  }
}
