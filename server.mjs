import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'

const port = Number(process.env.API_PORT || 8787)
const clientId = process.env.GOOGLE_CLIENT_ID
const clientSecret = process.env.GOOGLE_CLIENT_SECRET
const redirectUri = process.env.GOOGLE_REDIRECT_URI || `http://127.0.0.1:${port}/auth/youtube/callback`
const frontendUrl = process.env.FRONTEND_URL || 'http://127.0.0.1:5173'
const categoryId = process.env.YOUTUBE_CATEGORY_ID || '20'
const allowedOrigins = new Set([frontendUrl, 'http://127.0.0.1:5173', 'http://localhost:5173', ...(process.env.ALLOWED_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean)])
const scopes = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly']
const tokenPath = path.join(process.cwd(), '.youtube-tokens.json')
const pendingStates = new Set()

function json(response, status, body, request) {
  const origin = request?.headers.origin
  const allowedOrigin = origin && allowedOrigins.has(origin) ? origin : frontendUrl
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': allowedOrigin, Vary: 'Origin' })
  response.end(JSON.stringify(body))
}
function redirect(response, location) { response.writeHead(302, { Location: location }); response.end() }
function authClientConfigured() { return Boolean(clientId && clientSecret) }
function readTokens() { try { return JSON.parse(fs.readFileSync(tokenPath, 'utf8')) } catch { return null } }
function saveTokens(tokens) { fs.writeFileSync(tokenPath, JSON.stringify(tokens, null, 2), { mode: 0o600 }) }
function readChannelTokens() {
  const stored = readTokens()
  if (!stored) return {}
  if (stored.channels) return stored.channels
  return stored.access_token ? { legacy: { tokens: stored } } : {}
}
function saveChannelTokens(channels) { saveTokens({ channels }) }
function decodeHeader(value) {
  try { return decodeURIComponent(String(value || '')) } catch { return String(value || '') }
}
function googleAuthUrl(state) {
  const params = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', access_type: 'offline', prompt: 'select_account consent', scope: scopes.join(' '), state })
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`
}
async function exchangeCode(code) {
  const body = new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' })
  const result = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body })
  if (!result.ok) throw new Error(`Google token exchange failed: ${result.status}`)
  return result.json()
}
async function refreshAccessToken(tokens) {
  if (!tokens) return null
  if (tokens.expires_at && tokens.expires_at > Date.now() + 60_000) return tokens.access_token
  if (!tokens.refresh_token) return null
  const body = new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: tokens.refresh_token, grant_type: 'refresh_token' })
  const result = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body })
  if (!result.ok) return null
  const refreshed = await result.json()
  Object.assign(tokens, refreshed, { expires_at: Date.now() + (refreshed.expires_in || 3600) * 1000 })
  return refreshed.access_token
}
async function getAccessToken(channelId) {
  const channels = readChannelTokens()
  const entry = channelId ? channels[channelId] : Object.values(channels)[0]
  if (!entry) return null
  const accessToken = await refreshAccessToken(entry.tokens)
  if (accessToken && entry.tokens.access_token !== accessToken) {
    entry.tokens.access_token = accessToken
    saveChannelTokens(channels)
  }
  return accessToken
}
async function getChannels(accessToken) {
  const result = await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet,contentDetails&mine=true', { headers: { Authorization: `Bearer ${accessToken}` } })
  if (!result.ok) throw new Error(`YouTube channels.list failed: ${result.status}`)
  const data = await result.json()
  return (data.items || []).map((item) => ({ id: item.id, name: item.snippet?.title || 'YouTube kanalı', handle: item.snippet?.customUrl || '', thumbnail: item.snippet?.thumbnails?.default?.url || '' }))
}
async function uploadVideo(accessToken, filePath, metadata, mimeType) {
  const fileSize = fs.statSync(filePath).size
  const uploadStart = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', { method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': mimeType || 'video/mp4', 'X-Upload-Content-Length': String(fileSize) }, body: JSON.stringify({ snippet: { title: metadata.title, description: metadata.description, tags: metadata.tags ? metadata.tags.split(',').map((tag) => tag.trim()).filter(Boolean) : [], categoryId }, status: { privacyStatus: metadata.privacyStatus || 'private', publishAt: metadata.publishAt || undefined, selfDeclaredMadeForKids: false } }), signal: AbortSignal.timeout(30 * 60 * 1000) })
  if (!uploadStart.ok) throw new Error(`YouTube upload init failed: ${uploadStart.status} ${await uploadStart.text()}`)
  const uploadUrl = uploadStart.headers.get('location')
  if (!uploadUrl) throw new Error('YouTube upload URL dönmedi')
  const uploadResponse = await fetch(uploadUrl, { method: 'PUT', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': mimeType || 'video/mp4', 'Content-Length': String(fileSize) }, body: fs.createReadStream(filePath), duplex: 'half', signal: AbortSignal.timeout(30 * 60 * 1000) })
  if (!uploadResponse.ok) throw new Error(`YouTube video upload failed: ${uploadResponse.status} ${await uploadResponse.text()}`)
  return uploadResponse.json()
}
async function readRequest(request, filePath) { await pipeline(request, fs.createWriteStream(filePath)) }

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${request.headers.host}`)
    if (request.method === 'OPTIONS') { response.writeHead(204, { 'Access-Control-Allow-Origin': allowedOrigins.has(request.headers.origin) ? request.headers.origin : frontendUrl, Vary: 'Origin', 'Access-Control-Allow-Headers': 'Content-Type, X-Youtube-Channel-Id, X-Video-Title, X-Video-Description, X-Video-Game, X-Video-Tags, X-Video-Publish-At, X-Video-Privacy', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' }); return response.end() }
    if (url.pathname === '/auth/youtube' && request.method === 'GET') {
      if (!authClientConfigured()) return json(response, 500, { error: 'GOOGLE_CLIENT_ID ve GOOGLE_CLIENT_SECRET ayarlanmadı' })
      const state = crypto.randomBytes(24).toString('hex'); pendingStates.add(state); return redirect(response, googleAuthUrl(state))
    }
    if (url.pathname === '/auth/youtube/callback' && request.method === 'GET') {
      const state = url.searchParams.get('state'); const code = url.searchParams.get('code')
      if (!state || !pendingStates.delete(state) || !code) return json(response, 400, { error: 'Geçersiz OAuth callback' })
      const tokens = await exchangeCode(code)
      tokens.expires_at = Date.now() + (tokens.expires_in || 3600) * 1000
      const accessToken = await refreshAccessToken(tokens)
      const connectedChannels = accessToken ? await getChannels(accessToken) : []
      const savedChannels = readChannelTokens()
      connectedChannels.forEach((channel) => { savedChannels[channel.id] = { channel, tokens } })
      saveChannelTokens(savedChannels)
      return redirect(response, `${frontendUrl}/?youtube=connected`)
    }
    if (url.pathname === '/api/youtube/status' && request.method === 'GET') {
      const savedChannels = readChannelTokens()
      const channels = []
      for (const [channelId, entry] of Object.entries(savedChannels)) {
        const accessToken = await getAccessToken(channelId)
        if (!accessToken) continue
        if (entry.channel) {
          channels.push(entry.channel)
          continue
        }
        const legacyChannels = await getChannels(accessToken)
        legacyChannels.forEach((channel) => { savedChannels[channel.id] = { channel, tokens: entry.tokens }; channels.push(channel) })
      }
      if (savedChannels.legacy) delete savedChannels.legacy
      saveChannelTokens(savedChannels)
      return json(response, 200, { connected: channels.length > 0, channels }, request)
    }
    if (url.pathname === '/api/youtube/upload' && request.method === 'POST') {
      const accessToken = await getAccessToken(request.headers['x-youtube-channel-id']); if (!accessToken) return json(response, 401, { error: 'Seçilen YouTube kanalı bağlı değil' }, request)
      const filePath = path.join(os.tmpdir(), `youtube-upload-${crypto.randomUUID()}.mp4`)
      await readRequest(request, filePath)
      try {
        const game = decodeHeader(request.headers['x-video-game'])
        const description = decodeHeader(request.headers['x-video-description'])
        const tags = decodeHeader(request.headers['x-video-tags'])
        const gameDescription = game ? `${description}${description ? '\n\n' : ''}Oyun: ${game}` : description
        const gameTags = game && !tags.toLocaleLowerCase('tr-TR').includes(game.toLocaleLowerCase('tr-TR')) ? `${tags}, ${game}` : tags
        const result = await uploadVideo(accessToken, filePath, { title: decodeHeader(request.headers['x-video-title']) || 'Yeni video', description: gameDescription, tags: gameTags, publishAt: decodeHeader(request.headers['x-video-publish-at']) || undefined, privacyStatus: decodeHeader(request.headers['x-video-privacy']) || 'private' }, request.headers['content-type'])
        return json(response, 200, { ok: true, videoId: result.id, url: `https://www.youtube.com/watch?v=${result.id}` }, request)
      } finally { fs.rmSync(filePath, { force: true }) }
    }
    return json(response, 404, { error: 'Bulunamadı' })
  } catch (error) { console.error(error); return json(response, 500, { error: error instanceof Error ? error.message : 'Sunucu hatası' }) }
})
server.listen(port, '127.0.0.1', () => console.log(`YouTube API server: http://127.0.0.1:${port}`))
