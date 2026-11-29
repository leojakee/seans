# Проверка P2P на Android

Отдельный instrumentation APK. Две сессии привязаны к loopback. Приватная раздача без трекеров, DHT и LSD содержит один синтетический файл на 3 МиБ. Получатель проверяет паузу до первой части, получает последнюю часть раньше первой, сохраняет fast-resume и восстанавливает часть в новой сессии до подключения к сидеру. Готовый файл сравнивается побайтово.

## Сборка и запуск

Требуются JDK 17, Android Build Tools 35.0.0, android.jar API 35 и эмулятор Android API 28+ x86_64. Используются опубликованные JAR Maven Central версии 2.1.0-39. Android-библиотека имеет SHA-256 `07ed97a0cbffbd8573a838e42549aa139b04d00ae2769eeef1a6a5402aba0cf3`.

1. Скомпилировать `Probe.java` через `javac --release 8`, указав android.jar и `libtorrent4j-2.1.0-39.jar` в classpath.
2. Собрать dex через `d8 --min-api 28 --lib <android.jar>` из Probe.class, Probe$1.class и Java JAR.
3. Собрать APK через `aapt2 link -I <android.jar> --manifest AndroidManifest.xml`. Внести в ZIP `classes.dex` и `lib/x86_64/libtorrent4j.so` из `libtorrent4j-android-x86_64-2.1.0-39.jar`, подписать отладочным ключом через apksigner.
4. Установить APK на тестовый эмулятор и запустить `adb shell am instrument -w app.seans.p2pprobe/.Probe`. Успех даёт `bytes_verified=3145728` и `INSTRUMENTATION_CODE: -1`. APK можно удалить через `adb uninstall app.seans.p2pprobe`.

Проверено на Android 14 x86_64. Отдельный замер создания JNI и сессии показал 32 мс в одном запуске. Последняя часть (индекс 95) получена до первой. После пересоздания сессии она восстановлена из fast-resume размером 1108 байт. Проверки ARM64 и интеграции перемотки в Media3 остаются открытыми. [Исходный выпуск](https://github.com/aldenml/libtorrent4j/releases/tag/v2.1.0-39)


## FrostWire на Android 8

Тот же сценарий выполнен на Android 8 x86_64 с FrostWire jLibtorrent 2.1.3.0. В отдельной копии `Probe.java` заменены пакет библиотеки на `com.frostwire.jlibtorrent` и вызовы `info.infoHash()` на `info.infoHashV1()`, приоритет `Priority.DEFAULT` на `Priority.NORMAL`, а сериализация через `writeResumeDataBuf(params)` на `writeResumeData(params).bencode()`. В манифесте и d8 использован API 26. В APK включены Java JAR и `lib/x86_64/libjlibtorrent.so` из Android JAR. SHA-256 Android JAR равен `757e2dd0962654c8a34e8e4637b2610e8a6f91b9597601d3b0b5c3ccf36bfa91`. Эмулятор принял APK и подтвердил `bytes_verified=3145728`, приоритет части 95 и восстановление из fast-resume размером 1162 байта. [Репозиторий сборок FrostWire](https://github.com/frostwire/frostwire-jlibtorrent#jars)
