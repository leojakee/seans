# Проверка локального TorrServer

Стенд создаёт приватную тестовую раздачу с тремя файлами из одного MP4. Локальный HTTP-трекер и файл раздачи доступны на 127.0.0.1:8092. Тестовый сидер принимает соединения на 127.0.0.1:8093 и сам открывает соединение с BitTorrent-портом TorrServer. Для примера подойдёт [короткий MP4 AndroidX Media](https://github.com/androidx/media/blob/release/libraries/test_data/src/test/assets/media/mp4/bbb_800x640_768kbps_30fps_avc_non_reference_3b.mp4).

Запустите [TorrServer MatriX.152](https://github.com/YouROK/TorrServer/releases/tag/MatriX.152) с отдельным каталогом данных и слушателями HTTP на 127.0.0.1:8090 и BitTorrent на 127.0.0.1:1337. Затем выполните команду в корне репозитория.

```powershell
node prototypes/torrserve-local/probe.mjs "<путь к fixture.mp4>"
```

Стенд сверяет список файлов по magnet, скачивает второй файл целиком и сравнивает его с оригиналом. Затем отправляет запрос Range и ожидает HTTP 206 с точными байтами из середины файла.

Флаг `--metadata-only` ограничивает проверку списком файлов. Флаг `--hold` оставляет сидер после проверки. Для прогона с эмулятора сначала пробросьте порт командой `adb reverse tcp:8090 tcp:8090`, затем откройте выведенный magnet, пока раздача активна.
