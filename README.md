# 📚 Manga Downloaders

![Tampermonkey](https://img.shields.io/badge/Tampermonkey-Supported-20B2AA?style=for-the-badge&logo=tampermonkey)
![JavaScript](https://img.shields.io/badge/JavaScript-ES6+-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black)
![License](https://img.shields.io/badge/License-MIT-green?style=for-the-badge)

Bộ công cụ **Tampermonkey Userscripts** hỗ trợ tải ngầm, giải mã ảnh bị xáo trộn và đóng gói file ZIP truyện tranh độ phân giải cao từ **hơn 60+ trang web đọc manga nổi tiếng tại Nhật Bản**.

---

## ⚡ Cài Đặt Nhanh (1-Click Install)

_(Yêu cầu trình duyệt đã cài đặt tiện ích mở rộng [Tampermonkey](https://www.tampermonkey.net/))_

Bấm vào link **[Cài đặt]** tương ứng để cài đặt trực tiếp từng bên vào Tampermonkey (hoặc bạn có thể bấm vào [đây](https://github.com/minh282906/tampermonkey-manga-tools/releases/latest/download/MangaDownloader.user.js) để có toàn bộ):

| Script                          | Các trang hỗ trợ                                                                                                                                                                                           |  Trạng thái   |                                                        Cài Đặt (1-Click)                                                         |
| :------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-----------: | :------------------------------------------------------------------------------------------------------------------------------: |
| **Pixiv Downloader**            | Tải chuẩn arts original trên pixiv (`pixiv.net`)                                                                                                                                                           |  🟢 Hoạt động  |      [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/PixivDownloader.user.js)       |
| **Ganma Downloader**            | GANMA! (`ganma.jp`)                                                                                                                                                                                        |  🟢 Hoạt động  |      [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/GanmaDownloader.user.js)       |
| **EbookJapan Downloader**       | EbookJapan (`ebookjapan.yahoo.co.jp`)                                                                                                                                                                      |  🟢 Hoạt động  |     [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/EbookJPDownloader.user.js)      |
| **DLsite Downloader**           | Bao gồm tất cả DLsite Play, trong đó có cả Comipo Play (`dlsite.com`)                                                                                                                                      |  🟢 Hoạt động  |      [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/DLsiteDownloader.user.js)      |
| **PUBLUS Downloader**           | Bao gốm các bên sử dụng engine PUBLUS Reader / NFBR (BookWalker, PixivComic (tankobon), DMM Books, FANZA Books, COMIC nettai, Comic Boost, PASH UP!, d Anime Store, マンガBANG, dブック)                   |  🟢 Hoạt động  |      [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/PublusDownloader.user.js)      |
| **Piccoma Downloader**          | Piccoma (`piccoma.com`)                                                                                                                                                                                    |  🟢 Hoạt động  |     [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/PiccomaDownloader.user.js)      |
| **Coicomi Downloader**           | コイコミ (`coicomi.com`)                                                                                                                                                                                       |  🟢 Hoạt động  |      [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/CoicomiDownloader.user.js)      |
| **RakutenKobo Downloader**      | 楽天Kobo [books.rakuten.co.jp/e-book](https://books.rakuten.co.jp/e-book/)                                                                                                                                          |  🟢 Hoạt động  |   [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/RakutenKoboDownloader.user.js)    |
| **ClipStudio Downloader**       | Bao gồm tất cả các bên sử dụng engine CSR (Sugocomic, Fire CROSS, Drecomics, honto, Access BOOKS, Hakusensha e-net!, Com!cFesta, Happyコミック, Comist, Galcomi, いつでも書店, ラクラクコミック, ブッコミ) |  🟢 Hoạt động  |    [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/ClipStudioDownloader.user.js)    |
| **Renta Downloader**            | (`renta.papy.co.jp`)                                                                                                                                                                                       |  🟢 Hoạt động  |      [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/RentaDownloader.user.js)       |
| **Comici+ Downloader**          | Champion Cross, Comic Growl, Young Champion, Young Animal, Rimacomi+, HERO'S Web..._(~30 sites)_                                                                                                           |  🟢 Hoạt động  |     [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/Comici+Downloader.user.js)      |
| **GigaViewer Downloader**       | ShonenJump+, Sunday Webry, Comic Days, Kurage Bunch, MAGCOMI, Comic Gardo, Comic Zenon..._(20+ sites)_                                                                                                     |  🟢 Hoạt động  |    [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/GigaViewerDownloader.user.js)    |
| **SpeedBinb Downloader**        | Bao gồm các nền tảng sử dụng SpeedBinb (Booklive, Comic C'moA, Yanmaga, GauGau Monster+, Kirapo, ...)                                                                                                      |  🟢 Hoạt động  |    [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/SpeedBinbDownloader.user.js)     |
| **Bambi Downloader**            | Bao gồm các bên sử dụng Bambi Engine (MagaPoke, Ciao Plus, K MANGA)                                                                                                                                        |  🟢 Hoạt động  |      [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/BambiDownloader.user.js)       |
| **Square Enix Downloader**      | Bao gồm các bên thuộc Square Enix (Gangan Online, Manga Up, Shounen Gangan, GFantasy, Gangan Joker, Young Gangan, Big Gangan, ...)                                                                         |  🟢 Hoạt động  |    [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/SquareEnixDownloader.user.js)    |
| **U-NEXT Downloader**      | U-NEXT (`video.unext.jp`)                                                                                                                                          |  🟢 Hoạt động  |   [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/UNextDownloader.user.js)    |
| **Corona EX Downloader**        | Corona EX (`to-corona-ex.com`)                                                                                                                                                                             |  🟢 Hoạt động  |     [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/CoronaExDownloader.user.js)     |
| **Comico Downloader**           | Comico (`comico.jp`)                                                                                                                                                                                       |  🟢 Hoạt động  |      [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/ComicoDownloader.user.js)      |
| **SharpEblieva Downloader**           | Bao gốm các bên sử dụng Sharp Eblieva Browser Viewer (COCORO BOOKS, コミック.jp, music.jp)                   |  🟢 Hoạt động  |      [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/SharpEblievaDownloader.user.js)      |
| **MangaKingdom Downloader**       | まんが王国 (`comic.k-manga.jp`) |  🟢 Hoạt động  |    [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/NextViewerDownloader.user.js)    |
| **ComicFuz Downloader**         | COMIC FUZ (`comic-fuz.com`)                                                                                                                                                                                |  🟢 Hoạt động  |     [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/ComicFuzDownloader.user.js)     |
| **YanJan Downloader**           | YanJan! (`ynjn.jp`)                                                                                                                                                                                        |  🟢 Hoạt động  |      [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/YanJanDownloader.user.js)      |
| **Zebrack Downloader**   | ゼブラック (`zebrack-comic.shueisha.co.jp`)                                                                                                                                                                      |  🟢 Hoạt động  |     [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/ZebrackDownloader.user.js)      |
| **Kadokawa Downloader**         | Bao gồm Kadokawa và Dwango (KadoComi (ComicWalker) và Niconico)                                                                                                                                            |  🟢 Hoạt động  |     [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/KadokawaDownloader.user.js)     |
| **PixivComic Downloader**       | (`comic.pixiv.net`)                                                                                                                                                                                        |  🟢 Hoạt động  |    [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/PixivComicDownloader.user.js)    |
| **ZeroSum Online Downloader**   | Zero Sum Online (`zerosumonline.com`)                                                                                                                                                                      |  🟢 Hoạt động  |     [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/ZerosumDownloader.user.js)      |
| **MangaOne Downloader**         | Manga ONE và Ura Sunday<br />(`manga-one.com`, `urasunday.com`)                                                                                                                                            |  🟢 Hoạt động  |     [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/MangaOneDownloader.user.js)     |
| **CoroCoro Downloader**         | CoroCoro Comic (`corocoro.jp`)                                                                                                                                                                             |  🟢 Hoạt động  |     [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/CoroCoroDownloader.user.js)     |
| **FlowerComics Downloader**     | フラコミlike! (`flowercomics.jp`)                                                                                                                                                                          |  🟢 Hoạt động  |   [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/FlowerComicsDownloader.user.js)   |
| **Cycomi Downloader**           | Cycomics (`cycomi.com`)                                                                                                                                                                                    |  🟢 Hoạt động  |      [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/CycomiDownloader.user.js)      |
| **Drecomi+ Downloader**         | Drecomi+ (`drecomi-plus.jp`)                                                                                                                                                                               |  🟢 Hoạt động  |     [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/Drecomi+Downloader.user.js)     |
| **MangaNo Downloader**          | Mangano (`manga-no.com`)                                                                                                                                                                                   |  🟢 Hoạt động  |     [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/MangaNoDownloader.user.js)      |
| **Mechacomi Downloader**           | まんがセゾン (`mechacomi.jp`)                                                                                                                                                                                       |  🟢 Hoạt động  |      [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/MechacomiDownloader.user.js)      |
| **MangaPark Downloader**          | マンガPark (`manga-park.com`)                                                                                                                                                                              |  🟢 Hoạt động  |     [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/MangaParkDownloader.user.js)      |
| **Souffle Downloader**          | Souffle (`souffle.life`)                                                                                                                                                                                   |  🟢 Hoạt động  |     [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/SouffleDownloader.user.js)      |
| **MangaShinchan Downloader**    | Manga Shinchan (`manga-shinchan.com`)                                                                                                                                                                      |  🟢 Hoạt động  |  [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/MangaShinchanDownloader.user.js)   |
| **Jumptoon Downloader**         | (`jumptoon.com`)                                                                                                                                                                                           |  🟢 Hoạt động  |     [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/JumptoonDownloader.user.js)     |
| **Jumptoon NEXT Downloader**    | (`jumptoon-next.com`)                                                                                                                                                                                      |  🟢 Hoạt động  |   [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/JumptoonNextDownloader.user.js)   |
| **JumpRookie Downloader**       | (`rookie.shonenjump.com`)                                                                                                                                                                                  |  🟢 Hoạt động  |    [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/JumpRookieDownloader.user.js)    |
| **GorakuWeb Downloader**        | (`gorakuweb.com`)                                                                                                                                                                                          |  🟢 Hoạt động  |    [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/GorakuWebDownloader.user.js)     |
| **StartsPublishing Downloader** | bao gồm các bên của スターツ出版 (`novema.jp`, `no-ichigo.jp`, `berrys-cafe.jp`)                                                                                                                           |  🟢 Hoạt động  | [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/StartsPublishingDownloader.user.js) |
| **Comici Downloader**           | (`comici.jp`)                                                                                                                                                                                              | ❌ Web đã đóng |     [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/ComiciJPDownloader.user.js)     |
| **Fupro Downloader**            | (`fupro-comics.com`)                                                                                                                                                                                       |  🟢 Hoạt động  |      [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/FuproDownloader.user.js)       |
| **MechaComic Downloader**       | (`mechacomic.jp`)                                                                                                                                                                                          |  🟢 Hoạt động  |    [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/MechaComicDownloader.user.js)    |
| **Yawaspi Downloader**   | やわらかスピリッツ (`yawaspi.com`)                                                                                                                                                                      |  🟢 Hoạt động  |     [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/YawaspiDownloader.user.js)      |
| **日刊月チャン Downloader**   | 日刊月チャン (`nikkangecchan.jp`)                                                                                                                                                                      |  🟢 Hoạt động  |     [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/NikkanGecchanDownloader.user.js)      |
| **SaiZenSen Downloader**   | 最前線 (`sai-zen-sen.jp`) bao gồm cả ツイ４, 4PAGES                                                                                                                                                                      |  🟢 Hoạt động  |     [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/SaiZenSenDownloader.user.js)      |
| **Alphapolis Downloader**       | (`alphapolis.co.jp`)                                                                                                                                                                                       |  🟢 Hoạt động  |      [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/AlphapolisDownloader.user.js)       |
| **MangaMeets Downloader**       | MangaMeets (`manga-meets.jp`)                                                                                                                                                                              |  🟢 Hoạt động  |    [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/MangaMeetsDownloader.user.js)    |
| **MangaMee Downloader**         | マンガMee (`manga-mee.jp`)                                                                                                                                                                                 |  🟢 Hoạt động  |     [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/MangaMeeDownloader.user.js)     |
| **MangaBox Downloader**         | Manga Box (`mangabox.me`)                                                                                                                                                                             |  🟢 Hoạt động  |     [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/MangaBoxDownloader.user.js)     |
| **Amazon Downloader**           | (`amazon.co.jp`)                                                                                                                                                                                           |  🟢 Hoạt động  |      [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/AmazonDownloader.user.js)      |
| **OwlComic Downloader**         | (`owl-comic.jp`)                                                                                                                                                                                           |  🟢 Hoạt động  |     [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/OwlComicDownloader.user.js)     |
| **Akitashoten Downloader**       | 秋田書店 (`akitashoten.co.jp`)                                                                                                                                                                                          |  🟢 Hoạt động  |    [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/ArcAkitaDownloader.user.js)    |
| **MangaZenkan Downloader**         | 漫画全巻ドットコム (`mangazenkan.com`)                                                                                                                                                                                |  🟢 Hoạt động  |     [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/MangaZenkanDownloader.user.js)     |
| **Manabanai Downloader**    | 週刊マナバナイ (`manabanai.opinet.jp`)                                                                                                                                                                             |  🟢 Hoạt động  |  [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/ManabanaiDownloader.user.js)   |
| **Wpb Downloader**       | (`wpb.shueisha.co.jp`)                                                                                                                                                                                          |  🟢 Hoạt động  |    [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/WpbDownloader.user.js)    |
| **SugoiWeb Downloader**         | 宝島すごい！WEB (`sugoiweb.jp`)                                                                                                                                                                            |  🟢 Hoạt động  |   [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/SugoiWebDownloader.user.js)   |
| **Shincomi Downloader**         | 小学館 新人コミック大賞 (`shincomi.shogakukan.co.jp`)                                                                                                                                                     |  🟢 Hoạt động  |   [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/ShincomiDownloader.user.js)   |
| **Lulumiru Downloader**         | ルルミル (`lulumiru.com`)                                                                                                                                                                                  |  🟢 Hoạt động  |   [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/LulumiruDownloader.user.js)   |
| **6B Downloader**               | 6B (`6b-manga.com`)                                                                                                                                                                                        |  🟢 Hoạt động  |  [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/SixBMangaDownloader.user.js)   |
| **Torch Web Downloader**        | トーチweb (`to-ti.in`)                                                                                                                                                                                      |  🟢 Hoạt động  |    [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/TorchDownloader.user.js)     |
| **SHURO Downloader**            | SHURO (`shuro.world`)                                                                                                                                                                                      |  🟢 Hoạt động  |    [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/ShuroDownloader.user.js)     |
| **Comic Essay Downloader**      | コミックエッセイ劇場 (`comic-essay.com`)                                                                                                                                                                   |  🟢 Hoạt động  |  [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/ComicEssayDownloader.user.js)  |
| **Manga-5 Downloader**          | マンガ5 (`manga-5.com`)                                                                                                                                                                                     |  🟢 Hoạt động  |   [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/Manga5Downloader.user.js)    |
| **DAYS NEO Downloader**         | DAYS NEO (`daysneo.com`)                                                                                                                                                                                   |  🟢 Hoạt động  |   [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/DaysNeoDownloader.user.js)   |
| **Denno Mavo Downloader**       | 電脳マヴォ (`mavo.takekuma.jp`)                                                                                                                                                                             |  🟢 Hoạt động  |  [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/DennoMavoDownloader.user.js)   |
| **Lezhin JP Downloader**        | レジンコミックス (`lezhin.jp`)                                                                                                                                                                              |  🟢 Hoạt động  |   [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/LezhinJPDownloader.user.js)  |
| **MangaHot WEB Downloader**     | マンガほっとWEB (`web.mangahot.jp`)                                                                                                                                                                         |  🟢 Hoạt động  |   [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/MangaHotDownloader.user.js)  |
| **Zeus Alphapolis Downloader**  | ゼウスコミックス (`zeus.alphapolis.co.jp`)                                                                                                                                                                  |  🟢 Hoạt động  | [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/ZeusAlphapolisDownloader.user.js) |
| **Manga Toshokan Z Downloader** | マンガ図書館Z (`vw.mangaz.com`)                                                                                                                                                                             |  🟢 Hoạt động  | [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/MangaToshokanZDownloader.user.js) |
| **Ameba Manga Downloader**      | Amebaマンガ (`dokusho-ojikan.jp`)                                                                                                                                                                           |  🟢 Hoạt động  |  [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/AmebaMangaDownloader.user.js)  |
| **Sony Reader Store / au Book Pass** | Reader Store (`ebookstore.sony.jp`), auブックパス (`bookpass.auone.jp`)                                                                                                                                      |  🟢 Hoạt động  |  [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/ReaderStoreDownloader.user.js) |
| **Jump SQ Downloader**          | ジャンプSQ. (`jumpsq.shueisha.co.jp`)                                                                                                                                                                        |  🟢 Hoạt động  |    [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/JumpSQDownloader.user.js)   |
| **FOD Downloader**              | FOD (`manga.fod.fujitv.co.jp`)                                                                                                                                                                               |  🟢 Hoạt động  |   [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/FodFujiDownloader.user.js)   |
| **Sokuyomi Downloader**         | ソク読み (`sokuyomi.jp`)                                                                                                                                                                                     |  🟢 Hoạt động  |   [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/SokuyomiDownloader.user.js)  |
| **LINE Manga Downloader**       | LINE マンガ (`manga.line.me`)                                                                                                                                                                                |  🟢 Hoạt động  |  [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/LineMangaDownloader.user.js)  |
| **Starts Book Downloader**      | Starts Publishing `/book/` (`novema.jp`, `no-ichigo.jp`, `berrys-cafe.jp`)                                                                                                                                   |  🟢 Hoạt động  | [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/StartsBookDownloader.user.js)  |
| **OZcomics Downloader**         | OZcomics / OZbooks (`ozmall.co.jp`)                                                                                                                                                                          |  🟢 Hoạt động  |   [Cài đặt](https://raw.githubusercontent.com/minh282906/tampermonkey-manga-tools/main/scripts/OzComicsDownloader.user.js)  |

---

## 🔥 Tính Năng Nổi Bật

- 🚀 **Tải song song siêu tốc (Parallel Queue):** Tải đồng thời 4-6 luồng ảnh giúp tiết kiệm thời gian tối đa mà không gây nghẽn băng thông.
- 🧩 **Giải mã chuẩn 100%:** Tự động khôi phục các trang ảnh bị xáo trộn ma trận (Scramble / Matrix Transpose) hoặc ảnh bị mã hóa (XOR) về đúng nguyên bản.
- 📦 **Nén ZIP nguyên bản (Pure Zip Writer):** Đóng gói file ZIP trực tiếp trong bộ nhớ RAM không cần qua server trung gian hay thư viện ngoài.
- 🔄 **Tự động thích ứng chuyển Chap (SPA Route Watcher):** Tự động dọn dẹp bộ nhớ RAM và cập nhật dữ liệu khi bấm chuyển Chap mà không cần refresh trang.
- 🎨 **Giao diện riêng biệt cho từng Script:** Bảng UI thu gọn đính ở góc trên bên phải với tông màu nhận diện thương hiệu riêng biệt cho từng nền tảng.
- 🏷️ **Phân loại ảnh thông minh:**
  - Trang truyện chính: Đánh số thứ tự tăng dần `001.png`, `002.png`, `003.png`...
  - Trang bìa mở đầu / Quảng cáo thương mại: Tự động lưu nguyên bản không nén lại thành `PR.jpg` hoặc `PR_1.jpg`, `PR_2.jpg`...
  - Tên file ZIP lưu chuẩn định dạng: `{Tên Truyện} - {Tên Chap}.zip`.

---

## 🌐 Danh Sách Các Web Được Hỗ Trợ

<details>
<summary><b>Click để xem chi tiết ~30 trang Nền tảng Comici+</b></summary>

- Champion Cross (`championcross.jp`)
- Comic Growl (`comic-growl.com`)
- Young Champion (`youngchampion.jp`)
- Young Animal (`younganimal.com`)
- Hana to Yume (`hanayume.com`)
- Big Comics (`bigcomics.jp`)
- Rimacomi+ (`rimacomiplus.jp`)
- HERO'S Web (`heros-web.com`)
- Takecomic (`takecomic.jp`)
- Hayacomic (`hayacomic.jp`)
- MAGKAN (`kansai.mag-garden.co.jp`)
- COMIC MeDu (`g-comi.jp`)
- Comic PASH! (`comicpash.jp`)
- KimiComi (`kimicomi.com`)
- Comic Room Base (`comic-room-base.com`)
- Comirela (`comirela.com`)
- BiBiBi Comic (`bibibi-comic.com`)
- Mangalt (`mangalt.jp`)
- Comici Comic (`comics.comici.jp`)
- Comic Ride (`comicride.jp`)
- Manga Bang Comics (`comics.manga-bang.com`)
- MangaSPA! (`mangaspa.nikkan-spa.jp`)
- Asacomi (`asacomi.jp`)
- NamiComic (`namicomic.jp`)
- Pia Comic (`piacomic.jp`)
- Comic J&N (`comic.j-nbooks.jp`)
- booklistaSTUDIOweb (`studio.booklista.co.jp`)
- Manga Zegra (`manga-zegra.com`)
- MANGABU (`mangabu.jp`)
- Comic Ryu Live (`comic-ryu.jp`)
- BUNCOMI (`buncomi.bunshun.jp`)

</details>

<details>
<summary><b>Click để xem chi tiết các bên sử dụng engine PUBLUS Reader /NFBR</b></summary>

- BookWalker Manga (`bookwalker.jp`)
- Pixiv Comic Store (`comic-store-viewer.pixiv.net`)
- DMM Books (`book.dmm.com`)
- FANZA Books (`book.dmm.co.jp`)
- PASH UP! (`pash-up.jp`)
- COMIC nettai (`comicnettai.com`)
- Comic Boost (`comic-boost.com`)
- d Anime Store (`animestore.docomo.ne.jp`)
- dブック (`dbook.docomo.ne.jp`)
- マンガBANG (`manga-bang.com`)

</details>

<details>
<summary><b>Click để xem chi tiết 20+ trang Nền tảng GigaViewer</b></summary>

- Shonen Jump+ (`shonenjumpplus.com`)
- Tonari no Young Jump (`tonarinoyj.jp`)
- Sunday Webry (`sunday-webry.com`)
- Comic Days (`comic-days.com`)
- Kurage Bunch (`kuragebunch.com`)
- MAGCOMI (`magcomi.com`)
- Comic Gardo (`comic-gardo.com`)
- Comic Zenon (`comic-zenon.com`)
- Web Action (`comic-action.com`)
- Comic Trail (`comic-trail.com`)
- Feel Web (`feelweb.jp`)
- Comic Earth Star (`comic-earthstar.com`)
- Comic Border (`comicborder.com`)
- COMIC OGYAAA!! (`comic-ogyaaa.com`)
- Comic Seasons (`comic-seasons.com`)
- COMIC Y-OURS (`comic-y-ours.com`)
- 一迅プラス (`ichicomi.com`)
- Manga Time Square (`mangatime-square.com`)
- OUR FEEL (`ourfeel.jp`)
- &Sofa (`andsofa.com`)
- Morning two (`morningtwo.com`)
- 月マガ基地 (`getsumagakichi.com`)
- Biblio Sirius (`bibliosirius.com`)
- Comic Bunch Kai (`comicbunch-kai.com`)

</details>

<details>
<summary><b>Click để xem chi tiết các bên sử dụng engine SpeedBinb</b></summary>

- Yanmaga Web (`yanmaga.jp`)
- Comic C'moA (`cmoa.jp`)
- GauGau Monster+ (`gaugau.futabanet.jp`)
- BookLive (`booklive.jp`)
- Voltage Comics (`voltage-comics.com`)
- Manga Yomonga (`yomonga.com`)
- Bookhodai (`bookhodai.jp`)
- Ohta Web Comic (`webcomic.ohtabooks.com`)
- e-Comic Store (`e-comi.shogakukan.co.jp`)
- 小学館コミック (`shogakukan-comic.jp`)
- Comic Valkyrie (`comic-valkyrie.com`)
- Kirapo (`kirapo.jp`) (Zulet!, Comic Meteor, Comic Polaris, Comic Ambre, Comic Etoile, Comic Astir)
- Comic Polca (`123hon.com/polca`)
- Comic Nova (`123hon.com/nova`)
- Comic Porta (`comic-porta.com`)
- Super Hero Comics (`televikun-super-hero-comics.com`)
- S-MANGA (`s-manga.net`)
- ブッコミ (`sp.handycomic.jp`)
- Kodansha (`kodansha.co.jp/comic`)
- Futabasha (`futabasha.co.jp`)
- Hayakawa (`hayakawa-online.co.jp`)
- MangaPlaza (`mangaplaza.com`)

</details>

<details>
<summary><b>Click để xem chi tiết các bên sử dụng engine Bambi</b></summary>

- MagaPoke (`pocket.shonenmagazine.com`)
- K MANGA (`kmanga.kodansha.com`)
- Ciao Plus (`ciao.shogakukan.co.jp`)

</details>

<details>
<summary><b>Click để xem chi tiết các bên thuộc Square Enix</b></summary>

- ガンガンONLINE (`ganganonline.com`)
- マンガUP (`manga-up.com`)
- 月刊少年ガンガン (`magazine.jp.square-enix.com/gangan/`)
- 月刊Gファンタジー (`magazine.jp.square-enix.com/gfantasy/`)
- ガンガンJOKER (`magazine.jp.square-enix.com/joker/`)
- ヤングガンガン (`magazine.jp.square-enix.com/yg/`)
- 月刊ビッグガンガン (`magazine.jp.square-enix.com/biggangan/`)
- MANGA UP! (`global.manga-up.com`)

</details>

<details>
<summary><b>Click để xem chi tiết các bên thuộc Starts Publishing (スターツ出版) </b></summary>

- comicグラスト (`novema.jp/grast`)
- noicomi (`no-ichigo.jp`)
- comic BERRYS và Berry's fantasy (`berrys-cafe.jp`)
- Đọc thử sách in & tạp chí (`/comic/*/book/`) trên cả 3 cổng
- OZcomics (`ozmall.co.jp/topics/article/*`)
- BeLuck (`novema.jp/beluck`)

</details>

<details>
<summary><b>Click để xem chi tiết các bên sử dụng engine CLIP STUDIO READER</b></summary>

- Fire CROSS (`firecross.jp`)
- Com!cFesta (`comic.iowl.jp`)
- アクセスBOOKS (`s.accessbooks.jp`)
- スゴコミック (`nadeshiko-shoten.jp`)
- honto (`honto.jp`)
- よむるん (`book.orimyu.com`)
- DRE Comics (`drecom-media.jp/drecomics`)
- 白泉社 e-net! (`hakusensha-e.net`)
- Happyコミック (`happycomic.jp`)
- Comist (`comist.jp`)
- Galcomi (`galcomi.jp`)
- いつでも書店 (`itsudoco.com`)
- ラクラクコミック (`rakurakucomic.com`)
- ブッコミ (`sp.handycomic.jp`)

</details>

<details>
<summary><b>Click để xem chi tiết các bên sử dụng Sharp Eblieva Browser Viewer</b></summary>

- COCORO BOOKS (`galapagosstore.com`)
- コミック.jp (`comic.jp`)
- music.jp (`music-book.jp`)

</details>

<details>
<summary><b>Click để xem chi tiết các bên thuộc Kadokawa (và Dwango)<b></summary>

- ComiWalker (`comic-walker.com`)
- Niconico Manga (`manga.nicovideo.jp`)

</details>

- pixiv (`pixiv.net`)
- U-NEXT (`video.unext.jp`)
- DLsite Play (`dlsite.com`)
- EbookJP (`ebookjapan.yahoo.co.jp`)
- GANMA! (`ganma.jp`)
- コイコミ (`coicomi.com`)
- Drecomi+ (`drecomi-plus.jp`)
- まんが王国 (`comic.k-manga.jp`)
- Piccoma Manga (`piccoma.com`)
- Comico (`comico.jp`)
- まんがセゾン (`mechacomi.jp`)
- Corona EX (`to-corona-ex.com`)
- COMIC FUZ (`comic-fuz.com`)
- Cycomics (`cycomi.com`)
- YanJan! (`ynjn.jp`)
- Goraku Web! (`gorakuweb.com`)
- JUMP TOON (`jumptoon.com`)
- Jump TOON NEXT!(`jumptoon-next.com`)
- Jump Rookie (`rookie.shonenjump.com`)
- Comici (`comici.jp`)
- Alphapolis (`alphapolis.co.jp`)
- ふゅーぷろComics (`fupro-comics.com`)
- Amazon Kindle Manga (`amazon.co.jp`)
- Mecha Comic (`mechacomic.jp`)
- マンガ図書館Z (`vw.mangaz.com`)
- Amebaマンガ (`dokusho-ojikan.jp`)
- Sony Reader Store (`viewer.ebookstore.sony.jp`)
- auブックパス (`viewer.bookpass.auone.jp`)
- ジャンプSQ. (`jumpsq.shueisha.co.jp`)
- FOD (`manga.fod.fujitv.co.jp`)
- ソク読み (`sokuyomi.jp`)
- LINE マンガ (`manga.line.me`)
- MangaONE và Ura Sunday (`manga-one.com`, `urasunday.com`)
- ゼブラック (`zebrack-comic.shueisha.co.jp`)
- フラコミlike! (`flowercomics.jp`)
- コロコロコミック (`corocoro.jp`)
- まんがクレヨンしんちゃん (`manga-shinchan.com`)
- Zero Sum Online (`zerosumonline.com`)
- Mangano (`manga-no.com`)
- マンガMee (`manga-mee.jp`)
- MangaMeets (`manga-meets.jp`)
- Souffle (`souffle.life`)
- マンガPark (`manga-park.com`)
- Comic Owl (`owl-comic.jp`)
- 宝島すごい！WEB (`sugoiweb.jp`)
- マンガボックス (`mangabox.me`)
- やわらかスピリッツ (`yawaspi.com`)
- 週プレNEWS (`wpb.shueisha.co.jp`)
- 日刊月チャン (`nikkangecchan.jp`)
- 漫画全巻ドットコム (`mangazenkan.com`)
- 週刊マナバナイ (`manabanai.opinet.jp`)
- 秋田書店 (`akitashoten.co.jp`)
- 最前線 (`sai-zen-sen.jp`)
- 小学館 新人コミック大賞 (`shincomi.shogakukan.co.jp`)
- ルルミル (`lulumiru.com`)
- 6B (`6b-manga.com`)
- トーチweb (`to-ti.in`)
- SHURO (`shuro.world`)
- コミックエッセイ劇場 (`comic-essay.com`)
- マンガ5 (`manga-5.com`)
- DAYS NEO (`daysneo.com`)
- 電脳マヴォ (`mavo.takekuma.jp`)
- レジンコミックス (`lezhin.jp`)
- マンガほっとWEB (`web.mangahot.jp`)
- ゼウスコミックス (`zeus.alphapolis.co.jp`)

</details>

---

## 🛠️ Dành Cho Lập Trình Viên & Đóng Góp (Contribution)

****Rất hoan nghênh sự đóng góp (Pull Request) cải tiến code từ cộng đồng!****

### ****Quy trình phát triển:****

1. ****Clone dự án về máy:****
   ```bash
   git clone https://github.com/minh282906/tampermonkey-manga-tools.git
   cd tampermonkey-manga-tools
   ```
2. ****Chỉnh sửa code trực tiếp trong thư mục****
3. ****Kiểm tra script chạy thử trên Tampermonkey.****
4. ****Tạo **Pull Request** lên nhánh `main`.****

---

## ************🐛 Báo Lỗi & Yêu Cầu Tính Năng************

**Nếu bạn gặp trang web bị lỗi, không tải được ảnh hoặc muốn đóng góp ý tưởng mới, vui lòng gửi báo lỗi tại:**

**[Tạo Issue Báo Lỗi Mới](https://github.com/minh282906/tampermonkey-manga-tools/issues/new)**

---

## ⚠️ Tuyên Bố Miễn Trừ Trách Nhiệm (Disclaimer)

************Bộ script này được phát triển phục vụ cho mục đích học tập, nghiên cứu cá nhân và lưu trữ cá nhân.
Tác giả không chịu trách nhiệm cho bất kỳ hành vi phát tán thương mại hay vi phạm bản quyền tác phẩm nào của người sử dụng. Hãy ủng hộ tác giả bằng cách mua truyện bản quyền trên trang web chính thức!************

---

## 📜 Giấy Phép (License)

************Dự án được phân phối dưới giấy phép **[MIT License](LICENSE)**.************
