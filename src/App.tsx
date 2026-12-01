import { useEffect, useMemo, useState } from 'react'
import type { ChangeEvent } from 'react'
import './App.css'

type Metadata = { category: string; fileName: string; title: string; description: string; tags: string; game: string; genre: string }
type QueueItem = Metadata & { channel: string; channelId: string; scheduledAt: string; progress: number; status: 'Planlandı' | 'Dosya aktarılıyor' | 'YouTube işliyor' | 'YouTube’a yüklendi' | 'Yükleme başarısız' }
type YouTubeChannel = { id: string; name: string; handle: string; thumbnail: string; color?: string }

const fallbackChannels: YouTubeChannel[] = [
  { id: 'fallback-1', name: 'Oyun Günlüğü', handle: '@oyungunlugu', thumbnail: '', color: 'red' },
  { id: 'fallback-2', name: 'Night Shift Gaming', handle: '@nightshift', thumbnail: '', color: 'purple' },
  { id: 'fallback-3', name: 'Pixel Forge', handle: '@pixelforge', thumbnail: '', color: 'gold' },
  { id: 'fallback-4', name: 'Retro Arşiv', handle: '@retroarsiv', thumbnail: '', color: 'blue' },
]
const emptyMetadata: Metadata = { category: '', fileName: '', title: '', description: '', tags: '', game: '', genre: '' }
const starterRows: Metadata[] = [
  { category: 'Oyun', fileName: '', title: 'Elden Ring: Shadow of the Erdtree | İlk Boss Rehberi', description: 'Elden Ring DLC serimizin yeni bölümünde ilk boss karşılaşmasını adım adım inceliyoruz.', tags: 'elden ring, shadow of the erdtree, boss rehberi, soulslike', game: 'Elden Ring', genre: 'Rehber' },
  { category: 'Oyun', fileName: '', title: 'Hades II Erken Erişim | Yeni Silahları Deniyoruz', description: 'Hades II erken erişim maceramızda yeni silahları ve build seçeneklerini test ediyoruz.', tags: 'hades 2, roguelike, erken erişim, build', game: 'Hades II', genre: 'Oynanış' },
]

function parseCsvLine(line: string) {
  const values: string[] = []
  let value = ''
  let quoted = false
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index]
    if (character === '"' && line[index + 1] === '"' && quoted) { value += '"'; index += 1 }
    else if (character === '"') quoted = !quoted
    else if ((character === ',' || character === ';' || character === '\t') && !quoted) { values.push(value.trim()); value = '' }
    else value += character
  }
  values.push(value.trim())
  return values
}

function normaliseFileName(value: string) { return value.trim().replace(/^"|"$/g, '').toLocaleLowerCase('tr-TR') }
function toDateLabel(date: Date) { return date.toLocaleDateString('tr-TR', { day: '2-digit', month: 'short' }) }
function safeHeaderValue(value: string) { return encodeURIComponent(value.replace(/[\r\n\u0000-\u001f\u007f]/g, ' ').trim()) }
function readVideoInfo(file: File) {
  return new Promise<{ width: number; height: number; duration: number }>((resolve, reject) => {
    const video = document.createElement('video')
    const url = URL.createObjectURL(file)
    video.preload = 'metadata'
    video.onloadedmetadata = () => { URL.revokeObjectURL(url); resolve({ width: video.videoWidth, height: video.videoHeight, duration: video.duration }) }
    video.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`${file.name} okunamadı`)) }
    video.src = url
  })
}

const apiBase = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8787'

function App() {
  const [selectedChannel, setSelectedChannel] = useState(fallbackChannels[0].name)
  const [videoFiles, setVideoFiles] = useState<File[]>([])
  const [rows, setRows] = useState<Metadata[]>(starterRows)
  const [selectedRow, setSelectedRow] = useState(0)
  const [queue, setQueue] = useState<QueueItem[]>([])
  const [toast, setToast] = useState('')
  const [scheduleEnabled, setScheduleEnabled] = useState(true)
  const [videosPerDay, setVideosPerDay] = useState(2)
  const [publishTimes, setPublishTimes] = useState(['14:00', '19:00'])
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10))
  const [fileMode, setFileMode] = useState<'all' | 'one'>('all')
  const [youtubeConnected, setYoutubeConnected] = useState(false)
  const [youtubeChannels, setYoutubeChannels] = useState<YouTubeChannel[]>([])
  const channels = youtubeChannels.length > 0 ? youtubeChannels.map((channel, index) => ({ ...channel, color: channel.color || ['red', 'purple', 'gold', 'blue', 'green'][index % 5] })) : fallbackChannels
  const selectedChannelData = channels.find((channel) => channel.name === selectedChannel)
  const selectedMetadata = rows[selectedRow] ?? emptyMetadata
  const matchedCount = rows.filter((row) => videoFiles.some((file) => normaliseFileName(file.name) === normaliseFileName(row.fileName))).length
  const queueCountLabel = useMemo(() => `${queue.length} video`, [queue.length])

  useEffect(() => {
    fetch(`${apiBase}/api/youtube/status`)
      .then((response) => response.json())
      .then((data) => {
        const connectedChannels = Array.isArray(data.channels) ? data.channels : []
        setYoutubeConnected(Boolean(data.connected) && connectedChannels.length > 0)
        if (connectedChannels.length > 0) {
          const mappedChannels = connectedChannels.map((channel: any, index: number) => ({
            id: channel.id,
            name: channel.name,
            handle: channel.handle || '@youtube',
            thumbnail: channel.thumbnail || '',
            color: ['red', 'purple', 'gold', 'blue', 'green'][index % 5],
          }))
          setYoutubeChannels(mappedChannels)
          setSelectedChannel(mappedChannels[0].name)
          return
        }
        setYoutubeChannels([])
        setSelectedChannel(fallbackChannels[0].name)
      })
      .catch(() => {
        setYoutubeConnected(false)
        setYoutubeChannels([])
        setSelectedChannel(fallbackChannels[0].name)
      })
  }, [])

  const showToast = (message: string) => { setToast(message); window.setTimeout(() => setToast(''), 2800) }
  const handleVideoSelect = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    if (!files.length) return
    const shorts: File[] = []
    const rejected: string[] = []
    for (const file of files) {
      try {
        const info = await readVideoInfo(file)
        if (info.width > info.height || info.duration > 180) rejected.push(file.name)
        else shorts.push(file)
      } catch { rejected.push(file.name) }
    }
    if (shorts.length) { setVideoFiles(shorts); setFileMode('all'); showToast(`${shorts.length} Shorts videosu seçildi${rejected.length ? `, ${rejected.length} dosya elendi` : ''}`) }
    else showToast('Shorts için dikey veya kare, en fazla 3 dakikalık video seçin')
  }
  const handleCsvImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    const lines = (await file.text()).replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim())
    const [headerLine, ...dataLines] = lines
    const headers = parseCsvLine(headerLine).map((header) => header.toLocaleLowerCase('tr-TR'))
    const getValue = (values: string[], names: string[]) => values[headers.findIndex((header) => names.includes(header))] ?? ''
    const importedRows = dataLines.map((line) => { const values = parseCsvLine(line); return { category: getValue(values, ['kategori', 'category']), fileName: getValue(values, ['dosya adi', 'dosya adı', 'filename', 'file name']), title: getValue(values, ['baslik', 'başlık', 'title']), description: getValue(values, ['aciklama', 'açıklama', 'description']), tags: getValue(values, ['etiketler', 'tags', 'tag']), game: getValue(values, ['oyun', 'game']), genre: getValue(values, ['tur', 'tür', 'genre']) } }).filter((row) => row.title || row.fileName)
    if (importedRows.length) { setRows(importedRows); setSelectedRow(0); showToast(`${importedRows.length} satır içe aktarıldı. Dosya adlarıyla eşleşmeye hazır.`) } else showToast('CSV içinde okunabilir satır bulunamadı')
  }
  const findFileForRow = (row: Metadata) => videoFiles.find((file) => normaliseFileName(file.name) === normaliseFileName(row.fileName))
  const makeSchedule = (count: number) => {
    const date = new Date(`${startDate}T00:00:00`)
    return Array.from({ length: count }, (_, index) => { const scheduled = new Date(date); scheduled.setDate(date.getDate() + Math.floor(index / videosPerDay)); const [hours, minutes] = (publishTimes[index % videosPerDay] || '12:00').split(':').map(Number); scheduled.setHours(hours || 0, minutes || 0, 0, 0); return scheduled.toISOString() })
  }
  const addToSchedule = () => {
    const sourceRows = fileMode === 'one' ? [selectedMetadata] : rows
    const matchedRows = sourceRows.filter((row) => findFileForRow(row))
    if (!videoFiles.length) { showToast('Önce video dosyalarını seçin'); return }
    if (!matchedRows.length) { showToast('Seçilen videolarla CSV satırları eşleşmedi'); return }
    const schedule = makeSchedule(matchedRows.length)
    setQueue((current) => [...current, ...matchedRows.map((row, index) => ({ ...row, channel: selectedChannel, channelId: selectedChannelData?.id || '', scheduledAt: scheduleEnabled ? schedule[index] : new Date().toISOString(), progress: 0, status: 'Planlandı' as const }))])
    showToast(`${matchedRows.length} video ${scheduleEnabled ? 'günlük plana' : 'kuyruğa'} eklendi`)
  }
  const connectYouTube = () => { window.location.href = `${apiBase}/auth/youtube` }
  const uploadQueueItem = async (item: QueueItem) => {
    const file = videoFiles.find((candidate) => normaliseFileName(candidate.name) === normaliseFileName(item.fileName))
    if (!file) { showToast('Bu plan için video dosyası seçili değil'); return }
    if (!youtubeConnected) { showToast('Önce YouTube kanalını bağlayın'); return }
    setQueue((current) => current.map((queueItem) => queueItem === item ? { ...queueItem, progress: 0, status: 'Dosya aktarılıyor' } : queueItem))
    showToast(`${item.title} YouTube'a gönderiliyor...`)
    try {
      const result = await new Promise<{ ok: boolean; videoId?: string; error?: string }>((resolve, reject) => {
        const request = new XMLHttpRequest()
        request.open('POST', `${apiBase}/api/youtube/upload`)
        request.setRequestHeader('Content-Type', file.type || 'video/mp4')
        request.setRequestHeader('X-Youtube-Channel-Id', item.channelId)
        request.setRequestHeader('X-Video-Title', safeHeaderValue(item.title))
        request.setRequestHeader('X-Video-Description', safeHeaderValue(item.description))
        request.setRequestHeader('X-Video-Game', safeHeaderValue(item.game))
        request.setRequestHeader('X-Video-Tags', safeHeaderValue(item.tags))
        request.setRequestHeader('X-Video-Publish-At', item.scheduledAt)
        request.setRequestHeader('X-Video-Privacy', 'private')
        request.upload.onprogress = (event) => {
          if (!event.lengthComputable) return
          setQueue((current) => current.map((queueItem) => queueItem === item ? { ...queueItem, progress: Math.round((event.loaded / event.total) * 100), status: 'Dosya aktarılıyor' } : queueItem))
        }
        request.upload.onload = () => setQueue((current) => current.map((queueItem) => queueItem === item ? { ...queueItem, progress: 100, status: 'YouTube işliyor' } : queueItem))
        request.onerror = () => reject(new Error('Sunucuya bağlanılamadı'))
        request.onload = () => {
          try { resolve({ ...JSON.parse(request.responseText), ok: request.status >= 200 && request.status < 300 }) }
          catch { reject(new Error(`Sunucu yanıtı okunamadı (${request.status})`)) }
        }
        request.send(file)
      })
      setQueue((current) => current.map((queueItem) => queueItem === item ? { ...queueItem, progress: result.ok ? 100 : queueItem.progress, status: result.ok ? 'YouTube’a yüklendi' : 'Yükleme başarısız' } : queueItem))
      showToast(result.ok ? `YouTube'a yüklendi: ${result.videoId}. Studio > İçerik > Planlandı bölümünü kontrol edin.` : (result.error || 'YouTube yüklemesi başarısız'))
    } catch (error) {
      setQueue((current) => current.map((queueItem) => queueItem === item ? { ...queueItem, status: 'Yükleme başarısız' } : queueItem))
      showToast(error instanceof Error ? `Yükleme başarısız: ${error.message}` : 'YouTube yüklemesi başarısız')
    }
  }

  return <main className="app-shell">
    <aside className="sidebar"><div className="brand"><span className="brand-mark">Y</span><span>Yükle<span className="brand-dot">.</span></span></div><div className="workspace-label">ÇALIŞMA ALANI</div><nav><button className="nav-item active"><span className="nav-icon">◈</span> Yükleme merkezi <span className="nav-count">{queue.length}</span></button><button className="nav-item"><span className="nav-icon">▦</span> Video arşivi</button><button className="nav-item"><span className="nav-icon">↗</span> Yükleme geçmişi</button></nav><div className="workspace-label channel-label">KANALLARIN</div><div className="channel-list">{channels.map((channel) => <button className={`channel-item ${selectedChannel === channel.name ? 'selected' : ''}`} key={channel.name} onClick={() => setSelectedChannel(channel.name)}><span className={`channel-avatar ${channel.color}`}>{channel.name.slice(0, 1)}</span><span>{channel.name}</span>{selectedChannel === channel.name && <span className="check">✓</span>}</button>)}</div><button className="add-channel" onClick={connectYouTube}>+ Yeni kanal bağla</button><div className="sidebar-bottom"><div className={`connection-dot ${youtubeConnected ? 'connected' : ''}`}></div><div><strong>{youtubeConnected ? 'YouTube bağlı' : 'Yerel çalışma alanı'}</strong><span>{youtubeConnected ? 'OAuth bağlantısı aktif' : 'OAuth bağlantısı bekleniyor'}</span></div><button className="settings-button" onClick={connectYouTube}>⚙</button></div></aside>
    <section className="content"><header className="topbar"><div><span className="eyebrow">SHORTS YÜKLEME MERKEZİ</span><h1>Shorts yayınla</h1></div><div className="header-actions"><div className="status-pill"><span className={youtubeConnected ? 'is-connected' : ''}></span> {youtubeConnected ? 'YouTube bağlı' : 'YouTube bağlantısı bekleniyor'}</div><button className="help-button" onClick={() => showToast('Shorts: dikey veya kare format, en fazla 3 dakika')}>?</button><div className="user-avatar">U</div></div></header>
      <div className="main-grid"><section className="composer"><div className="section-heading"><div><span className="step">01</span><div><h2>Video ve metadata</h2><p>CSV satırları dosya adlarıyla otomatik eşleşir.</p></div></div><label className="excel-button"><span>⇩</span> CSV içe aktar<input type="file" accept=".csv,.txt" onChange={handleCsvImport} /></label></div><label className={`dropzone ${videoFiles.length ? 'has-file' : ''}`}><input type="file" accept="video/*" multiple onChange={handleVideoSelect} /><span className="upload-icon">↑</span><strong>{videoFiles.length ? `${videoFiles.length} video seçildi` : 'Videolarını buraya bırak'}</strong><span>{videoFiles.length ? `${matchedCount} dosya CSV satırıyla eşleşti` : 'veya bilgisayarından birden fazla dosya seç · MP4, MOV, AVI'}</span></label><div className="metadata-header"><div><span className="step">02</span><div><h2>Metadata önizleme</h2><p>{rows.length} satır içe aktarıldı.</p></div></div><select value={selectedRow} onChange={(event) => { setSelectedRow(Number(event.target.value)); setFileMode('one') }}>{rows.map((row, index) => <option value={index} key={`${row.title}-${index}`}>{index + 1}. {row.fileName || row.title}</option>)}</select></div><div className="metadata-form"><label>Video başlığı<input value={selectedMetadata.title} readOnly /></label><label>Kategori / dosya<div className="input-row"><input value={selectedMetadata.category} readOnly /><input value={selectedMetadata.fileName} readOnly /></div></label><label>Açıklama<textarea value={selectedMetadata.description} readOnly rows={3} /></label><label>Etiketler<input value={selectedMetadata.tags} readOnly /></label><label>Oyun adı (isteğe bağlı)<input value={selectedMetadata.game || '—'} readOnly /></label></div><div className="selection-mode"><button className={fileMode === 'all' ? 'mode-active' : ''} onClick={() => setFileMode('all')}>✓ Eşleşen tüm videoları planla</button><button className={fileMode === 'one' ? 'mode-active' : ''} onClick={() => setFileMode('one')}>Sadece seçili satırı planla</button></div></section>
        <aside className="publish-panel"><div className="publish-heading"><span className="step">03</span><div><h2>Planlama ayarları</h2><p>{selectedChannel} kanalına yayınla.</p></div></div><div className="selected-channel"><span className={`channel-avatar ${selectedChannelData?.color}`}>{selectedChannel.slice(0, 1)}</span><div><strong>{selectedChannel}</strong><span>{selectedChannelData?.handle}</span></div><span className="selected-check">✓</span></div><div className="schedule-toggle"><div><strong>Otomatik planlama</strong><span>Videoları güne yay</span></div><button className={scheduleEnabled ? 'toggle on' : 'toggle'} onClick={() => setScheduleEnabled(!scheduleEnabled)}><i></i></button></div><div className="schedule-fields"><label>Başlangıç tarihi<input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} /></label><label>Günlük video sayısı<select value={videosPerDay} onChange={(event) => { const count = Number(event.target.value); setVideosPerDay(count); setPublishTimes((times) => Array.from({ length: count }, (_, index) => times[index] || `${12 + index}:00`)) }}><option value={1}>1 video</option><option value={2}>2 video</option><option value={3}>3 video</option><option value={4}>4 video</option></select></label><div className="time-label">Yayın saatleri</div><div className="time-grid">{publishTimes.slice(0, videosPerDay).map((time, index) => <label key={index}><span>{index + 1}. video</span><input type="time" value={time} onChange={(event) => setPublishTimes((times) => times.map((current, timeIndex) => timeIndex === index ? event.target.value : current))} /></label>)}</div></div><div className="publish-note"><span>i</span><p>{scheduleEnabled ? `Her gün ${videosPerDay} video: ${publishTimes.slice(0, videosPerDay).join(' ve ')}.` : 'Otomatik planlama kapalı; videolar kuyruğa alınır.'}</p></div><button className="queue-button" onClick={addToSchedule}>{scheduleEnabled ? 'Planı oluştur' : 'Kuyruğa ekle'} <span>→</span></button><div className="queue-summary"><div><strong>{queueCountLabel}</strong><span>planlanmış</span></div><div className="queue-avatars">{queue.slice(-3).map((item, index) => <span className={`channel-avatar ${channels[index]?.color ?? 'red'}`} key={`${item.fileName}-${index}`}>{item.channel.slice(0, 1)}</span>)}</div></div></aside></div>
      <section className="queue-section"><div className="queue-title"><div><span className="eyebrow">PLANLANAN SHORTS</span><h2>Yayın takvimi <span>{queue.length}</span></h2></div><button className="ghost-button" onClick={() => setQueue([])}>Takvimi temizle</button></div>{queue.length === 0 ? <div className="empty-queue"><span>⌁</span><div><strong>Henüz planlanmış Shorts yok</strong><p>CSV ve Shorts videolarını seç, ardından günlük yayın planını oluştur.</p></div></div> : <div className="queue-list">{queue.map((item, index) => <div className="queue-row" key={`${item.fileName}-${index}`}><span className="video-thumb">▶</span><div className="queue-info"><strong>{item.title}</strong><span>{item.fileName} · {item.channel}</span></div><span className="queue-tag">{toDateLabel(new Date(item.scheduledAt))} · {new Date(item.scheduledAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</span><span className="queue-status"><i></i>{item.status}{(item.status === 'Dosya aktarılıyor' || item.status === 'YouTube işliyor') ? ` %${item.progress}` : ''}</span><button className="upload-button" disabled={item.status === 'Dosya aktarılıyor' || item.status === 'YouTube işliyor'} onClick={() => uploadQueueItem(item)}>{item.status === 'Dosya aktarılıyor' ? `%${item.progress}` : item.status === 'YouTube işliyor' ? 'YouTube işliyor...' : youtubeConnected ? 'YouTube’a gönder' : 'Bağla'}</button><button className="remove-button" onClick={() => setQueue(queue.filter((_, itemIndex) => itemIndex !== index))}>×</button></div>)}</div>}</section></section>
    {toast && <div className="toast">{toast}</div>}
  </main>
}

export default App
