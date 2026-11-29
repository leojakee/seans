# Проверка локального TorrServer

Стенд создаёт приватную тестовую раздачу с тремя файлами и держит HTTP-источник на 127.0.0.1:8092. Используйте отдельный каталог данных TorrServer и ограничьте слушатели HTTP и BitTorrent адресом loopback. Для примера подойдёт [короткий MP4 AndroidX Media](https://github.com/androidx/media/blob/release/libraries/test_data/src/test/assets/media/mp4/bbb_800x640_768kbps_30fps_avc_non_reference_3b.mp4).

Сначала запустите [TorrServer MatriX.152](https://github.com/YouROK/TorrServer/releases/tag/MatriX.152) на 127.0.0.1:8090. Затем выполните команду в корне репозитория.

```powershell
node prototypes/torrserve-local/probe.mjs <fixture.mp4> --metadata-only
```

Проверка регистрирует локальную раздачу, запрашивает её по magnet и сверяет названия и идентификаторы. Без флага стенд также проверяет выдачу выбранного MP4 побайтово. В первом прогоне медиазапрос завершился по тайм-ауту. Для дальнейшей диагностики можно оставить локальный источник запущенным с флагом `--serve-only`.

На Android 14 «Сеанс» через adb reverse получил от реального TorrServer все три файла с идентификаторами 1, 2 и 3. Полное воспроизведение и перемотка через настоящий сервер остаются открытыми.
