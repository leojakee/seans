# Проверка P2P на Android

Отдельный instrumentation APK. Две сессии привязаны к loopback. Приватная раздача без трекеров, DHT и LSD содержит один синтетический файл на 3 МиБ. Получатель проверяет паузу до первой части, получает последнюю часть раньше первой, сохраняет fast-resume и восстанавливает часть в новой сессии до подключения к сидеру. Готовый файл сравнивается побайтово.

## Сборка и запуск

Требуются JDK 17, Android Build Tools 35.0.0, android.jar API 35 и эмулятор Android API 28+ x86_64. Используются опубликованные JAR Maven Central версии 2.1.0-39. Android-библиотека имеет SHA-256 `07ed97a0cbffbd8573a838e42549aa139b04d00ae2769eeef1a6a5402aba0cf3`.

1. Скомпилировать `Probe.java` через `javac --release 8`, указав android.jar и `libtorrent4j-2.1.0-39.jar` в classpath.
2. Собрать dex через `d8 --min-api 28 --lib <android.jar>` из всех class-файлов Probe и Java JAR.
3. Собрать APK через `aapt2 link -I <android.jar> --manifest AndroidManifest.xml`. Внести в ZIP `classes.dex` и `lib/x86_64/libtorrent4j.so` из `libtorrent4j-android-x86_64-2.1.0-39.jar`. Добавить `assets/fixture.mp4` по инструкции ниже и подписать отладочным ключом через apksigner.
4. Установить APK на тестовый эмулятор и запустить `adb shell am instrument -w app.seans.p2pprobe/.Probe`. Успех даёт `bytes_verified=3145728` и `INSTRUMENTATION_CODE: -1`. APK можно удалить через `adb uninstall app.seans.p2pprobe`.

Проверено на Android 14 x86_64. Отдельный замер создания JNI и сессии показал 32 мс в одном запуске. Последняя часть (индекс 95) получена до первой. После пересоздания сессии она восстановлена из fast-resume размером 1108 байт. Проверки ARM64 и интеграции перемотки в Media3 остаются открытыми. [Исходный выпуск](https://github.com/aldenml/libtorrent4j/releases/tag/v2.1.0-39)


## FrostWire на Android 8

Тот же сценарий выполнен на Android 8 x86_64 с FrostWire jLibtorrent 2.1.3.0. В отдельной копии `Probe.java` заменены пакет библиотеки на `com.frostwire.jlibtorrent` и вызовы `info.infoHash()` на `info.infoHashV1()`, приоритет `Priority.DEFAULT` на `Priority.NORMAL`, а сериализация через `writeResumeDataBuf(params)` на `writeResumeData(params).bencode()`. В манифесте и d8 использован API 26. В APK включены Java JAR и `lib/x86_64/libjlibtorrent.so` из Android JAR. SHA-256 Android JAR равен `757e2dd0962654c8a34e8e4637b2610e8a6f91b9597601d3b0b5c3ccf36bfa91`. Эмулятор принял APK и подтвердил `bytes_verified=3145728`, приоритет части 95 и восстановление из fast-resume размером 1162 байта. [Репозиторий сборок FrostWire](https://github.com/frostwire/frostwire-jlibtorrent#jars)

## Чтение MP4 по требованию

Как `assets/fixture.mp4` используйте открытый трейлер Big Buck Bunny (Blender Foundation, CC BY 3.0), SHA-256 `b2ded9ae5a20fa36ca8cec49ef923bffb5e1a51d9e8c1f8336273d2fa9d35ff0`. [Тестовый файл W3C](https://media.w3.org/2010/05/bunny/trailer.mp4) · [Лицензия проекта](https://peach.blender.org/about/)

Стенд открывает MP4 через Android MediaExtractor. MediaDataSource отдаёт только диапазоны, части которых подтверждены движком. На Android 14 с libtorrent4j и Android 8 с FrostWire получен видеосэмпл на отметке 15 секунд до завершения докачки. После команды перемотки пришлось дождаться недостающих частей в обоих прогонах. В этих прогонах зафиксированы 11 и 5 запросов на недостающие части соответственно. Эти числа зависят от порядка чтения контейнера и расписания сети. При отмене ожидающего чтения стенд вызвал close, дождался InterruptedIOException и проверил отсутствие данных. Ожидание отмены заняло не более 52 мс в этих прогонах. Сквозной сценарий отмены в Media3 проверяется отдельно.

## Вариант стенда с Media3

`media3/Media3Seek.java` добавляется в отдельный Android Gradle-проект вместе с `Probe.java`. Используйте compileSdk 35, libtorrent4j 2.1.0-39 и Media3 ExoPlayer 1.5.1, JNI загружается из `src/main/jniLibs/x86_64`. Оставьте `TorrentMediaInput` доступным в пакете, сделайте `checkVideoSeek` методом экземпляра и замените блок с `MediaExtractor` на `Media3Seek.check(this, video, to.resolve("fixture.mp4"), info, output)`. Успех должен дать `media3_rendered_frame_us` около 15 000 000 и `media3_missing_piece_waits` больше нуля до завершения передачи.
На Android 8 x86_64 с FrostWire 2.1.3.0 и Media3 1.5.1 получены кадры на отметках 0 и 15 секунд. Для второго кадра стенд вызвал seekTo после первого кадра и дождался 11 недостающих частей, пока полная загрузка продолжалась. Для API 26 используйте FrostWire по инструкции выше и замените импорты библиотеки также в Media3Seek.java. Тест использовал программный декодер и служебную поверхность.

## Повторная проверка артефактов FrostWire

Запустите Python 3.11+ из корня репозитория, указав три JAR из выпуска FrostWire 2.1.3.0:

```powershell
python prototypes/p2p-android/verify_frostwire.py --java jlibtorrent-2.1.3.0.jar --arm64 jlibtorrent-android-arm64-2.1.3.0.jar --x86_64 jlibtorrent-android-x86_64-2.1.3.0.jar
```

Проверка сверяет SHA-256, путь и ABI каждой SO, а также выравнивание всех сегментов ELF PT_LOAD. Для APK используйте дополнительно `zipalign -c -P 16 4 <apk>`. Изолированная сборка Media3 верхнего стенда под ARM64 прошла эту проверку и весит 34 807 670 байт вместе с тестовым MP4; запуск требует ARM64-устройства.
