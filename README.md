# Yükle. — YouTube Shorts Toplu Yükleyici ve Planlayıcı

Birden fazla YouTube kanalına Shorts videolarını **toplu olarak yükleyen** ve **yayın takvimine göre planlayan** yerel bir web uygulaması (React + Vite arayüz, Node.js API sunucusu).

*English summary below.*

## Özellikler

- Excel/Sheets'ten dışa aktarılan CSV ile başlık, açıklama ve etiketleri toplu içe aktarma
- Video dosyalarını CSV'deki `Dosya Adi` sütunuyla otomatik eşleştirme
- Shorts kontrolü (dikey/kare, en fazla 3 dakika)
- Günlük video sayısı ve yayın saatleriyle otomatik takvim
- Birden fazla YouTube kanalını OAuth ile bağlama
- Videoları `private` + `publishAt` ile yükleyip YouTube'un zamanında yayınlamasını sağlama
- Tüm veriler yerel kalır; tokenlar yalnızca sizin bilgisayarınızda `.youtube-tokens.json` içinde saklanır

## Gereksinimler

- Node.js **20.6+** (önerilen 22+)
- YouTube Data API v3 etkin bir Google Cloud projesi

## Kurulum

```bash
git clone https://github.com/umitcakar/yukle-youtube-scheduler.git
cd yukle-youtube-scheduler
npm install
cp .env.example .env   # Windows: copy .env.example .env
```

### Google OAuth ayarları

1. [Google Cloud Console](https://console.cloud.google.com/)'da yeni bir proje oluşturun.
2. **APIs & Services > Library** bölümünden `YouTube Data API v3`'ü etkinleştirin.
3. **OAuth consent screen** oluşturun (User type: External) ve kendi Google hesabınızı **test kullanıcısı** olarak ekleyin.
4. **Credentials > Create credentials > OAuth client ID** → tür: `Web application`.
5. **Authorized redirect URI** olarak `http://127.0.0.1:8787/auth/youtube/callback` ekleyin.
6. Client ID ve Client Secret değerlerini `.env` dosyasına yazın.

> ⚠️ `.env` ve `.youtube-tokens.json` dosyalarını asla paylaşmayın veya commit etmeyin (zaten `.gitignore` içinde).

## Çalıştırma

İki ayrı terminalde:

```bash
npm run api   # API sunucusu: http://127.0.0.1:8787
npm run dev   # Arayüz:      http://127.0.0.1:5173
```

Tarayıcıda `http://127.0.0.1:5173` adresini açın (`localhost` yerine `127.0.0.1` kullanın), **Yeni kanal bağla** ile Google hesabınızı yetkilendirin.

## Kullanım

1. **CSV içe aktar** ile CSV dosyanızı seçin (örnek: [`examples/ornek.csv`](examples/ornek.csv)).
2. Video dosyalarının tamamını birlikte seçin.
3. Kanalı, başlangıç tarihini ve günlük video sayısını belirleyin.
4. Yayın saatlerini ayarlayın (ör. 2 video → `14:00` ve `19:00`).
5. **Planı oluştur** → takvimdeki her satırda **YouTube'a gönder**.

### CSV biçimi

| Sütun | Alternatif adlar | Açıklama |
|---|---|---|
| `Kategori` | `category` | Serbest kategori |
| `Dosya Adi` | `dosya adı`, `filename` | Video dosyasının tam adı (ör. `video1.mp4`) |
| `Baslik` | `başlık`, `title` | Video başlığı |
| `Aciklama` | `açıklama`, `description` | Video açıklaması |
| `Etiketler` | `tags` | Virgülle ayrılmış etiketler |
| `Oyun` | `game` | (İsteğe bağlı) açıklamaya ve etiketlere eklenir |
| `Tur` | `tür`, `genre` | (İsteğe bağlı) |

Ayırıcı olarak `,`, `;` veya sekme kullanılabilir; tırnak içindeki virgüller ve Türkçe karakterler desteklenir.

## Yapılandırma (`.env`)

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | — | OAuth kimlik bilgileri (zorunlu) |
| `GOOGLE_REDIRECT_URI` | `http://127.0.0.1:8787/auth/youtube/callback` | OAuth dönüş adresi |
| `API_PORT` | `8787` | API sunucusu portu |
| `FRONTEND_URL` | `http://127.0.0.1:5173` | Arayüz adresi |
| `ALLOWED_ORIGINS` | — | Ek izinli CORS origin'leri |
| `YOUTUBE_CATEGORY_ID` | `20` (Gaming) | YouTube kategori ID'si |
| `VITE_API_URL` | `http://127.0.0.1:8787` | Arayüzün kullandığı API adresi |

## Notlar

- YouTube Data API'de video yükleme günlük kotadan ~1600 birim harcar (varsayılan kota 10.000/gün ≈ 6 video).
- Doğrulanmamış (unverified) Google Cloud projelerinden yüklenen videolar YouTube tarafından **özel** olarak kilitlenebilir. Herkese açık yayın için projenizin [API denetiminden](https://support.google.com/youtube/contact/yt_api_form) geçmesi gerekebilir.
- Sunucu yalnızca `127.0.0.1` üzerinde dinler; internete açmayın.

---

## English summary

**Yükle.** is a local web app for bulk-uploading and scheduling YouTube Shorts across multiple channels. Import titles/descriptions/tags from a CSV, select your video files (matched by file name), choose videos per day and publish times, and the app uploads each video as `private` with a `publishAt` time via the YouTube Data API v3.

Setup: `npm install`, copy `.env.example` to `.env`, fill in your Google OAuth Web client credentials (redirect URI `http://127.0.0.1:8787/auth/youtube/callback`), then run `npm run api` and `npm run dev` and open `http://127.0.0.1:5173`.

## Lisans

[MIT](LICENSE)
